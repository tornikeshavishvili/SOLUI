import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import test from "node:test";
import { replaceProperty } from "../dist/repair.js";
import { compile, predictLayout, prepareBuild, publish } from "../dist/index.js";
import { parseScenarios, verify } from "../dist/verify.js";
import { chromium, firefox, webkit } from "playwright";
import { serve } from "../dist/serve.js";
import { watchApp } from "../dist/live.js";
import { exportSite } from "../dist/export.js";
import { openDirectory } from "../examples/directory-store.mjs";
import availability from "../examples/availability.api.mjs";

const exec = promisify(execFile);
const original = await readFile("examples/appointment.solui", "utf8");
const scenarios = parseScenarios(JSON.parse(await readFile("examples/appointment.scenarios.json", "utf8")));
const views = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
  { width: 844, height: 390, scheme: "dark" },
];

function sameScreenRegion([x, y, w, h], [left, top, width, height]) {
  const intersection = Math.max(0, Math.min(x + w, left + width) - Math.max(x, left)) *
    Math.max(0, Math.min(y + h, top + height) - Math.max(y, top));
  return intersection > Math.max(w * h, width * height) / 2;
}

test("projects runtime data replacement and nearest positioned ancestors across browsers", async t => {
  const source = `app layout version=1 brand=false{
state query=""
collection projects{
item old name="Design 1"
}
page home "Projects"{
heading title "Projects"
stack frame @position=relative @width=240 @height=100 @border=outline{
stack inner @width=150 @height=30 @padding=10{
stack pin @position=absolute @x="25%" @y=24 @width=20 @height=16
}
}
repeat listing=projects filter=query sort=name empty="No matching projects"{
text entry field=name @height=32
}
stack footer @height=12
}
}`;
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "spatial-data-"));
  const app = compile(source, { spatial: true });
  await publish(work, await prepareBuild(source, {}, app));
  const { server, url } = await serve(work);
  try {
    for (const [engine, browserType] of Object.entries({ chromium, firefox, webkit })) {
      await t.test(engine, async () => {
        const browser = await browserType.launch();
        try {
          const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
          await page.goto(url);
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          const variants = [
            { ids: ["listing--entry--item--old"] },
            { collections: { projects: [
              { key: "twelve", fields: { name: "Design 12" } },
              { key: "other", fields: { name: "Operations" } },
              { key: "two", fields: { name: "Design 2" } },
            ] }, state: { query: "design" }, ids: ["listing--entry--item--two", "listing--entry--item--twelve"] },
            { state: { query: "missing" }, ids: [] },
          ];
          for (const variant of variants) {
            const collections = variant.collections ?? variants[1].collections;
            const options = { collections: variant === variants[0] ? undefined : collections, state: variant.state, views: [views[0]] };
            if (options.collections) await page.evaluate(({ state, collections }) => window.solui.batch(state, collections), options);
            const result = predictLayout(app, options).results[0];
            const actual = await page.locator("[data-solui]:visible").evaluateAll(elements => elements.map(node => {
              const { x, y, width, height } = node.getBoundingClientRect();
              return [node.dataset.solui, [x, y, width, height]];
            }));
            assert.deepEqual(result.elements.filter(([id]) => id.includes("--item--")).map(([id]) => id), variant.ids);
            assert.deepEqual(actual.filter(([id]) => id.includes("--item--")).map(([id]) => id), variant.ids);
            for (const id of ["pin", "listing", "footer", ...variant.ids]) {
              const box = result.elements.find(row => row[0] === id)[3];
              const real = actual.find(row => row[0] === id)[1];
              assert(sameScreenRegion(box, real), `${id}: ${box} versus ${real}`);
            }
          }
        } finally {
          await browser.close();
        }
      });
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test("layout constraints match browser geometry across sizing, margins, direction and wrapping", async t => {
  const arrangements = [
    { width: 240, wrap: "nowrap", items: ["@basis=40 @maxWidth=65", "@basis=40"] },
    { width: 180, wrap: "nowrap", items: ["@basis=120 @minWidth=100", "@basis=120"] },
    { width: 200, wrap: "nowrap", items: ["@basis=40 @grow=0.2 @margin=4", "@basis=40 @grow=0.2"] },
    { width: 216, wrap: "wrap", items: ["@basis=50 @width=130", "@basis=100", "@basis=95"] },
  ];
  const rows = arrangements.flatMap(({ width, wrap, items }) => ["ltr", "rtl"].flatMap(dir =>
    ["row", "row-reverse"].map(direction => ({ width, wrap, items, dir, direction }))));
  const source = `app geometry version=1 brand=false maxWidth="75%"{
state chosen=false
action choose{toggle chosen}
style spacing gap=18 bg="#214755"{
at expanded gap=26
}
collection entries{
item a name=A
item b name=B
}
page home "Flex comparison"{
${rows.map(({ width, wrap, items, dir, direction }, index) =>
    `row line${index} @width=${width} @wrap=${wrap} @direction=${direction} dir=${dir} @gap=10 @justify=space-between{
${items.map((properties, i) => `stack cell${index}-${i} @height=20 ${properties}`).join("\n")}
}`).join("\n")}
grid percent @columns=2 @width=240 @height=160 @gap="10%"{
stack cell-grid-one @height=20
stack cell-grid-two @height=20
stack cell-grid-three @height=20
}
row buttons style=spacing{
button chooseOne "One" action=choose
button chooseTwo "Two" action=choose
}
row inlineButtons style=spacing @gap=13 @bg="#f5be6e"{
button chooseThree "Three" action=choose
}
repeat tiles=entries grid=true style=spacing{
stack tile @height=20
}
}
}`;
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "flex-constraints-"));
  const app = compile(source, { spatial: true });
  await publish(work, await prepareBuild(source, {}, app));
  const { server, url } = await serve(work);
  const view = { width: 800, height: 800 };
  const projection = predictLayout(app, { views: [view], limit: 200 }).results[0];
  const planned = new Map(projection.elements.map(([id, , , box]) => [id, box]));
  try {
    for (const [engine, browserType] of Object.entries({ chromium, firefox, webkit })) {
      await t.test(engine, async () => {
        const browser = await browserType.launch();
        try {
          const page = await browser.newPage({ viewport: view });
          await page.goto(url);
          const home = await page.locator('[data-solui="home"]').evaluate(node => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return { widthCap: getComputedStyle(node).getPropertyValue("--max-content").trim(), box: [x, y, width, height] };
          });
          assert.equal(home.widthCap, "75%");
          assert(sameScreenRegion(planned.get("home"), home.box));
          const actual = await page.locator("[data-solui^=cell]").evaluateAll(elements => elements.map(node => {
            const { x, y, width, height } = node.getBoundingClientRect();
            return [node.dataset.solui, [x, y, width, height]];
          }));
          assert.equal(actual.length, rows.reduce((count, row) => count + row.items.length, 3));
          for (const [id, rect] of actual) {
            const expected = planned.get(id);
            assert(sameScreenRegion(expected, rect), `${id}: ${expected} versus ${rect}`);
          }
          assert(await page.getByRole("button", { name: "Three" }).isVisible());
          for (const [width, gap] of [[800, "18px"], [1000, "26px"]]) {
            await page.setViewportSize({ width, height: 800 });
            const styles = await page.locator('[data-solui="buttons"], [data-solui="inlineButtons"], [data-solui="tiles"]')
              .evaluateAll(nodes => nodes.map(node => {
                const computed = getComputedStyle(node);
                return [computed.gap, computed.backgroundColor];
              }));
            assert.deepEqual(styles, [[gap, "rgb(33, 71, 85)"], ["13px", "rgb(245, 190, 110)"], [gap, "rgb(33, 71, 85)"]]);
          }
        } finally {
          await browser.close();
        }
      });
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test("finds a live clipping defect, patches one property, and rechecks browser behavior", async (t) => {
  const start = performance.now();
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "browser-"));
  const seeded = original.replace('text intro label=', 'text intro maxWidth=100 clip=true label=');
  const seedPath = join(work, "seeded.solui");
  const seedOutput = join(work, "seeded");
  await writeFile(seedPath, seeded);
  await exec(process.execPath, ["dist/cli.js", "build", seedPath, seedOutput]);
  const before = await verify(seedOutput, [views[0]], scenarios);
  const defect = before.results[0].diagnostics.find((entry) => entry.code === "horizontal-clipping");
  assert.equal(before.passed, false);
  assert.equal(defect?.id, "intro");
  assert.equal(defect.suggestion.property, "clip");
  assert.equal(defect.suggestion.value, false);
  assert.match(seeded.slice(defect.source.start, defect.source.end), /clip=true/);
  assert.ok(before.results[0].scenarios.every(({ passed }) => passed));

  const patched = replaceProperty(seeded, defect.id, "clip", true, false);
  assert.deepEqual(patched.affected, ["intro"]);
  assert.equal(patched.source, seeded.replace("clip=true", "clip=false"));
  assert.throws(() => replaceProperty(patched.source, defect.id, "clip", true, false), /changed since inspection/);
  const fixedPath = join(work, "fixed.solui");
  const fixedOutput = join(work, "fixed");
  const changePath = join(work, "change.json");
  await writeFile(changePath, JSON.stringify(defect.suggestion));
  const result = await exec(process.execPath, ["dist/cli.js", "patch", seedPath, changePath, fixedPath]);
  assert.deepEqual(JSON.parse(result.stdout).affected, ["intro"]);
  assert.equal(await readFile(fixedPath, "utf8"), patched.source);
  await exec(process.execPath, ["dist/cli.js", "build", fixedPath, fixedOutput]);
  const after = await verify(fixedOutput, views, scenarios);
  assert.equal(after.passed, true, JSON.stringify(after));
  assert.ok(after.results.every((result) => result.scenarios.every(({ passed }) => passed)));
  t.diagnostic(JSON.stringify({
    output: work,
    elapsedMs: Math.round(performance.now() - start),
    changedProperties: 1,
    detectedDefects: before.results[0].diagnostics.length,
    verifiedScenarioRuns: after.results.reduce((count, result) => count + result.scenarios.length, 0),
  }));
});

test("renders an RTL app with a trusted asynchronous host, then recovers from an error", async () => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "availability-"));
  await exec(process.execPath, ["dist/cli.js", "build", "examples/availability.solui", output, "--host", "examples/availability.host.js"]);
  const html = await readFile(join(output, "index.html"), "utf8");
  assert.match(html, /<html lang="ar" dir="rtl"/);
  const cases = parseScenarios(JSON.parse(await readFile("examples/availability.scenarios.json", "utf8")));
  const report = await verify(output, views, cases, undefined, availability);
  assert.equal(report.passed, true, JSON.stringify(report));
});

