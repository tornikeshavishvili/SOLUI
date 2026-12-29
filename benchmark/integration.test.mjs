import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build as bundle } from "esbuild";
import { chromium, firefox, webkit } from "playwright";
import { compile as compileSvelte } from "svelte/compiler";
import { prepareBuild, publish } from "../dist/build.js";
import { serve } from "../dist/serve.js";
import { assessDirectory, directoryCopy, openDirectoryFixture } from "./directory-case.mjs";
import { directoryReferences } from "./directory-references.mjs";
import { previewArtifact } from "./artifact-preview.mjs";
import { bookingDescription, bookingNotice, checkBookingLanguages } from "./booking-locale.mjs";
import { calendarValidationExample } from "./booking-examples.mjs";
import { checkBookingFocusPaint } from "./booking-focus-paint.mjs";
import { measureContrastPaint } from "./input-contrast-paint.mjs";
import { describeBookingLandmark, describeBookingValidation } from "./booking-observation.mjs";
import { bookingReferences } from "./references.mjs";

test("paint contrast preserves fractional luminance and separates selection backgrounds", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const images = await page.evaluate(() => [["#ffffff", "#000000"], ["#3399ff", "#ffffff"]].map(colors => {
      const canvas = document.createElement("canvas");
      canvas.width = 2;
      canvas.height = 1;
      const context = canvas.getContext("2d");
      for (const [index, color] of colors.entries()) {
        context.fillStyle = color;
        context.fillRect(index, 0, 1, 1);
      }
      return canvas.toDataURL("image/png").split(",")[1];
    }));
    const result = await page.evaluate(measureContrastPaint, { images, ink: null, separateBackgrounds: true });
    assert.equal(result.changed, 2);
    assert.deepEqual(result.backgrounds, ["#3399ff", "#ffffff"]);
    assert.equal(result.peakObserved, 21);
    const selected = result.backgroundGroups[0];
    assert.equal(selected.strongestInk, "#ffffff");
    assert.ok(Math.abs(selected.peakObserved - 2.94) < 0.01);
  } finally {
    await browser.close();
  }
});

