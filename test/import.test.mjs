import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { buildFile, compile, readConfig, verify, writeConfig } from "../dist/index.js";
import { chromium, firefox, webkit } from "playwright";
import { serve } from "../dist/serve.js";

const run = promisify(execFile);
const cli = (...args) => run(process.execPath, ["dist/cli.js", ...args], { maxBuffer: 8 * 1024 * 1024 });

test("imports a full local HTML page and verifies its layout and interactions", async t => {
  await mkdir(".solui", { recursive: true });
  const root = await mkdtemp(join(".solui", "import-html-"));
  const input = join(root, "index.html");
  await mkdir(join(root, "css"));
  await writeFile(input, '<!doctype html><html lang="en"><head><title>Imported shop</title>' +
    '<link rel="stylesheet" href="css/shop.css"><script src="events.js" type="module"></script></head>' +
    '<body class="shop"><main id="content"><h1 id="title">A <em>local</em> shop</h1>' +
    '<img id="logo" src="logo.svg" alt="Store logo"><button id="change" onclick="this.disabled = true">' +
    'Update stock</button><output id="stock">3</output><details id="details"><summary id="toggle">Store hours</summary>' +
    '<p id="hours" style="color:rgb(15, 45, 60)">Open all day</p></details></main></body></html>');
  await writeFile(join(root, "css", "shop.css"),
    '@import "colors.css"; body.shop>main { display:grid; gap:12px; padding:2rem; background-image:url(../logo.svg); }' +
    '@media(max-width:500px){ body.shop>main { padding:1rem; } }');
  await writeFile(join(root, "css", "colors.css"), "body.shop { background: #eee; }");
  await writeFile(join(root, "logo.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>');
  await writeFile(join(root, "events.js"), 'import { next } from "/logic.js";' +
    'document.querySelector("#change").addEventListener("click", () => { document.querySelector("#stock").value = next(); });');
  await writeFile(join(root, "logic.js"), "export const next = () => 4;");
  await writeFile(join(root, "private.json"), '{"private":true}');
  const safe = join(root, "safe");
  const first = JSON.parse((await cli("import", input, safe)).stdout);
  assert.deepEqual(first.trustedScripts, []);
  assert.ok(first.review.some(item => item.code === "scripts-require-trust"));
  assert.ok(first.review.some(item => item.detail === "button.onclick"));
  assert.ok(!(await readdir(safe)).includes("host.js"));
  const output = join(root, "project");
  const imported = JSON.parse((await cli("import", input, output, "--trust-scripts")).stdout);
  assert.deepEqual(imported.trustedScripts, ["events.js"]);
  assert.deepEqual(imported.assets.sort(), ["css/colors.css", "css/shop.css", "events.js", "logic.js", "logo.svg"]);
  assert.equal(imported.review.some(item => item.code === "unsupported-element"), false);
  assert.doesNotMatch(await readFile(join(output, "app.solui"), "utf8"), /onclick/);
  await assert.rejects(cli("import", input, output), /EEXIST/);
  const scenarios = join(output, "interaction.toon");
  await writeConfig(scenarios, {
    views: ["chromium", "firefox", "webkit"].flatMap(engine => [360, 1000].map(width => ({ engine, width, height: 680 }))),
    scenarios: [{ name: "Show the opening hours and update the inventory", steps: [
      { op: "text", id: "title", value: "A local shop" },
      { op: "click", id: "toggle" },
      { op: "visible", id: "hours", value: true },
      { op: "css", id: "hours", property: "color", value: "rgb(15, 45, 60)" },
      { op: "click", id: "change" },
      { op: "text", id: "stock", value: "4" },
      { op: "disabled", id: "change", value: false },
    ] }],
  });
  const comparison = JSON.parse((await cli("compare-import", output, scenarios)).stdout);
  assert.equal(comparison.passed, true);
  assert.equal(comparison.results.length, 12);
  const baseCheck = join(output, "baseline.toon");
  await writeConfig(baseCheck, { views: [{ width: 360, height: 680 }], scenarios: [] });
  const importedStyles = join(output, "imported.css");
  const css = await readFile(importedStyles, "utf8");
  await writeFile(importedStyles, css + '#title { color: rgb(255, 0, 0); }\n');
  await assert.rejects(cli("compare-import", output, baseCheck), error => {
    const difference = JSON.parse(error.stdout).results[0].differences.find(item => item.id === "title");
    return error.code === 1 && difference?.solui.colors[0] === "rgb(255, 0, 0)" &&
      difference.reference.colors[0] !== difference.solui.colors[0];
  });
  await writeFile(importedStyles, css);
  const built = join(root, "published");
  await buildFile(join(output, "app.solui"), built, {
    css: join(output, "imported.css"), host: join(output, "host.js"), assets: join(output, "assets"),
  });
  assert.doesNotMatch(await readFile(join(built, "app.css"), "utf8"), /solui-defaults/);
  const { server, url } = await serve(built, 0);
  t.after(() => new Promise(done => server.close(done)));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 680 } });
    await page.goto(url);
    const view = await page.locator("body.shop > main").evaluate(main => ({
      padding: getComputedStyle(main).paddingTop,
      body: getComputedStyle(document.body).backgroundColor,
      logoWidth: main.querySelector("img").naturalWidth,
    }));
    assert.deepEqual(view, { padding: "16px", body: "rgb(238, 238, 238)", logoWidth: 20 });
    await page.setViewportSize({ width: 1000, height: 680 });
    assert.equal(await page.locator("main").evaluate(main => getComputedStyle(main).paddingTop), "32px");
  } finally { await browser.close(); }
  t.diagnostic("Compared six initial views and six interaction replays against the imported reference.");
});