test("reports a functional regression when confirmation binds the wrong form field", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "regression-"));
  const input = join(work, "broken.solui");
  const output = join(work, "output");
  await writeFile(input, original.replace("set confirmation from=email", "set confirmation from=date"));
  await exec(process.execPath, ["dist/cli.js", "build", input, output]);
  const pointerScenarios = scenarios.map(scenario => ({ ...scenario, steps: scenario.steps.map(step =>
    step.op === "press" && step.id === "email" ? { op: "click", id: "confirm" } : step) }));
  const suitePath = join(work, "suite.json");
  const reportPath = join(work, "report.json");
  const selectedViews = views.slice(0, 2);
  await writeFile(suitePath, JSON.stringify({ views: selectedViews, scenarios: pointerScenarios }));
  let summary;
  await assert.rejects(exec(process.execPath, [
    "dist/cli.js", "verify", output, suitePath, "--summary", "--report", reportPath,
  ]), error => {
    assert.equal(error.code, 1);
    summary = JSON.parse(error.stdout);
    return true;
  });
  const report = JSON.parse(await readFile(reportPath, "utf8"));
  assert.equal(report.passed, false);
  assert.equal(summary.passed, false);
  assert.deepEqual(summary.views, selectedViews);
  assert.deepEqual(summary.unverified, report.unverified);
  assert.equal(summary.diagnostics.length, 1);
  const failures = report.results[0].diagnostics;
  assert.equal(failures.length, 1, JSON.stringify(failures));
  const { interactions: _trace, ...diagnostic } = failures[0];
  assert.deepEqual(summary.diagnostics[0], { ...diagnostic, views: [0, 1] });
  assert.equal(failures[0].code, "scenario");
  assert.equal(failures[0].id, "confirmationResult");
  assert.match(failures[0].message, /case@example\.test.*2027-01-15/);
  assert.equal(failures[0].writes[0].id, "action/book/0");
  assert.ok(failures[0].interactions.some(event =>
    event.event === "submit" && event.id === "bookingForm" && event.submitter === "confirm" && event.prevented));
  assert.ok(failures[0].interactions.some(event =>
    event.event === "pointerdown" && event.id === "confirm" && event.pointer.every(Number.isInteger)));
  for (const type of ["mousedown", "mouseup"]) {
    assert.ok(failures[0].interactions.some(event => event.event === type && event.id === "confirm"));
  }
  assert.ok(failures[0].interactions.some(event => event.event === "click" && event.id === "confirm" && event.detail > 0));
  assert.doesNotMatch(JSON.stringify(failures[0].interactions), /case@example\.test|2027-01-15/);
  const withEcho = scenarios.map(scenario => ({
    ...scenario, steps: scenario.steps.map(step => step.id === "confirmationResult" ?
      { op: "echo", id: step.id, value: "email" } : step),
  }));
  const echo = await verify(output, [views[0]], withEcho);
  const suggestion = echo.results[0].diagnostics.find(entry => entry.id === "confirmationResult").suggestion;
  const change = join(work, "change.json");
  const fixed = join(work, "fixed.solui");
  await writeFile(change, JSON.stringify({
    changes: [suggestion],
    verify: { views: [views[0]], scenarios: withEcho },
  }));
  const repaired = await exec(process.execPath, ["dist/cli.js", "repair", input, change, fixed]);
  assert.deepEqual(JSON.parse(repaired.stdout).affected, ["action/book/0", "confirmationResult"]);
  assert.equal(await readFile(fixed, "utf8"), original.replace("from=email", 'from="email"'));
});

test("reports a broken explicit label in a trusted component and rechecks its repair", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "label-target-"));
  const input = join(work, "label.solui");
  const host = join(work, "label.host.js");
  const output = join(work, "site");
  await writeFile(input, 'app labels version=1 { page home "Booking" { heading title "Booking"; slot widget component=dateWidget {} } }');
  const component = id => "window.solui.define('dateWidget', root => {" +
    "root.innerHTML = '<label for=\"visit\">Appointment date <input type=\"date\" name=\"visit\"" + id + "></label>'; });";
  const build = () => exec(process.execPath, ["dist/cli.js", "build", input, output, "--host", host]);
  const view = [{ width: 390, height: 844 }];
  await writeFile(host, component(""));
  await build();
  const broken = await verify(output, view);
  const finding = broken.results[0].diagnostics.find(entry => entry.code === "unbound-label");
  assert.equal(broken.passed, false);
  assert.equal(finding?.id, "widget");
  assert.match(finding.message, /for="visit".*nested input has name="visit".*matching ID/);
  assert.match(finding.file, /label\.solui$/);
  await writeFile(host, component(' id="visit"'));
  await build();
  const fixed = await verify(output, view);
  assert.equal(fixed.passed, true, JSON.stringify(fixed.results[0].diagnostics));
  const inspected = await verify(output, view, [], { id: "widget", accessibility: true });
  assert.match(inspected.results[0].accessibility.tree, /textbox "Appointment date"/);
});

test("exercises filtered collections, form validation, dialog focus and keyboard cancel", async () => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "workboard-"));
  await exec(process.execPath, ["dist/cli.js", "build", "examples/workboard.solui", output]);
  const cases = parseScenarios(JSON.parse(await readFile("examples/workboard.scenarios.json", "utf8")));
  const report = await verify(output, views, cases);
  assert.equal(report.passed, true, JSON.stringify(report));
  await assert.rejects(verify(output, views, [{ name: "Typo", steps: [
    { op: "visible", id: "misspelled", value: false },
  ] }]), /Unknown rendered ID/);
  const inaccessible = await verify(output, [views[0]], parseScenarios([{ name: "Wrong accessible name", steps: [
    { op: "accessible", id: "create", role: "button", name: "Wrong name" },
  ] }]));
  assert.equal(inaccessible.passed, false);
  const finding = inaccessible.results[0].diagnostics.find(item => item.id === "create");
  assert.equal(finding?.code, "scenario");
  assert.match(finding.message, /Expected accessible role button with name "Wrong name"/);
  assert.ok(finding.source);
});