test("a bundled React component integrates with SOLUI state and unmounts with its collection row", async t => {
  await mkdir(".solui", { recursive: true });
  const dir = await mkdtemp(join(".solui", "react-host-"));
  const host = join(dir, "react-widget.js");
  const widget = await bundle({
    stdin: {
      resolveDir: fileURLToPath(new URL(".", import.meta.url)),
      loader: "jsx",
      contents: 'import React from "react";import {createRoot} from "react-dom/client";' +
        'window.solui.define("reactWidget", root => {' +
        'const app = createRoot(root);' +
        'app.render(<button type="button" onClick={() => window.solui.set("count",window.solui.get("count")+1)}>Increment</button>);' +
        'return () => { app.unmount(); document.body.dataset.reactUnmounted="true"; }; });',
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
  });
  await writeFile(host, widget.outputFiles[0].contents);
  const source = 'app example "Integration" version=1 { state count value=0; collection rows { item alpha; } ' +
    'action clear { remove rows key=alpha; } page home "Integration" { heading title "Integration"; ' +
    'text total bind=count; repeat list collection=rows { slot widget component=reactWidget {} } ' +
    'button clearRows "Remove widget" action=clear; } }';
  const output = join(dir, "site");
  await publish(output, await prepareBuild(source, { host }));
  const boundary = await serve(output);
  t.after(() => boundary.server.close());
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(boundary.url);
    await page.getByRole("button", { name: "Increment" }).click();
    assert.equal(await page.locator('[data-solui="total"]').textContent(), "1");
    await page.getByRole("button", { name: "Remove widget" }).click();
    await page.locator('body[data-react-unmounted="true"]').waitFor();
    assert.equal(await page.getByRole("button", { name: "Increment" }).count(), 0);
    assert.equal(await page.locator('[data-solui="total"]').textContent(), "1");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("Vue, Svelte and custom elements use the SOLUI host lifecycle in three browsers", async t => {
  await mkdir(".solui", { recursive: true });
  const dir = await mkdtemp(join(".solui", "external-hosts-"));
  const host = join(dir, "widgets.js");
  const svelteModule = resolve(dir, "counter.js");
  const svelte = compileSvelte(`<script>
    import { onDestroy } from "svelte";
    let { increment, disposed } = $props();
    onDestroy(disposed);
  </script>
  <button type="button" onclick={increment}>Increment Svelte</button>`, {
    filename: "Counter.svelte", generate: "client",
  });
  await writeFile(svelteModule, svelte.js.code);
  const widgets = await bundle({
    stdin: {
      resolveDir: fileURLToPath(new URL(".", import.meta.url)),
      contents: `
        import { createApp, h, onUnmounted } from "vue";
        import { mount, unmount } from "svelte";
        import Counter from ${JSON.stringify(svelteModule)};
        const increment = () => window.solui.set("count", window.solui.get("count") + 1);
        const disposed = name => () => { document.body.dataset[name + "Unmounted"] = "true"; };
        window.solui.define("vueCounter", root => {
          const app = createApp({ setup() {
            onUnmounted(disposed("vue"));
            return () => h("button", { type: "button", onClick: increment }, "Increment Vue");
          } });
          app.mount(root);
          return () => app.unmount();
        });
        window.solui.define("svelteCounter", root => {
          const app = mount(Counter, { target: root, props: { increment, disposed: disposed("svelte") } });
          return () => { void unmount(app); };
        });
        customElements.define("test-solui-counter", class extends HTMLElement {
          connectedCallback() {
            const root = this.attachShadow({ mode: "open" });
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = "Increment Custom Element";
            button.onclick = increment;
            root.append(button);
          }
          disconnectedCallback() { disposed("custom")(); }
        });
        window.solui.define("customCounter", root => {
          const widget = document.createElement("test-solui-counter");
          root.append(widget);
          return () => widget.remove();
        });`,
    },
    nodePaths: [fileURLToPath(new URL("./node_modules/", import.meta.url))],
    bundle: true,
    format: "esm",
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
  });
  await writeFile(host, widgets.outputFiles[0].contents);
  const source = `app example "Integration" version=1 {
    state count value=0;
    collection rows { item alpha; }
    action clear { remove rows key=alpha; }
    page home "Integration" {
      heading title "Integration";
      text total bind=count;
      repeat list collection=rows {
        slot vue component=vueCounter {}
        slot svelte component=svelteCounter {}
        slot custom component=customCounter {}
      }
      button clearRows "Remove widgets" action=clear;
    }
  }`;
  const output = join(dir, "site");
  await publish(output, await prepareBuild(source, { host }));
  const boundary = await serve(output);
  t.after(() => new Promise(resolve => boundary.server.close(resolve)));
  for (const engine of [chromium, firefox, webkit]) await t.test(engine.name(), async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(boundary.url);
      const total = page.locator('[data-solui="total"]');
      const labels = ["Increment Vue", "Increment Svelte", "Increment Custom Element"];
      for (const [index, name] of labels.entries()) {
        await page.getByRole("button", { name }).click();
        assert.equal(await total.textContent(), String(index + 1));
      }
      await page.getByRole("button", { name: "Remove widgets" }).click();
      await page.locator('body[data-vue-unmounted="true"][data-svelte-unmounted="true"][data-custom-unmounted="true"]').waitFor();
      for (const name of labels) assert.equal(await page.getByRole("button", { name }).count(), 0);
      assert.equal(await total.textContent(), "3");
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
});

test("the benchmark preview renders Material UI styles injected by the browser bundle", async () => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "mui-preview-"));
  const widget = await bundle({
    stdin: {
      resolveDir: fileURLToPath(new URL(".", import.meta.url)),
      loader: "jsx",
      contents: 'import React from "react";import {createRoot} from "react-dom/client";import {Button} from "@mui/material";' +
        'createRoot(document.getElementById("root")).render(<Button variant="contained" sx={{bgcolor:"#20534b"}}>Search</Button>);',
    },
    bundle: true,
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
  });
  await writeFile(join(output, "app.js"), widget.outputFiles[0].contents);
  await writeFile(join(output, "index.html"),
    '<!doctype html><html lang="en"><title>MUI preview</title><div id="root"></div><script src="/app.js" defer></script>');
  const boundary = await previewArtifact(output);
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(boundary.url);
      const button = page.getByRole("button", { name: "Search" });
      assert.equal(await button.evaluate(node => getComputedStyle(node).backgroundColor), "rgb(32, 83, 75)");
    } finally { await browser.close(); }
  } finally { await new Promise(resolve => boundary.server.close(resolve)); }
});