test("imports design data and SVG with editable source and rejects unsafe native markup", async () => {
  await mkdir(".solui", { recursive: true });
  const root = await mkdtemp(join(".solui", "import-design-"));
  const design = join(root, "design.toon");
  await writeConfig(design, { version: 1, title: "A design", nodes: [{
    tag: "main", attrs: { id: "content" }, children: [{ tag: "h1", children: [{ text: "Editable design" }] }],
  }] });
  const imported = join(root, "design");
  await cli("import", design, imported);
  const source = await readFile(join(imported, "app.solui"), "utf8");
  assert.match(source, /element content tag="main"/);
  assert.match(compile(source.replace("Editable design", "Edited design")).html, /<h1[^>]*>Edited design<\/h1>/);
  assert.equal((await readConfig(join(imported, "import-report.toon"))).format, "toon");
  const svg = join(root, "design.svg");
  await writeFile(svg, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><title>Mark</title>' +
    '<circle id="dot" fill="red" cx="10" cy="10" r="6"/></svg>');
  const vector = join(root, "svg");
  await cli("import", svg, vector);
  const svgSource = await readFile(join(vector, "app.solui"), "utf8");
  assert.match(compile(svgSource).html, /viewBox="0 0 20 20"/);
  assert.match(compile(svgSource).html, /<circle data-solui="dot" id="dot" fill="red"/);
  assert.throws(() => compile(source.replace('tag="main"', 'tag="script"')), /Unsupported document element/);
  const unsafe = 'app a version=1 { page p "Home" { element l tag=a attrs=' +
    JSON.stringify(JSON.stringify({ href: "java\nscript:alert(1)" })) + '; } }';
  assert.throws(() => compile(unsafe), /Unsupported document attribute href/);
});