test("keyed rendering and atomic host updates work across browser engines", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "engines-"));
  const source = join(output, "workboard.solui");
  const workboard = await readFile("examples/workboard.solui", "utf8");
  const fixture = workboard.replace("card project variant=elevated", "card item variant=elevated")
    .replace("heading title level=2 field=name;", 'heading title level=2 field=name; input due "Due date" type=date;');
  const dateId = "cards--item~due--item--atlas";
  const scenario = parseScenarios([{ name: "Edit a repeated date", steps: [{ op: "fill", id: dateId, value: "2027-01-15" }] }])[0];
  const dateEdit = replaceProperty(fixture, dateId, "name", null, "dueDate");
  assert.deepEqual(dateEdit.affected, ["cards--item~due"]);
  await writeFile(source, fixture);
  await exec(process.execPath, ["dist/cli.js", "build", source, output]);
  const { server, url } = await serve(output);
  t.after(() => server.close());
  for (const engine of [chromium, firefox, webkit]) {
    await t.test(engine.name(), async () => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.goto(url);
        await page.getByRole("button", { name: "Add project" }).click();
        await page.evaluate(() => Promise.allSettled(document.getAnimations().map(animation => animation.finished)));
        const dialog = await page.getByRole("dialog").boundingBox();
        assert.ok(Math.abs(dialog.y + dialog.height / 2 - 390) < 2, JSON.stringify(dialog));
        await page.getByRole("textbox", { name: "Project name" }).fill("Sample");
        await page.getByRole("textbox", { name: "Owner" }).fill("Emily");
        await page.evaluate(() => {
          const status = document.querySelector('[data-solui="update"]');
          const composer = document.querySelector('[data-solui="composer"]');
          document.addEventListener("solui:change", event => {
            if (event.detail.state.includes("status")) window.projectStatusAtCommit ??= status.textContent;
          });
          composer.addEventListener("close", () => {
            window.projectStatusAtClose = status.textContent;
            window.projectStatusBoxAtClose = [status.offsetTop, status.getBoundingClientRect().height];
            const closedAt = performance.now();
            const observer = new MutationObserver(() => {
              window.projectStatusDelay = performance.now() - closedAt;
              observer.disconnect();
            });
            observer.observe(status, { subtree: true, childList: true, characterData: true });
            window.solui.set("status", "Saved after close");
            window.projectStatusDuringClose = status.textContent;
            window.solui.set("status", "Project added");
          }, { once: true });
        });
        await page.getByRole("button", { name: "Save project" }).click();
        await page.getByRole("heading", { name: "Sample" }).waitFor();
        await page.getByRole("status").getByText("Project added").waitFor();
        assert.equal(await page.evaluate(() => window.projectStatusAtCommit), "");
        assert.equal(await page.evaluate(() => window.projectStatusAtClose), "");
        assert.equal(await page.evaluate(() => window.projectStatusDuringClose), "");
        const statusDelay = await page.evaluate(() => window.projectStatusDelay);
        assert.ok(statusDelay >= 100, "Live status changed " + statusDelay + " ms after close");
        const statusBoxes = await page.getByRole("status").evaluate(node => ({
          atClose: window.projectStatusBoxAtClose,
          afterUpdate: [node.offsetTop, node.getBoundingClientRect().height],
        }));
        assert.ok(statusBoxes.atClose[1] > 0);
        assert.deepEqual(statusBoxes.atClose, statusBoxes.afterUpdate);
        const dates = await page.locator("[data-key] .date-field").evaluateAll(groups => groups.map(group => {
          const input = group.querySelector("input");
          return { id: input.id, linked: group.querySelector("label").control === input };
        }));
        assert.equal(dates.length, 4);
        assert.equal(new Set(dates.map(date => date.id)).size, 4);
        assert.ok(dates.every(date => date.linked));
        const renderedDate = page.locator('[data-solui="' + scenario.steps[0].id + '"]');
        await renderedDate.fill(scenario.steps[0].value);
        assert.equal(await renderedDate.inputValue(), "2027-01-15");
        const result = await page.evaluate(() => {
          const api = window.solui;
          const board = api.rows("projects");
          const firstCopy = api.row("projects", "atlas");
          firstCopy.fields.name = "Changed copy";
          const lookupBefore = api.row("projects", "atlas").fields.name;
          const first = document.querySelector('[data-key="atlas"]');
          api.set("query", "Habitat");
          const filtered = first.hidden;
          api.set("query", "");
          const restored = !first.hidden && first === document.querySelector('[data-key="atlas"]');
          const focused = first.querySelector("button");
          focused.focus();
          board[0].fields.name = "<img src=x>";
          api.replace("projects", board);
          const retained = first === document.querySelector('[data-key="atlas"]') && document.activeElement === focused;
          const rejected = [];
          for (const bad of [[board[0], board[0]], [{ key: "missing", fields: {} }], [{ key: "bad key", fields: {} }]]) {
            try {
              api.batch({ status: "invalid" }, { projects: bad });
            } catch {
              rejected.push(api.get("status") === "Project added" && api.rows("projects").length === 4);
            }
          }
          let limited = false;
          try {
            api.batch({ status: "invalid" }, { projects: Array(10001).fill(board[0]) });
          } catch (error) {
            limited = /at most 10000 rows/.test(error.message) &&
              api.get("status") === "Project added" && api.rows("projects").length === 4;
          }
          return {
            retained, restored, filtered, rejected, escaped: !first.querySelector("img"),
            lookupBefore, lookupAfter: api.row("projects", "atlas").fields.name,
            missing: api.row("projects", "absent") === undefined, limited,
            title: first.querySelector("h2").textContent,
            values: [...document.querySelectorAll("tbody tr[data-key] td:first-child")].map(cell => cell.textContent),
          };
        });
        assert.deepEqual(result.rejected, [true, true, true]);
        assert.ok(result.retained);
        assert.ok(result.filtered && result.restored);
        assert.ok(result.escaped);
        assert.equal(result.title, "<img src=x>");
        assert.equal(result.lookupBefore, "Atlas map");
        assert.equal(result.lookupAfter, "<img src=x>");
        assert.ok(result.missing);
        assert.ok(result.limited);
        assert.deepEqual(result.values, ["<img src=x>", "Dispatch newsletter", "Habitat field guide", "Sample"]);
        await page.getByRole("link", { name: "Directory" }).click();
        await page.getByRole("table").waitFor();
        assert.deepEqual(errors, []);
      } finally {
        await browser.close();
      }
    });
  }
});

test("native number controls preserve numeric state through editing, validation and actions", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "number-controls-"));
  const input = join(output, "count.solui");
  await writeFile(input, 'app tally "Tally" version=1 { state count value=1; state raw value=""; ' +
    'action increment { add count by=1; } ' +
    'action copy { set count from=quantity; set raw from=quantity; add count by=1; } ' +
    'page counter "Tally" { heading title "Tally"; input current "Current count" type=number min=1 step=0.5 bind=count required=true; ' +
    'button incrementButton "Increment" action=increment; text result bind=count live=true; ' +
    'form quantities action=copy { input quantity "New count" type=number min=1 step=0.5 required=true; ' +
    'button copyButton "Set and increment" submit=true; } } }');
  await exec(process.execPath, ["dist/cli.js", "build", input, output]);
  const { server, url } = await serve(output);
  t.after(() => server.close());
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(url);
    const current = page.getByRole("spinbutton", { name: "Current count" });
    const state = key => page.evaluate(key => window.solui.get(key), key);
    await current.fill("3.5");
    assert.equal(await state("count"), 3.5);
    await current.fill("");
    assert.equal(await current.inputValue(), "");
    assert.equal(await state("count"), 3.5);
    await page.getByRole("button", { name: "Increment", exact: true }).press("Enter");
    assert.equal(await current.inputValue(), "4.5");
    const quantity = page.getByRole("spinbutton", { name: "New count" });
    await quantity.fill("0.5");
    await quantity.press("Enter");
    assert.equal(await state("count"), 4.5);
    await quantity.fill("7.5");
    await quantity.press("Enter");
    assert.equal(await state("count"), 8.5);
    assert.equal(await state("raw"), "7.5");
    assert.equal(await page.getByRole("status").textContent(), "8.5");
  } finally {
    await browser.close();
  }
});

test("native and fallback date and time controls reject invalid values and preserve valid submissions", async t => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "date-time-"));
  const input = join(work, "schedule.solui");
  const output = join(work, "site");
  await writeFile(input, 'app schedule version=1 { state selectedDay value=""; state selectedTime value=""; ' +
    'action confirm { set selectedDay from=day; set selectedTime from=hour; go saved; } ' +
    'page booking "Booking" { heading bookingTitle "Book a visit"; form bookingForm action=confirm { ' +
    'input day "Day" type=date required=true min="2028-02-27" max="2028-03-11" step=2 lang=ar-EG; ' +
    'input hour "Time" type=time required=true min="22:30" max="02:30" step=1800 lang=fa-IR; ' +
    'button submit "Confirm visit" submit=true; } } page saved "Saved" { heading savedTitle "Saved visit"; ' +
    'text confirmedDay bind=selectedDay; text confirmedTime bind=selectedTime; } }');
  await exec(process.execPath, ["dist/cli.js", "build", input, output]);
  const preview = await serve(output);
  try {
    for (const engine of [chromium, firefox, webkit]) await t.test(engine.name(), async () => {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage();
        await page.goto(preview.url);
        const day = page.getByLabel("Day", { exact: true });
        const hour = page.getByLabel("Time", { exact: true });
        const submit = page.getByRole("button", { name: "Confirm visit" });
        const enter = (field, value) => field.evaluate((node, value) => {
          node.value = value;
          node.dispatchEvent(new Event("input", { bubbles: true }));
          return node.validity.valid;
        }, value);
        for (const [field, format] of [[day, "YYYY-MM-DD"], [hour, "HH:MM"]]) {
          if (await field.evaluate(node => node.type === "text")) {
            assert.equal(await field.getAttribute("placeholder"), format);
            assert.ok((await field.getAttribute("aria-description")).startsWith(format));
          }
        }
        assert.equal(await enter(hour, "00:30"), true);
        await day.evaluate(node => node.setCustomValidity("This date is unavailable."));
        assert.equal(await enter(day, "2028-02-29"), false);
        assert.equal(await day.evaluate(node => node.validationMessage), "This date is unavailable.");
        await day.evaluate(node => node.setCustomValidity(""));
        for (const invalid of ["2028-02-30", "2028-03-12", "2028-02-28"]) {
          assert.equal(await enter(day, invalid), false, invalid);
          await submit.press("Enter");
          assert.equal(await page.getByRole("heading", { name: "Book a visit" }).isVisible(), true);
        }
        const dateFallback = await day.evaluate(node => node.type === "text");
        const timeFallback = await hour.evaluate(node => node.type === "text");
        if (dateFallback) assert.equal(await enter(day, "٢٠٢٨-٠٢-٣٠"), false);
        if (timeFallback) assert.equal(await enter(hour, "۲۴:۰۰"), false);
        const dayEntry = dateFallback ? "٢٠٢٨-٠٢-٢٩" : "2028-02-29";
        await day.fill(dayEntry);
        assert.equal(await day.inputValue(), dayEntry);
        assert.equal(await day.evaluate(node => node.validity.valid), true);
        if (engine === firefox && !dateFallback) {
          assert.equal(await day.evaluate(node => getComputedStyle(node).colorScheme), "dark");
          await page.emulateMedia({ forcedColors: "active" });
          assert.ok(await day.evaluate(node => getComputedStyle(node).colorScheme === getComputedStyle(document.documentElement).colorScheme));
          await page.emulateMedia({ forcedColors: "none" });
          await hour.focus();
          assert.ok(await day.evaluate(node => getComputedStyle(node).colorScheme === getComputedStyle(document.documentElement).colorScheme));
        }
        for (const invalid of ["24:00", "13:00", "23:10"]) {
          assert.equal(await enter(hour, invalid), false, invalid);
          await submit.press("Enter");
          assert.equal(await page.getByRole("heading", { name: "Book a visit" }).isVisible(), true);
        }
        const timeEntry = timeFallback ? "۰۰:۳۰" : "00:30";
        assert.equal(await enter(hour, timeEntry), true);
        assert.equal(await hour.inputValue(), timeEntry);
        await submit.press("Enter");
        await page.getByRole("heading", { name: "Saved visit" }).waitFor();
        assert.equal(await page.locator('[data-solui="confirmedDay"]').textContent(), "2028-02-29");
        assert.equal(await page.locator('[data-solui="confirmedTime"]').textContent(), "00:30");
      } finally {
        await browser.close();
      }
    });
  } finally {
    await new Promise(resolve => preview.server.close(resolve));
  }
});