test("booking benchmark detects hidden or incorrectly localized Arabic copy", async () => {
  const html = bookingReferences(bookingDescription, bookingNotice)["html-css-js"].html
    .replace('<link rel="stylesheet" href="./app.css">', "").replace('<script src="./app.js" defer></script>', "");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
    for (const [document, error] of [
      [html],
      [html.replace('lang="ar"', 'lang="en"'), /language to ar/],
      [html.replace('dir="rtl"', 'style="direction:rtl"'), /HTML direction to rtl/],
      [html.replace('dir="rtl"', 'dir="rtl" style="opacity:0"'), /visible, unclipped paragraph/],
      [html.replace('<html lang="en">', '<html lang="ar" dir="rtl">'), /Booking main in English/],
      [html.replace(bookingNotice, "An unrelated notice"), /exact Arabic privacy notice/],
    ]) {
      await page.setContent(document);
      const failures = new Set();
      await checkBookingLanguages(page.getByRole("main"), bookingNotice, failures, new Set());
      if (error) assert.match(Array.from(failures).join("\n"), error);
      else assert.deepEqual(Array.from(failures), []);
    }
  } finally {
    await browser.close();
  }
});

test("booking diagnostics expose a nested main hidden by the inactive route", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<main id="booking" hidden><h1>Book an appointment</h1>' +
      '<main id="receipt"><h1>Appointment receipt</h1></main></main>');
    assert.equal(await describeBookingLandmark(page, "Appointment receipt"),
      'Main receipt is nested inside main booking. Give each page a separate sibling main. ' +
      'The "Appointment receipt" page is hidden because booking uses the hidden attribute. Show the active main and hide the inactive main.');
    await page.evaluate(() => document.body.append(document.getElementById("receipt")));
    assert.equal(await describeBookingLandmark(page, "Appointment receipt"), null);
  } finally {
    await browser.close();
  }
});

test("booking focus paint detects an outline over Arabic text and verifies an offset repair", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
    await page.setContent('<style>main { margin:16px; }' +
      'main:focus-visible { outline:3px solid #111; outline-offset:-3px; }' +
      'p { font:20px sans-serif; }</style><main id="booking" tabindex="-1">' +
      '<h1>Booking</h1><p lang="ar" dir="rtl">' + bookingNotice + '</p></main>');
    const main = page.getByRole("main");
    await main.focus();
    const before = await checkBookingFocusPaint(page, bookingNotice);
    assert.deepEqual(before.outline, { selector: "#booking", style: "solid", width: "3px", offset: "-3px" });
    assert.ok(before.noticeInkPixels > 0);
    assert.ok(before.overlappingPixels > 0);
    await page.addStyleTag({ content: "main:focus-visible { outline-offset: 3px; }" });
    const after = await checkBookingFocusPaint(page, bookingNotice);
    assert.equal(after.outline.offset, "3px");
    assert.equal(after.noticeInkPixels, before.noticeInkPixels);
    assert.equal(after.overlappingPixels, 0);
    assert.equal(await main.evaluate(node => node.matches(":focus-visible") && getComputedStyle(node).outlineStyle), "solid");
  } finally {
    await browser.close();
  }
});

test("the booking guide's calendar example validates and clears a real text fallback", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<form><label>Visit date <input required maxlength="10"></label>' +
      '<button type="submit">Request</button><output></output></form>');
    await page.addScriptTag({ content: calendarValidationExample + `
      const field = document.querySelector("input");
      field.addEventListener("input", () => checkCalendarField(field));
      document.querySelector("form").addEventListener("submit", event => {
        event.preventDefault();
        checkCalendarField(field);
        if (event.currentTarget.reportValidity()) document.querySelector("output").value = field.value;
      });
    ` });
    const input = page.getByRole("textbox", { name: "Visit date" });
    const submitted = page.locator("output");
    for (const invalid of ["2027-02-29", "02/15/2027", "0000-01-01"]) {
      await input.fill(invalid);
      await input.press("Enter");
      assert.ok(await input.evaluate(field => field.validity.customError && field.validationMessage.length > 0));
      assert.equal(await submitted.textContent(), "");
    }
    await input.fill("2028-02-29");
    assert.ok(await input.evaluate(field => field.validity.valid));
    await input.press("Enter");
    assert.equal(await submitted.textContent(), "2028-02-29");
    await input.fill("");
    assert.ok(await input.evaluate(field => field.validity.valueMissing && !field.validity.customError));
  } finally {
    await browser.close();
  }
});