test("imports declarative modal commands as SOLUI actions", async () => {
  await mkdir(".solui", { recursive: true });
  const root = await mkdtemp(join(".solui", "import-modal-"));
  const input = join(root, "index.html");
  await writeFile(input, '<!doctype html><title>Dialog fixture</title><main><h1>Dialog fixture</h1>' +
    '<button id="show" command="show-modal" commandfor="details">Show details</button>' +
    '<dialog id="details" aria-label="Details"><p>Useful details.</p>' +
    '<button id="closeDetails" command="close" commandfor="details">Done</button></dialog></main>');
  const project = join(root, "project");
  const report = JSON.parse((await cli("import", input, project)).stdout);
  assert.equal(report.convertedActions, 2);
  const entry = join(project, "app.solui");
  const source = await readFile(entry, "utf8");
  assert.match(source, /action command-show \{ open details; \}/);
  assert.match(source, /action command-closeDetails \{ close details; \}/);
  const build = join(project, "built");
  await buildFile(entry, build, { css: join(project, "imported.css"), assets: join(project, "assets") });
  const result = await verify(build, ["chromium", "firefox", "webkit"].map(engine => ({
    engine, width: 390, height: 780,
  })), [{ name: "Open and close the imported dialog", steps: [
    { op: "click", id: "show" },
    { op: "accessible", id: "details", role: "dialog", name: "Details" },
    { op: "click", id: "closeDetails" },
    { op: "visible", id: "details", value: false },
  ] }]);
  assert.equal(result.passed, true, JSON.stringify(result, null, 2));
});

test("preserves responsive picture candidates and the image chosen by each browser", async t => {
  await mkdir(".solui", { recursive: true });
  const root = await mkdtemp(join(".solui", "import-images-"));
  const input = join(root, "source.html");
  await writeFile(input, '<!doctype html><title>Responsive images</title><main><h1>Shop</h1><picture>' +
    '<source media="(max-width: 500px)" srcset="small.svg 1x, https://images.example.test/remote.svg 2x">' +
    '<img id="cover" src="wide.svg" srcset="wide.svg 120w, wide-hd.svg 240w" sizes="120px" alt="Shop cover">' +
    '</picture></main>');
  for (const [name, width] of [["small", 40], ["wide", 120], ["wide-hd", 240]]) {
    await writeFile(join(root, name + ".svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width + '" height="30"><rect width="100%" height="100%" fill="steelblue"/></svg>');
  }
  const project = join(root, "project");
  const report = JSON.parse((await cli("import", input, project)).stdout);
  assert.deepEqual(report.assets.sort(), ["small.svg", "wide-hd.svg", "wide.svg"]);
  assert.ok(report.review.some(item => item.code === "unpackaged-reference"));
  const entry = join(project, "app.solui");
  const published = join(project, "built");
  await buildFile(entry, published, { css: join(project, "imported.css"), assets: join(project, "assets") });
  const app = await serve(published, 0);
  t.after(() => new Promise(done => app.server.close(done)));
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch();
    try {
      for (const [width, density, image] of [[360, 1, "small"], [1000, 1, "wide"], [1000, 2, "wide-hd"]]) {
        const page = await browser.newPage({ viewport: { width, height: 700 }, deviceScaleFactor: density });
        await page.goto(app.url);
        const chosen = await page.getByRole("img", { name: "Shop cover" }).evaluate(async node => {
          await node.decode();
          return new URL(node.currentSrc).pathname;
        });
        assert.equal(chosen, "/assets/" + image + ".svg", engine.name() + " at " + width + " and " + density + "x");
        await page.close();
      }
    } finally { await browser.close(); }
  }
  const source = await readFile(entry, "utf8");
  await writeFile(entry, source.replace("assets/small.svg 1x", "assets/wide.svg 1x"));
  const scenario = join(project, "check.toon");
  await writeConfig(scenario, { views: [{ width: 360, height: 700 }], scenarios: [] });
  await assert.rejects(cli("compare-import", project, scenario), error => {
    const change = JSON.parse(error.stdout).results[0].differences.find(item => item.id === "cover");
    return error.code === 1 && change?.reference.image.resource === "/assets/small.svg" &&
      change?.solui.image.resource === "/assets/wide.svg";
  });
});