test("directory calls its real HTTP API and mounts and removes a supplied component", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "directory-"));
  const filename = join(output, "directory.sqlite");
  const legacy = new DatabaseSync(filename);
  try {
    legacy.exec("CREATE TABLE contacts (id TEXT PRIMARY KEY, name TEXT NOT NULL, team TEXT NOT NULL, UNIQUE(name, team)) STRICT;");
    legacy.prepare("INSERT INTO contacts (id, name, team) VALUES (?, ?, ?)").run("upgrade-fixture", "Existing Contact", "Operations");
  } finally {
    legacy.close();
  }
  const store = openDirectory(filename);
  const directory = store.handler;
  await exec(process.execPath, [
    "dist/cli.js", "build", "examples/directory.solui", output, "--host", "examples/directory.host.js",
  ]);
  const cases = parseScenarios(JSON.parse(await readFile("examples/directory.scenarios.json", "utf8")));
  const report = await verify(output, views, cases, undefined, directory);
  assert.equal(report.passed, true, JSON.stringify(report));
  const { server, url } = await serve(output, 0, directory);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(url);
    await page.getByRole("searchbox").fill("design");
    await page.getByRole("button", { name: "Search" }).click();
    const avatar = page.locator('[data-solui="results--member--mark--item--mia-chen"] [data-mount]');
    await avatar.getByText("MC").waitFor();
    assert.equal(await page.locator("[data-fallback]").first().isVisible(), false);
    await page.getByRole("searchbox").fill("community");
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByText("No teammates found.").waitFor();
    assert.equal(await avatar.count(), 0);
    await page.getByRole("textbox", { name: "Full name" }).fill("Élodie Martin");
    await page.getByRole("textbox", { name: "Team" }).fill("Operations");
    await page.getByRole("button", { name: "Add teammate" }).click();
    await page.getByRole("status").getByText("Élodie Martin").waitFor();
    await page.getByRole("button", { name: "Add teammate" }).click();
    await page.getByRole("status").getByText("This teammate is already listed in that team.").waitFor();
    await page.reload();
    await page.getByRole("searchbox").fill("ÉLODIE");
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByRole("heading", { name: "Élodie Martin" }).waitFor();
    const second = openDirectory(filename);
    const restarted = await serve(output, 0, second.handler);
    try {
      const legacyResult = await fetch(restarted.url + "api/directory?q=Existing+Contact");
      assert.deepEqual(await legacyResult.json(), [{ key: "upgrade-fixture", fields: { name: "Existing Contact", team: "Operations" } }]);
      const result = await fetch(restarted.url + "api/directory?q=" + encodeURIComponent("élodie"));
      assert.equal(result.status, 200);
      assert.deepEqual((await result.json()).map(row => row.fields.name), ["Élodie Martin"]);
      const create = () => fetch(restarted.url + "api/directory", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "New Contact", team: "Operations" }),
      });
      const responses = await Promise.all([create(), create()]);
      assert.deepEqual(responses.map(response => response.status).sort(), [201, 409]);
      const keyed = (origin, name, key) => fetch(origin + "api/directory", {
        method: "POST", headers: { "content-type": "application/json", "idempotency-key": key },
        body: JSON.stringify({ name, team: "Operations" }),
      });
      const key = '"8f2fdecb-f3dd-431c-9afd-ed2c0296461b"';
      const simultaneous = await Promise.all([keyed(url, "Retried Contact", key), keyed(restarted.url, " Retried Contact ", key.toUpperCase())]);
      assert.deepEqual(simultaneous.map(response => response.status), [201, 201]);
      assert.deepEqual(await Promise.all(simultaneous.map(response => response.json())), ["Retried Contact", "Retried Contact"]);
      const conflict = await keyed(restarted.url, "Changed Payload", key);
      assert.equal(conflict.status, 409);
      assert.equal((await conflict.json()).code, "idempotency_conflict");
      assert.equal((await keyed(url, "Invalid Key", "unquoted")).status, 400);
      const retried = await fetch(restarted.url + "api/directory?q=Retried+Contact");
      assert.deepEqual((await retried.json()).map(row => row.fields.name), ["Retried Contact"]);
    } finally {
      await new Promise(resolve => restarted.server.close(resolve));
      second.close();
    }
  } finally {
    await browser.close();
  }
});

