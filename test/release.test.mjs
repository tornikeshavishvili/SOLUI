import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { buildFile, parseScenarios, verify } from "../dist/index.js";
import { parseSuite } from "../dist/verify.js";
import availability from "../examples/availability.api.mjs";
import { openDirectory } from "../examples/directory-store.mjs";

const layouts = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
  { width: 844, height: 390, scheme: "dark" },
];
const views = ["chromium", "firefox", "webkit"].flatMap(engine => layouts.map(view => ({ ...view, engine })));

test("release examples pass their supplied scenarios on three browser engines", async t => {
  await mkdir(".solui", { recursive: true });
  const root = await mkdtemp(join(".solui", "release-"));
  const directory = openDirectory(join(root, "contacts.sqlite"));
  t.after(() => directory.close());
  const searches = [];
  const directoryApi = async (request, response) => {
    const query = new URL(request.url, "http://localhost").searchParams.get("q");
    await directory.handler(request, response);
    if (query !== null) searches.push({ query, status: response.statusCode });
  };
  const examples = [
    { app: "appointment" },
    { app: "workboard", variant: "workboard-branded", build: { css: "examples/workboard.brand.css" } },
    { app: "availability", build: { host: "examples/availability.host.js" }, api: availability, locale: "ar-EG" },
    { app: "directory", build: { host: "examples/directory.host.js" }, api: directoryApi },
  ];
  for (const example of examples) {
    await t.test(example.variant ?? example.app, async selected => {
      const output = join(root, example.variant ?? example.app);
      await buildFile("examples/" + example.app + ".solui", output, example.build);
      const cases = parseScenarios(JSON.parse(await readFile("examples/" + example.app + ".scenarios.json", "utf8")));
      const result = await verify(output, views.map(view => ({ ...view, locale: example.locale })), cases, undefined, example.api);
      const report = join(root, (example.variant ?? example.app) + ".report.json");
      await writeFile(report, JSON.stringify(result, null, 2) + "\n");
      const failure = example.app === "directory" ? { ...result, searches } : result;
      assert.equal(result.passed, true, JSON.stringify(failure, null, 2));
      assert.ok(result.results.every(view => !view.manualAccessibility?.includes("color-contrast")), JSON.stringify(result, null, 2));
      const passedScenarios = result.results.reduce((count, view) => count + view.scenarios.filter(scenario => scenario.passed).length, 0);
      assert.equal(passedScenarios, views.length * cases.length);
      if (example.app === "directory") {
        const expected = [{ query: "m", status: 422 }, { query: "design", status: 200 }, { query: "community", status: 200 }];
        assert.deepEqual(searches, views.flatMap(() => expected), "Every directory view must receive the three expected HTTP responses.");
      }
      selected.diagnostic(JSON.stringify({
        report,
        passedScenarios,
        manualAccessibility: [...new Set(result.results.flatMap(view => view.manualAccessibility ?? []))],
      }));
    });
  }
});

test("Material navigation and surfaces retain visible cues in forced colors", async t => {
  await mkdir(".solui", { recursive: true });
  const root = await mkdtemp(join(".solui", "forced-colors-"));
  const cases = {
    appointment: [
      { op: "css", id: "bookingLink", property: "text-decoration-line", value: "underline" },
      { op: "css", id: "receiptLink", property: "text-decoration-line", value: "none" },
      { op: "press", id: "bookingLink", value: "Tab" },
      { op: "focused", id: "receiptLink", value: true },
      { op: "css", id: "receiptLink", property: "outline-style", value: "solid" },
      { op: "press", id: "receiptLink", value: "Enter" },
      { op: "focused", id: "receipt", value: true },
      { op: "css", id: "receiptLink", property: "text-decoration-line", value: "underline" },
      { op: "css", id: "bookingLink", property: "text-decoration-line", value: "none" },
    ],
    workboard: [
      { op: "css", id: "cards--project--item--atlas", property: "border-top-width", value: "1px" },
      { op: "press", id: "create", value: "Enter" },
      { op: "visible", id: "composer", value: true },
      { op: "css", id: "composer", property: "border-top-style", value: "solid" },
      { op: "press", id: "name", value: "Escape" },
      { op: "visible", id: "composer", value: false },
      { op: "focused", id: "create", value: true },
    ],
  };
  const forcedViews = ["chromium", "firefox", "webkit"].flatMap(engine => [
    { width: 390, height: 844, engine, forcedColors: "active" },
    { width: 1280, height: 800, engine, scheme: "dark", forcedColors: "active" },
  ]);
  for (const [app, steps] of Object.entries(cases)) await t.test(app, async selected => {
    const output = join(root, app);
    await buildFile("examples/" + app + ".solui", output);
    const suite = parseSuite({ views: forcedViews, scenarios: [{ name: app + " in forced colors", steps }] });
    const result = await verify(output, suite.views, suite.scenarios);
    const report = join(root, app + ".report.json");
    await writeFile(report, JSON.stringify(result, null, 2) + "\n");
    selected.diagnostic(JSON.stringify({ report, manualAccessibility: result.results.map(view => view.manualAccessibility) }));
    assert.equal(result.passed, true, JSON.stringify(result, null, 2));
    assert.ok(result.results.every(view => view.scenarios.length === 1 && view.scenarios[0].passed));
    assert.ok(result.results.every(view => !view.manualAccessibility?.includes("color-contrast")), JSON.stringify(result, null, 2));
  });
});