test("booking diagnostics identify a valid email blocked by date validation", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<main><form><label>Email address <input type="email" required></label></form></main>');
    const email = page.getByRole("textbox", { name: "Email address" });
    await email.fill("case@example.test");
    assert.equal(await describeBookingValidation(page), null);
    await page.addScriptTag({ content: calendarValidationExample + '\ncheckCalendarField(document.querySelector("input"));' });
    assert.match(await describeBookingValidation(page), /"field":"Email address","type":"email","causes":\["customError"\],"message":"Enter a valid date/);
  } finally {
    await browser.close();
  }
});

test("directory benchmark verifies SQLite recovery, result visibility, input contrast, and live regions", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "paired-directory-check-"));
  const artifact = directoryReferences(directoryCopy.description).solui;
  const persistent = directoryReferences(directoryCopy.description, true, true).solui;
  const host = join(work, "host.js");
  await writeFile(host, artifact.host);
  const browser = await chromium.launch();
  const view = { width: 360, height: 780 };
  try {
    for (const trial of [
      { name: "valid" },
      { name: "hidden", css: "main h2 { opacity: 0 }", defect: /Show each matching name and team visibly/ },
      { name: "low-contrast", css: 'input[data-solui="term"] { color: #ccc; background: #fff }', defect: /search input text contrast/ },
      { name: "placeholder-contrast", source: persistent.source.replace("type=search", 'type=search placeholder="Name or team"'),
        css: 'input[data-solui="term"] { color: #222; background: #fff } input[data-solui="term"]::placeholder { color: #ccc }',
        persistentStatus: true, placeholderDiagnostics: true, defect: /optional placeholder contrast/ },
      { name: "persistent-status", source: persistent.source, persistentStatus: true },
      { name: "phase-in-status", source: persistent.source.replace("bind=problem", "bind=status"),
        persistentStatus: true, describeState: true, audits: 1, defect: /Expected visible live status .* observed \["loading"\]/ },
      { name: "row-key-for-name", source: persistent.source.replace("field=name", "field=key"),
        persistentStatus: true, describeState: true, audits: 1, defect: /response supplied name .* team "Editorial".*Observed level-two headings \[/ },
      { name: "conditional-status", persistentStatus: true, defect: /Use the same live status element throughout the search/ },
      { name: "wrong-description", source: persistent.source.replace(directoryCopy.description, "Unchanged draft"),
        persistentStatus: true, copyDiagnostics: true, defect: /description must show.*Visible paragraphs.*Unchanged draft/ },
      { name: "wrong-title", source: persistent.source.replaceAll('"' + directoryCopy.title + '"', '"Unchanged title"'),
        initialDiagnostics: true, audits: 0, defect: /Show one visible level-one heading named .* inside main/ },
    ]) {
      const output = join(work, trial.name);
      const options = { host };
      if (trial.css) {
        options.css = join(work, trial.name + ".css");
        await writeFile(options.css, trial.css);
      }
      await publish(output, await prepareBuild(trial.source ?? artifact.source, options));
      const fixture = await openDirectoryFixture();
      const boundary = await serve(output, 0, fixture.search);
      const context = await browser.newContext({ viewport: view });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(1500);
        await page.goto(boundary.url);
        const inputChecks = [];
        const defects = await assessDirectory(page, view, directoryCopy.description, new Set(), undefined, {
          checkRenderedText: true, inputChecks, holdEditorial: fixture.holdEditorial, persistentStatus: trial.persistentStatus,
          copyDiagnostics: trial.copyDiagnostics, initialDiagnostics: trial.initialDiagnostics,
          placeholderDiagnostics: trial.placeholderDiagnostics, describeState: trial.describeState,
        });
        assert.equal(inputChecks.length, trial.audits ?? 2);
        if (trial.defect) assert.match(defects.join("\n"), trial.defect);
        else {
          assert.deepEqual(defects, []);
          assert.ok(inputChecks.every(check => check.ratio >= 4.5));
        }
      } finally {
        await context.close();
        await new Promise(resolve => boundary.server.close(resolve));
        fixture.close();
      }
    }
  } finally {
    await browser.close();
  }
});