test("keyboard focus stays visible on the directory search button while it is busy", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "directory-busy-focus-"));
  await exec(process.execPath, ["dist/cli.js", "build", "examples/directory.solui", output, "--host", "examples/directory.host.js"]);
  const directory = openDirectory(join(output, "directory.sqlite"));
  const { server, url } = await serve(output, 0, directory.handler);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    directory.close();
  });
  const browser = await chromium.launch();
  try {
    for (const colorScheme of ["light", "dark"]) {
      const page = await browser.newPage({ colorScheme, viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(4000);
      const response = Promise.withResolvers();
      try {
        await page.route(request => request.pathname === "/api/directory", async route => {
          await response.promise;
          await route.continue();
        }, { times: 1 });
        await page.goto(url);
        const input = page.getByRole("searchbox", { name: "Name or team" });
        const button = page.getByRole("button", { name: "Search" });
        await input.fill("design");
        await button.press("Enter");
        await page.getByText("Searching…", { exact: true }).waitFor();
        assert.equal(await button.getAttribute("aria-disabled"), "true");
        const focus = await button.evaluate(node => ({
          visible: node.matches(":focus-visible"),
          style: getComputedStyle(node).outlineStyle,
          color: getComputedStyle(node).outlineColor,
        }));
        assert.deepEqual(focus, { visible: true, style: "solid",
          color: await input.evaluate(node => getComputedStyle(node).color) });
        response.resolve();
        await page.getByRole("heading", { name: "Mia Chen", exact: true }).waitFor();
      } finally {
        response.resolve();
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});

test("service outcome actions run once for the current request after committing its result", async t => {
  await mkdir(".solui", { recursive: true });
  const root = await mkdtemp(join(".solui", "service-outcomes-"));
  const source = join(root, "app.solui");
  const host = join(root, "host.js");
  const output = join(root, "site");
  await writeFile(source, `app serviceTest version=1 {
    state status=idle; state result="";
    state successes=0; state empties=0; state failures=0; state timeouts=0;
    service lookup status=status result=result timeout=1500
      onSuccess=accepted onEmpty=missing onError=failed onTimeout=expired;
    action accepted { add successes; emit observe; }
    action missing { add empties; }
    action failed { add failures; }
    action expired { add timeouts; }
    action search { request lookup query="$form.query"; }
    page home "Service results" {
      heading title "Service results";
      form inputForm=search { input query "Query" required=true; button send "Search"; }
      text progress bind=status;
    }
  }`);
  await writeFile(host, `window.solui.provide("lookup", ["query"], ({query}) => {
    if (query === "slow") return new Promise(resolve => { window.finishSlow = resolve; });
    if (query === "timeout") return new Promise(() => {});
    if (query === "failure") throw new Error("Requested test failure");
    return query === "empty" ? "" : query;
  });
  document.addEventListener("solui:action", event => {
    if (event.detail.name === "observe") window.committedResult = window.solui.get("result");
  });`);
  await exec(process.execPath, ["dist/cli.js", "build", source, output, "--host", host]);
  const { server, url } = await serve(output, 0);
  t.after(() => new Promise(resolve => server.close(resolve)));
  for (const engine of [chromium, firefox, webkit]) await t.test(engine.name(), async () => {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      await page.goto(url);
      const search = async query => {
        await page.getByRole("textbox", { name: "Query" }).fill(query);
        await page.getByRole("button", { name: "Search" }).click();
      };
      const count = (name, value) => page.waitForFunction(([state, expected]) => window.solui.get(state) === expected,
        [name, value], { timeout: 5000 });
      await search("empty");
      await count("empties", 1);
      await search("empty");
      await count("empties", 2);
      await search("failure");
      await count("failures", 1);
      await search("slow");
      await search("available");
      await count("successes", 1);
      await page.evaluate(async () => { window.finishSlow(""); await new Promise(resolve => setTimeout(resolve, 0)); });
      await search("timeout");
      await count("timeouts", 1);
      assert.deepEqual(await page.evaluate(() => ({
        counts: ["empties", "successes", "failures", "timeouts"].map(key => window.solui.get(key)),
        committed: window.committedResult,
      })), { counts: [2, 1, 1, 1], committed: "available" });
    } finally {
      await browser.close();
    }
  });
});

test("service and component re-registration preserve the latest live instance and request", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "directory-restart-"));
  const directory = openDirectory(join(output, "directory.sqlite"));
  const delayed = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const completed = Promise.withResolvers();
  const host = join(output, "registration.js");
  const source = join(output, "directory.solui");
  const example = await readFile("examples/directory.solui", "utf8");
  await writeFile(source, example.replace("submit=true disabledWhen=busy focusableWhenDisabled=true", "submit=true"));
  await writeFile(host, [
    'const get = async ({ query }, signal) => {',
    '  const response = await fetch("/api/directory?" + new URLSearchParams({ q: query }), { signal });',
    '  if (!response.ok) throw new Error("Search rejected");',
    '  return response.json();',
    '};',
    'const firstSearch = window.solui.provide("search", ["query"], get);',
    'firstSearch();',
    'window.solui.provide("search", ["query"], get);',
    'firstSearch();',
    'function avatar(root, { key }) {',
    '  root.textContent = window.solui.rows("people").find(row => row.key === key).fields.name.split(" ").map(word => word[0]).join("");',
    '}',
    'const firstAvatar = window.solui.define("avatar", avatar);',
    'firstAvatar();',
    'window.solui.define("avatar", avatar);',
    'firstAvatar();',
  ].join("\n"));
  await exec(process.execPath, ["dist/cli.js", "build", source, output, "--host", host]);
  const { server, url } = await serve(output, 0, async (request, response) => {
    if (new URL(request.url, url).searchParams.get("q") !== "design") {
      await directory.handler(request, response);
      return;
    }
    entered.resolve();
    await delayed.promise;
    try {
      await directory.handler(request, response);
    } finally {
      completed.resolve();
    }
  });
  t.after(async () => {
    delayed.resolve();
    await new Promise(resolve => server.close(resolve));
    directory.close();
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(url);
    await page.getByRole("searchbox").fill("design");
    await Promise.all([
      page.waitForRequest(request => request.url().endsWith("?q=design"), { timeout: 3000 }),
      page.getByRole("button", { name: "Search" }).click(),
    ]);
    await entered.promise;
    await page.getByRole("searchbox").fill("editorial");
    await Promise.all([
      page.waitForEvent("requestfailed", {
        predicate: request => request.url().endsWith("?q=design"),
        timeout: 3000,
      }),
      page.getByRole("button", { name: "Search" }).click(),
    ]);
    await page.getByRole("heading", { name: "Alex Reed" }).waitFor();
    await page.locator("[data-mount]").getByText("AR", { exact: true }).waitFor();
    delayed.resolve();
    await completed.promise;
    assert.deepEqual(await page.evaluate(() => ({
      status: window.solui.get("status"),
      busy: window.solui.get("busy"),
      names: window.solui.rows("people").map(row => row.fields.name),
    })), { status: "success", busy: false, names: ["Alex Reed", "Nina West"] });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("a deadline releases a stalled service and ignores its eventual SQLite response", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "directory-deadline-"));
  const directory = openDirectory(join(output, "directory.sqlite"));
  const release = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const source = join(output, "directory.solui");
  const host = join(output, "late.js");
  const example = await readFile("examples/directory.solui", "utf8");
  await writeFile(source, example.replace("timeout=10000", "timeout=1500"));
  const provider = await readFile("examples/directory.host.js", "utf8");
  await writeFile(host, provider
    .replace('fetch("/api/directory?" + params, { signal, credentials: "same-origin" })',
      'fetch("/api/directory?" + params, { credentials: "same-origin" })')
    .replace('const params = new URLSearchParams',
      'signal.addEventListener("abort", () => { window.directoryTimedOut = query; }, { once: true });\n  const params = new URLSearchParams')
    .replace("return response.json();", "const rows = await response.json(); window.directoryLastResponse = query; return rows;"));
  await exec(process.execPath, ["dist/cli.js", "build", source, output, "--host", host]);
  let stalledRequests = 0;
  const { server, url } = await serve(output, 0, async (request, response) => {
    if (new URL(request.url, url).searchParams.get("q") === "design") {
      stalledRequests++;
      entered.resolve();
      await release.promise;
    }
    await directory.handler(request, response);
  });
  t.after(async () => {
    release.resolve();
    await new Promise(resolve => server.close(resolve));
    directory.close();
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(url);
    const searchbox = page.getByRole("searchbox");
    const search = page.getByRole("button", { name: "Search" });
    await searchbox.fill("design");
    await search.click();
    await entered.promise;
    const feedback = page.locator('[data-solui="searchStatus"]');
    await feedback.getByText("Searching…").waitFor();
    assert.ok(await search.isDisabled());
    assert.ok(await search.evaluate(node => document.activeElement === node));
    await page.keyboard.press("Enter");
    await searchbox.press("Enter");
    await page.locator('[data-solui="searchForm"]').evaluate(form => HTMLFormElement.prototype.requestSubmit.call(form));
    await page.getByText("The request timed out. Please try again.", { exact: true }).waitFor();
    assert.equal(stalledRequests, 1);
    assert.ok(await search.isEnabled());
    assert.equal(await page.evaluate(() => window.directoryTimedOut), "design");
    await searchbox.fill("editorial");
    await search.click();
    await page.getByRole("heading", { name: "Alex Reed" }).waitFor();
    release.resolve();
    await page.waitForFunction(() => window.directoryLastResponse === "design");
    assert.deepEqual(await page.evaluate(() => ({
      status: window.solui.get("status"),
      busy: window.solui.get("busy"),
      names: window.solui.rows("people").map(row => row.fields.name),
    })), { status: "success", busy: false, names: ["Alex Reed", "Nina West"] });
    assert.equal(await page.getByRole("heading", { name: "Mia Chen" }).count(), 0);
    assert.equal(await feedback.textContent(), "");
  } finally {
    await browser.close();
  }
});

test("audits otherwise unvisited pages and reports scoped geometry exceptions", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "verify-pages-"));
  const input = join(work, "scoped.solui");
  const output = join(work, "out");
  await writeFile(input, original
    .replace('text confirmationLabel label="Email address"', 'text confirmationLabel label="Email address" clip=true maxWidth=12 requirement=INFO-1')
    .replace('text confirmationResult bind=confirmation live=true', 'text confirmationResult bind=confirmation live=true private=true'));
  await exec(process.execPath, ["dist/cli.js", "build", input, output]);
  const config = [{ width: 390, height: 844 }];
  const report = await verify(output, config);
  assert.equal(report.passed, false);
  const [finding] = report.results[0].diagnostics;
  assert.equal(finding.page, "receipt");
  assert.equal(finding.id, "confirmationLabel");
  assert.equal(finding.requirement, "INFO-1");
  const accepted = await verify(output, config, [], undefined, undefined, [
    { id: "confirmationLabel", code: "horizontal-clipping", page: "receipt", maxWidth: 390, reason: "Intentional fixture exception" },
  ]);
  assert.equal(accepted.passed, true);
  assert.equal(accepted.results[0].diagnostics[0].severity, "intentional");
  const bookingSteps = scenarios[1].steps;
  const confirmation = bookingSteps.findIndex(step => step.op === "text" && step.id === "confirmationResult");
  assert.ok(confirmation > 0);
  const inspection = await verify(output, config, [], {
    id: "confirmationResult", accessibility: true,
    limit: 1,
    scenario: { name: "Submit and inspect", steps: bookingSteps.slice(0, confirmation) },
  });
  assert.equal(inspection.results[0].elements[0].id, "confirmationResult");
  assert.equal(inspection.results[0].elements[0].label, undefined);
  assert.match(inspection.results[0].accessibility.withheld, /private content/);
  assert.ok(!JSON.stringify(inspection).includes("case@example.test"));
  const accessible = await verify(output, config, [], { id: "bookingForm", accessibility: true });
  assert.match(accessible.results[0].accessibility.tree, /textbox "Email address"/);
});

test("publishes a repaired source only after the supplied browser checks pass", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "guarded-"));
  const input = join(work, "seed.solui");
  const spec = join(work, "repair.json");
  const output = join(work, "fixed.solui");
  const seed = original.replace("text intro label=", "text intro maxWidth=12 clip=true label=");
  await writeFile(input, seed);
  const command = [process.execPath, ["dist/cli.js", "repair", input, spec, output]];
  const verify = { views: [views[0]], scenarios };
  const changes = [{ id: "intro", property: "clip", expected: true, value: false }];
  const protectedLayout = { name: "Keep native form controls and padding", requirement: "BOOK-STYLE-1", steps: [
    { op: "css", id: "email", property: "padding-inline-start", value: "16px" },
    { op: "size", id: "email", height: 52, tolerance: 1 },
    { op: "preserve", id: "email", properties: ["visible", "value", "width", "style:padding-inline-start"] },
  ] };
  await writeFile(spec, JSON.stringify({ changes: [...changes, {
    id: "confirmationResult", property: "bind", expected: "confirmation", value: "missing",
  }], verify }));
  await assert.rejects(exec(...command), error => error.code === 1 && error.stderr.includes("Unknown state"));
  await assert.rejects(readFile(output), { code: "ENOENT" });
  await writeFile(spec, JSON.stringify({ changes, verify: { ...verify, scenarios: [
    { name: "Independent oracle fails", steps: [{ op: "text", id: "intro", value: "Some other sentence" }] },
  ] } }));
  await assert.rejects(exec(...command), error => error.code === 1 && JSON.parse(error.stdout).saved === false);
  await assert.rejects(readFile(output), { code: "ENOENT" });
  const guarded = { ...verify, scenarios: [...scenarios, protectedLayout] };
  await writeFile(spec, JSON.stringify({ changes: [...changes, {
    id: "email", property: "value", expected: null, value: "unexpected@example.test",
  }], verify: guarded }));
  await assert.rejects(exec(...command), error => {
    const result = JSON.parse(error.stdout);
    return error.code === 1 && !result.saved && result.report.results[0].diagnostics.some(finding =>
      finding.code === "regression" && finding.id === "email" && finding.requirement === "BOOK-STYLE-1" &&
      finding.message.includes("Previously rendered properties changed: value"));
  });
  await assert.rejects(readFile(output), { code: "ENOENT" });
  await writeFile(spec, JSON.stringify({ changes, verify: guarded }));
  const { stdout } = await exec(...command);
  assert.equal(JSON.parse(stdout).report.results[0].preserved, 1);
  assert.equal(await readFile(output, "utf8"), seed.replace("clip=true", "clip=false"));
  assert.equal(await readFile(input, "utf8"), seed);
});

test("live preview applies text, CSS, and action edits while preserving browser state", async t => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "live-"));
  const input = join(work, "appointment.solui");
  const output = join(work, "build");
  const fixture = original.replace("form bookingForm", 'text guidance "Appointment details" role=status; form bookingForm');
  await writeFile(input, fixture);
  const preview = await watchApp(input, output, 0);
  t.after(() => preview.server.close());
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(preview.url);
    const date = page.getByLabel("Appointment date", { exact: true });
    await date.fill("2027-01-15");
    const dateGroup = page.getByRole("group", { name: "Appointment date" });
    assert.equal(await dateGroup.locator("input").inputValue(), "2027-01-15");
    const field = page.getByRole("textbox", { name: "Email address" });
    await field.fill("keep@example.test");
    await field.evaluate(element => {
      window.testNode = element;
    });
    const statusText = page.locator('[data-solui="guidance"] [aria-live="polite"]');
    await statusText.evaluate(node => { window.testStatusText = node; });
    const edited = fixture.replace("Choose a date and enter your email to confirm your appointment.", "Select a date to book.")
      .replace("Appointment details", "Booking details")
      .replace("text intro label=", "text intro maxWidth=300 label=");
    await writeFile(input, edited);
    const intro = page.locator('[data-solui="intro"]');
    await page.waitForFunction(() => document.querySelector('[data-solui="intro"]').textContent === "Select a date to book.");
    assert.equal(await statusText.evaluate(node => window.testStatusText === node && node.textContent === "Booking details"), true);
    assert.equal(await intro.evaluate(node => getComputedStyle(node).maxInlineSize), "300px");
    assert.equal(await field.evaluate(element => window.testNode === element && document.activeElement === element), true);
    assert.equal(await field.inputValue(), "keep@example.test");
    await writeFile(input, "invalid source");
    await page.getByText("Build failed. The preview still shows the last successful build.").waitFor();
    assert.equal(await intro.textContent(), "Select a date to book.");
    const changed = edited.replace("set confirmation from=email", "set confirmation from=date")
      .replace('button confirm label="Confirm appointment" submit=true;', 'input notes "Notes"; button confirm "Confirm appointment" submit=true;')
      .replace('text helpBody label="Your email is displayed on the confirmation page. This demo does not send email.";',
        'text helpBody label="Your email appears on the confirmation page."; text added "Bring your booking details.";');
    await page.evaluate(() => {
      document.addEventListener("solui:dev-update", () => { window.actionUpdated = true; }, { once: true });
    });
    await writeFile(input, changed);
    await page.waitForFunction(() => window.actionUpdated);
    await page.getByText("Bring your booking details.").waitFor();
    await page.getByRole("textbox", { name: "Notes" }).waitFor();
    assert.equal(await field.evaluate(element => window.testNode === element && document.activeElement === element), true);
    assert.equal(await field.inputValue(), "keep@example.test");
    assert.equal(await date.inputValue(), "2027-01-15");
    await page.getByRole("button", { name: "Confirm appointment" }).click();
    await page.getByText("2027-01-15", { exact: true }).waitFor();
    const withState = changed.replace("state confirmation value=", "state additional value=0; state confirmation value=");
    await writeFile(input, withState);
    await page.waitForFunction(() => window.solui.get("additional") === 0);
    await page.getByText("2027-01-15", { exact: true }).waitFor();
    const withRoute = withState.replace(/\}\s*$/, 'page details "Details" { heading detailsTitle "Details"; } }');
    await writeFile(input, withRoute);
    await page.getByText("The app structure changed. Reload the preview to apply this build.").waitFor();
    await page.getByText("2027-01-15", { exact: true }).waitFor();
  } finally {
    await browser.close();
  }
});

test("a packaged app works with external traffic disabled and enlarged text", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "standalone-"));
  await exec(process.execPath, ["dist/cli.js", "build", "examples/appointment.solui", output]);
  const result = await verify(output, [
    { width: 360, height: 840, engine: "firefox", textScale: 2 },
    { width: 390, height: 844, engine: "webkit", scheme: "dark", textScale: 2 },
  ], scenarios);
  assert.equal(result.passed, true, JSON.stringify(result));
  const exported = join(output, "public");
  await assert.rejects(exportSite(output, exported, { ...result, build: "invalid" }), /exact build/);
  await exportSite(output, exported, result);
  const preview = await serve(exported);
  t.after(() => preview.server.close());
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const requests = new Set();
    page.on("request", request => requests.add(request.url()));
    await page.goto(preview.url);
    await page.getByLabel("Appointment date").fill("2027-01-15");
    await page.getByLabel("Email address").fill("local@example.test");
    await page.getByRole("button", { name: "Confirm appointment" }).click();
    await page.getByText("local@example.test").waitFor();
    assert.ok([...requests].every(url => url.startsWith(preview.url)), JSON.stringify([...requests]));
    assert.equal(await page.locator('script[src="/__solui/live.js"]').count(), 0);
  } finally {
    await browser.close();
  }
});

test("a 1000-row catalogue updates an existing item, sorts a directory, and retains element identity", async t => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "catalogue-"));
  const input = join(work, "catalogue.solui");
  const output = join(work, "build");
  const rows = Array.from({ length: 1000 }, (_, n) => 'item row' + n + ' name="Record ' + n + '";').join("\n");
  await writeFile(input, 'app catalogue "Catalogue" version=1 { collection entries { ' + rows +
    ' } page home "Catalogue" { heading title "Catalogue"; table records "Records" collection=entries sort=name { column name "Name"; } } }');
  const started = performance.now();
  await exec(process.execPath, ["dist/cli.js", "build", input, output]);
  const buildMs = performance.now() - started;
  const preview = await serve(output);
  t.after(() => preview.server.close());
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(preview.url);
    await page.getByRole("cell", { name: "Record 999", exact: true }).waitFor();
    const result = await page.evaluate(() => {
      const before = document.querySelector('[data-key="row999"]');
      const rows = window.solui.rows("entries");
      rows[999].fields.name = "Record 1001";
      const start = performance.now();
      window.solui.replace("entries", rows);
      return {
        updateMs: performance.now() - start,
        count: document.querySelectorAll("tbody [data-key]").length,
        same: document.querySelector('[data-key="row999"]') === before,
        last: document.querySelector("tbody tr:last-child").textContent,
      };
    });
    assert.equal(result.count, 1000);
    assert.equal(result.same, true);
    assert.equal(result.last, "Record 1001");
    t.diagnostic(JSON.stringify({ buildMs, updateMs: result.updateMs }));
  } finally {
    await browser.close();
  }
});

test("mixed German and Arabic regions translate, inherit direction and reflow across browsers", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "translations-"));
  const input = join(work, "language.solui");
  const cases = [
    { locale: "de-AT", direction: "ltr", title: "Benachrichtigungseinstellungen für das gesamte Benutzerkonto verwalten" },
    { locale: "ar-EG", direction: "rtl", title: "إعدادات الإشعارات وتفضيلات الحساب" },
  ];
  for (const [index, { locale, direction, title }] of cases.entries()) {
    const translated = cases[1 - index];
    const output = join(work, locale);
    await writeFile(input, 'app language "Preferences" version=1 lang=' + locale + " dir=" + direction + ' {' +
      ' message settings de="' + cases[0].title + '" ar="' + cases[1].title + '";' +
      ' component notice { text caption message=settings role=status; }' +
      ' page home "Preferences" { heading title message=settings;' +
      ' use localized component=notice lang=' + translated.locale + " dir=" + translated.direction + '; } }');
    await exec(process.execPath, ["dist/cli.js", "build", input, output]);
    const html = await readFile(join(output, "index.html"), "utf8");
    assert.ok(html.includes('data-solui="localized" lang="' + translated.locale + '" dir="' + translated.direction + '"'));
    const report = await verify(output, ["chromium", "firefox", "webkit"].map(engine => ({ width: 320, height: 800, textScale: 2, engine })), parseScenarios([
      { name: locale, steps: [
        { op: "text", id: "title", value: title },
        { op: "css", id: "title", property: "direction", value: direction },
        { op: "text", id: "localized--caption", value: translated.title },
        { op: "accessible", id: "localized--caption", role: "status", lang: translated.locale },
        { op: "css", id: "localized--caption", property: "direction", value: translated.direction },
      ] },
    ]));
    assert.equal(report.passed, true, JSON.stringify(report));
    if (index === 0) {
      const wrongLanguage = await verify(output, [{ width: 320, height: 800 }], parseScenarios([
        { name: "incorrect language", steps: [{ op: "accessible", id: "localized--caption", role: "status", lang: "fr" }] },
      ]));
      assert.equal(wrongLanguage.passed, false);
      assert.ok(wrongLanguage.results[0].diagnostics.some(entry => entry.message.includes('Expected language "fr", got "ar-EG"')));
    }
    const inspected = await verify(output, [{ width: 320, height: 800, textScale: 2 }], [], { id: "localized--caption" });
    assert.equal(inspected.results[0].elements[0].label, translated.title);
    assert.equal(inspected.results[0].elements[0].style.lang, translated.locale);
    assert.equal(inspected.results[0].elements[0].style.direction, translated.direction);
  }
});

test("localized controls preserve script-specific translations during locale fallback", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "script-fallback-"));
  const source = join(work, "language.solui");
  const output = join(work, "site");
  await writeFile(source, 'app language "Applications" version=1 lang=en {' +
    ' message submission zh="提交资料" zh-Hant="送出資料" zh-Hant-HK="遞交資料";' +
    ' nav menu "Applications" {' +
    ' link taiwan message=submission lang=zh-Hant-TW-u-nu-hanidec to=application;' +
    ' link hongKong message=submission lang=zh-Hant-HK-u-nu-hanidec to=application;' +
    ' link mainland message=submission lang=zh-CN to=application; }' +
    ' page home "Applications" { heading title "Applications"; }' +
    ' page application "申請資料" lang=zh-Hant-TW { heading formTitle message=submission; } }');
  await exec(process.execPath, ["dist/cli.js", "build", source, output]);
  const report = await verify(output, ["chromium", "firefox", "webkit"].map(engine => ({
    width: 320, height: 800, textScale: 2, engine,
  })), parseScenarios([{ name: "Read and activate the localized submission controls", steps: [
    { op: "accessible", id: "taiwan", role: "link", name: "送出資料", lang: "zh-Hant-TW-u-nu-hanidec" },
    { op: "accessible", id: "hongKong", role: "link", name: "遞交資料", lang: "zh-Hant-HK-u-nu-hanidec" },
    { op: "accessible", id: "mainland", role: "link", name: "提交资料", lang: "zh-CN" },
    { op: "tab", id: "taiwan" },
    { op: "press", id: "taiwan", value: "Enter" },
    { op: "focused", id: "application", value: true },
    { op: "accessible", id: "formTitle", role: "heading", name: "送出資料", lang: "zh-Hant-TW" },
  ] }]));
  assert.equal(report.passed, true, JSON.stringify(report));
});

test("browser titles follow the active route and its language", async t => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "route-title-"));
  const source = join(work, "language.solui");
  const output = join(work, "site");
  await writeFile(source, 'app service "Service desk" version=1 lang=en {' +
    ' nav routes "Pages" { link homeLink "Home" to=home; link bookingLink "Booking" to=booking; }' +
    ' page home "Customer support" { heading homeTitle "Customer support"; }' +
    ' page booking "حجز الموعد" lang=ar-EG dir=rtl { heading bookingTitle "حجز الموعد"; }' +
    ' page untitled "" lang=ar-EG { heading untitledTitle "الدعم"; } }');
  await exec(process.execPath, ["dist/cli.js", "build", source, output]);
  const { server, url } = await serve(output);
  try {
    for (const engine of [chromium, firefox, webkit]) {
      await t.test(engine.name(), async () => {
        const browser = await engine.launch();
        try {
          const page = await browser.newPage();
          const title = page.locator("head title");
          const assertTitle = async (text, language) => {
            await page.waitForFunction(expected => document.title === expected, text, { timeout: 3000 });
            assert.equal(await title.evaluate(node => node.closest("[lang]").lang), language);
          };
          await page.goto(url);
          await assertTitle("Customer support", "en");
          await page.getByRole("link", { name: "Booking" }).press("Enter");
          await assertTitle("حجز الموعد", "ar-EG");
          assert.equal(await page.getByRole("main").evaluate(node => node === document.activeElement), true);
          await page.goBack();
          await assertTitle("Customer support", "en");
          await page.goto(url + "#booking");
          await assertTitle("حجز الموعد", "ar-EG");
          await page.goto(url + "#missing");
          await assertTitle("Customer support", "en");
          await page.goto(url + "#untitled");
          await assertTitle("Service desk", "en");
          assert.equal(await page.locator(".brand").textContent(), "Service desk");
        } finally {
          await browser.close();
        }
      });
    }
  } finally {
    server.close();
  }
});

test("localized select options display and submit the same choice in three browser engines", async t => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "localized-select-"));
  const source = join(work, "language.solui");
  const output = join(work, "site");
  await writeFile(source, 'app language "Documents" version=1 lang=en {' +
    ' message category de="Dokumente" zh-Hant="文件" zh-Hant-HK="證明文件";' +
    ' state choice value=""; action submit { set choice from=document; }' +
    ' page home "Customer documents" lang=zh-Hant-TW { heading title "文件"; form choices action=submit {' +
    ' select document "文件類型" value=local {' +
    ' option local value=local message=category;' +
    ' option regional value=regional message=category lang=zh-Hant-HK;' +
    ' option german value=german message=category lang=de-AT;' +
    ' option other "其他" value=other; }' +
    ' button save "儲存" submit=true; } text saved bind=choice; } }');
  await exec(process.execPath, ["dist/cli.js", "build", source, output]);
  const { server, url } = await serve(output);
  try {
    for (const engine of [chromium, firefox, webkit]) {
      await t.test(engine.name(), async () => {
        const browser = await engine.launch();
        try {
          const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
          await page.goto(url);
          assert.equal(await page.title(), "Documents");
          const select = page.getByRole("combobox", { name: "文件類型" });
          const labels = await select.getByRole("option").evaluateAll(options => options.map(option =>
            [option.textContent, option.closest("[lang]").lang]));
          assert.deepEqual(labels, [["文件", "zh-Hant-TW"], ["證明文件", "zh-Hant-HK"],
            ["Dokumente", "de-AT"], ["其他", "zh-Hant-TW"]]);
          assert.equal(await select.inputValue(), "local");
          await select.selectOption({ label: "證明文件" });
          await page.getByRole("button", { name: "儲存" }).press("Enter");
          assert.equal(await page.locator('[data-solui="saved"]').textContent(), "regional");
        } finally {
          await browser.close();
        }
      });
    }
  } finally {
    server.close();
  }
});

test("long localized navigation labels retain keyboard order and reflow at 200% text size", async t => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "localized-navigation-"));
  for (const { locale, direction, labels } of [
    { locale: "de-AT", direction: "ltr", labels: [
      "Informationen und Unterlagen zum Antrag",
      "Kraftfahrzeughaftpflichtversicherungsbescheinigung",
      "Bearbeitungsstand nach der Einreichung",
    ] },
    { locale: "ar-EG", direction: "rtl", labels: [
      "معلومات عن طلب تصريح البناء والمستندات المطلوبة",
      "متابعة طلبات المراجعة الإلكترونية للملفات المطلوبة",
      "الاستعلام عن حالة الطلب بعد التقديم",
    ] },
  ]) {
    const source = join(work, locale + ".solui");
    const output = join(work, locale);
    const links = labels.map((label, index) => 'link entry' + index + ' ' + JSON.stringify(label) +
      ' to=screen' + index + ' icon=assignment;').join(" ");
    const pages = labels.map((label, index) => 'page screen' + index + ' ' + JSON.stringify(label) +
      ' { heading title' + index + ' ' + JSON.stringify(label) + '; }').join(" ");
    await writeFile(source, 'app permits ' + JSON.stringify(labels[0]) + ' version=1 lang=' + locale +
      ' dir=' + direction + ' { nav menu "Permit pages" { ' + links + ' } ' + pages + ' }');
    await exec(process.execPath, ["dist/cli.js", "build", source, output]);
    const cases = parseScenarios([{ name: "Read and activate localized links", steps: [
      ...labels.map((name, index) => ({ op: "accessible", id: "entry" + index, role: "link", name, lang: locale })),
      { op: "css", id: "entry0", property: "direction", value: direction },
      { op: "tab", id: "entry0" },
      { op: "tab", id: "entry1" },
      { op: "tab", id: "entry2" },
      { op: "tab", id: "entry1", value: "previous" },
      { op: "press", id: "entry1", value: "Enter" },
      { op: "focused", id: "screen1", value: true },
      { op: "accessible", id: "screen1", role: "main", name: labels[1], lang: locale },
      { op: "text", id: "title1", value: labels[1] },
    ] }]);
    const viewports = [{ width: 320, height: 800 }, { width: 844, height: 390 }];
    const report = await verify(output, ["chromium", "firefox", "webkit"].flatMap(engine =>
      viewports.map(view => ({ ...view, locale, textScale: 2, engine }))), cases);
    assert.equal(report.passed, true, JSON.stringify(report));
    const passed = report.results.flatMap(result => result.scenarios).filter(scenario => scenario.passed);
    assert.equal(passed.length, 6);
    t.diagnostic(JSON.stringify({ locale, direction, textScale: 2, cases: passed.length }));
  }
});

test("checks and saves cross-module repairs without editing the original project", async t => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "project-repair-"));
  const entry = join(work, "app.solui");
  const one = join(work, "intro.solui");
  const two = join(work, "status.solui");
  const target = join(work, "fixed");
  const recipe = join(work, "repair.json");
  await writeFile(entry, 'app sample "Modules" version=1 { include intro file="intro.solui"; include status file="status.solui"; }');
  const intro = 'module intro version=1 { page entry "Home" { heading title "Title"; text description "A sentence too wide to fit" maxWidth=20 clip=true; } }';
  const status = 'module status version=1 { page receipt "Receipt" { heading heading "Old label"; } }';
  await writeFile(one, intro);
  await writeFile(two, status);
  await writeFile(recipe, JSON.stringify({
    changes: [
      { id: "description", property: "clip", expected: true, value: false },
      { id: "heading", op: "declaration", expected: 'heading heading "Old label";', value: 'heading heading "Saved";' },
    ],
    verify: { views: ["chromium", "firefox", "webkit"].map(engine => ({ ...views[0], engine })), scenarios: [
      { name: "Home still loads", steps: [
        { op: "visible", id: "title", value: true },
        { op: "preserve", id: "title", properties: ["text", "style:font-size"] },
      ] },
    ] },
  }));
  const preview = JSON.parse((await exec(process.execPath, ["dist/cli.js", "plan", entry, "--changes", recipe])).stdout);
  assert.deepEqual(preview.editedFiles, ["intro.solui", "status.solui"]);
  for (const view of preview.comparison) {
    const clips = ([code, id]) => code === "text-clipping" && id === "description";
    assert(view.beforeFindings.some(clips));
    assert(!view.afterFindings.some(clips));
  }
  const result = await exec(process.execPath, ["dist/cli.js", "repair-project", entry, recipe, target]);
  const repaired = JSON.parse(result.stdout);
  assert.deepEqual(repaired.files, ["intro.solui", "status.solui"]);
  assert.deepEqual(repaired.report.results.map(view => view.preserved), [1, 1, 1]);
  for (const view of repaired.report.results) {
    assert(!view.diagnostics.some(entry => entry.id === "description" && /clipping/.test(entry.code)));
  }
  assert.equal(await readFile(join(target, "intro.solui"), "utf8"), intro.replace("clip=true", "clip=false"));
  assert.equal(await readFile(join(target, "status.solui"), "utf8"), status.replace("Old label", "Saved"));
  assert.equal(await readFile(one, "utf8"), intro);
  assert.equal(await readFile(two, "utf8"), status);
  const detail = await exec(process.execPath, ["dist/cli.js", "source", join(target, "app.solui"), "heading"]);
  const entryDetail = JSON.parse(detail.stdout);
  assert.equal(entryDetail.file, "status.solui");
  assert.equal(entryDetail.source, 'heading heading "Saved";');
  t.diagnostic(JSON.stringify({ files: repaired.files, projectedViews: preview.comparison.length,
    renderedViews: repaired.report.results.map(({ view, preserved }) => ({ engine: view.engine, preserved })) }));
});

test("reports measured sibling intersections and confirms unintended overlap with an authored check", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "overlap-"));
  const source = join(work, "app.solui");
  const stylesheet = join(work, "custom.css");
  const built = join(work, "site");
  await writeFile(source, 'app sample "Overlap" version=1 { page home "Home" { heading title "Home"; ' +
    'stack group { card first { text a "First card"; } card second { text b "Second card"; } } } }');
  await writeFile(stylesheet, '[data-solui="second"]{position:relative;top:-40px}');
  await exec(process.execPath, ["dist/cli.js", "build", source, built, "--css", stylesheet]);
  const viewsToCheck = [views[0]];
  const detection = await verify(built, viewsToCheck);
  const warning = detection.results[0].diagnostics.find(entry => entry.code === "sibling-overlap");
  assert.equal(warning?.id, "second");
  assert.equal(warning?.severity, "warning");
  assert.equal(detection.passed, true);
  const confirmed = await verify(built, viewsToCheck, [
    { name: "Cards must be separate", steps: [{ op: "noOverlap", id: "first", value: "second" }] },
  ]);
  assert.equal(confirmed.passed, false);
  assert.ok(confirmed.results[0].diagnostics.some(entry => entry.code === "scenario" && entry.severity === "error"));
});

test("rendered scenarios distinguish transparent content from a visible layout box", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "rendered-check-"));
  const input = join(work, "app.solui");
  const css = join(work, "visibility.css");
  await writeFile(input, 'app demo "Rendered example" version=1 { page home "Home" {' +
    'heading title "Rendered example"; card panel { text summary "This is the summary."; } } }');
  await writeFile(css, '[data-solui="panel"]{opacity:0}');
  const output = join(work, "site");
  await exec(process.execPath, ["dist/cli.js", "build", input, output, "--css", css]);
  const expectations = {
    scenarios: [{ name: "Visible summary", requirement: "DES-03", steps: [
      { op: "rendered", id: "title", value: true },
      { op: "visible", id: "summary", value: true },
      { op: "rendered", id: "summary", value: false },
    ] }],
    views: ["chromium", "firefox", "webkit"].map(engine => ({ engine, width: 390, height: 844 })),
  };
  const suite = join(work, "scenarios.json");
  const report = join(work, "report.json");
  await writeFile(suite, JSON.stringify(expectations));
  await exec(process.execPath, ["dist/cli.js", "verify", output, suite, "--report", report]);
  expectations.scenarios[0].steps[2].value = true;
  await writeFile(suite, JSON.stringify(expectations));
  const rejected = join(work, "rejected.json");
  await assert.rejects(exec(process.execPath, ["dist/cli.js", "verify", output, suite, "--report", rejected]), { code: 1 });
  const result = JSON.parse(await readFile(rejected, "utf8"));
  assert.equal(result.results.length, 3);
  for (const view of result.results) {
    assert.ok(view.diagnostics.some(finding => finding.id === "summary" &&
      finding.requirement === "DES-03" && finding.message === "Visible summary / rendered: Expected rendered=true"), JSON.stringify(view));
  }
});

test("detects a field label painted over a native date editor", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "overlapping-date-label-"));
  const css = join(work, "overlap.css");
  await writeFile(css, [
    ".date-field{position:relative}",
    ".date-field legend{position:absolute;inset-block-start:16px;inset-inline-start:16px;z-index:1}",
  ].join("\n"));
  const input = "examples/appointment.solui";
  const broken = join(work, "broken");
  const fixed = join(work, "fixed");
  await exec(process.execPath, ["dist/cli.js", "build", input, broken, "--css", css]);
  await exec(process.execPath, ["dist/cli.js", "build", input, fixed]);
  const overlap = await verify(broken, [views[0]]);
  assert.equal(overlap.passed, false, JSON.stringify(overlap));
  assert.ok(overlap.results[0].diagnostics.some(finding =>
    finding.id === "date" && finding.code === "control-label-overlap"), JSON.stringify(overlap));
  const corrected = await verify(fixed, [views[0]]);
  assert.equal(corrected.passed, true, JSON.stringify(corrected));
});

test("detects seeded vertical clipping, off-screen content and low contrast", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "defect-suite-"));
  const source = join(work, "app.solui");
  const css = join(work, "defects.css");
  const output = join(work, "site");
  await writeFile(source, 'app defects "Layout checks" version=1 { page home "Layout checks" { heading title "Layout checks"; ' +
    'text clipped "This paragraph should remain visible after a resize."; text offscreen "Expected on the slide."; ' +
    'text faded "This text is too pale to read."; } }');
  await writeFile(css, '[data-solui="clipped"]{block-size:6px;overflow:hidden}' +
    '[data-solui="offscreen"]{position:relative;left:120vw}' +
    '[data-solui="faded"]{color:#eee;background:#fff}');
  await exec(process.execPath, ["dist/cli.js", "build", source, output, "--css", css]);
  const report = await verify(output, [views[0]]);
  assert.equal(report.passed, false);
  for (const [id, code] of [["clipped", "vertical-clipping"], ["offscreen", "viewport-overflow"], ["faded", "axe:color-contrast"]]) {
    assert.ok(report.results[0].diagnostics.some(finding => finding.id === id && finding.code === code && finding.source), JSON.stringify(report));
  }
});

test("reports document overflow from content without a SOLUI ID", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "document-overflow-"));
  const source = join(work, "app.solui");
  const css = join(work, "decoration.css");
  const output = join(work, "site");
  await writeFile(source, 'app layout version=1 { page home "Home" { heading title "Home"; } ' +
    'page details "Details" { heading heading "Details"; } }');
  await writeFile(css, '@media (max-width:400px){main[data-page="details"]::after{' +
    'content:"";display:block;inline-size:120vw;block-size:2px}}');
  await exec(process.execPath, ["dist/cli.js", "build", source, output, "--css", css]);
  const report = await verify(output, ["chromium", "firefox", "webkit"].flatMap(engine => [
    { width: 390, height: 844, engine }, { width: 1200, height: 800, engine },
  ]));
  assert.equal(report.passed, false);
  for (const { view, diagnostics } of report.results) {
    const overflow = diagnostics.filter(finding => finding.code === "document-overflow");
    assert.deepEqual(overflow.map(finding => finding.page), view.width === 390 ? ["details"] : [], JSON.stringify(diagnostics));
    assert.ok(overflow.every(finding => finding.severity === "error" && /390px viewport/.test(finding.message)));
  }
});

test("branded CSS preserves the complete Workboard interaction under desktop and mobile layouts", async () => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "branded-"));
  await exec(process.execPath, ["dist/cli.js", "build", "examples/workboard.solui", output,
    "--css", "examples/workboard.brand.css"]);
  const cases = parseScenarios(JSON.parse(await readFile("examples/workboard.scenarios.json", "utf8")));
  const report = await verify(output, [views[0], views[1]], [...cases, {
    name: "Brand uses a serif heading and customized card corners",
    requirement: "BRAND-01",
    steps: [
      { op: "css", id: "boardTitle", property: "font-family", value: 'Georgia, "Times New Roman", serif' },
      { op: "css", id: "cards--project--item--atlas", property: "border-radius", value: "12px" },
    ],
  }]);
  assert.equal(report.passed, true, JSON.stringify(report));
});
