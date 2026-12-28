import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { guardedRepair, parseScenarios } from "../dist/index.js";
import { spatialCase } from "../benchmark/spatial-cases.mjs";
import availability from "../examples/availability.api.mjs";
import { openDirectory } from "../examples/directory-store.mjs";

const views = [
  { width: 390, height: 844, engine: "chromium" },
  { width: 1280, height: 800, engine: "firefox" },
  { width: 844, height: 390, scheme: "dark", engine: "webkit" },
];

const preserve = (id, ...properties) => ({ op: "preserve", id, properties });
const fill = (id, value) => ({ op: "fill", id, value });
const click = id => ({ op: "click", id });
const show = id => ({ op: "visible", id, value: true });

test("a guarded style repair clears the pre-render overlap and preserves the other box in three browsers", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "spatial-repair-"));
  const source = join(work, "overlap.solui");
  const output = join(work, "corrected.solui");
  const fixture = spatialCase(1);
  const withHeading = value => value.replace('page index "Geometry" {', 'page index "Geometry" {\nheading geometryTitle "Geometry"');
  await writeFile(source, withHeading(fixture.revisedSource));
  const repair = await guardedRepair(source, output, {
    changes: [{ id: "style/tealStyle", property: "x", expected: fixture.revised.teal[0], value: fixture.base.teal[0] }],
    verify: { views, scenarios: [{ name: "teal clears amber", steps: [
      preserve("amber", "width", "height", "style:background-color"), { op: "noOverlap", id: "amber", value: "teal" },
    ] }] },
  });
  assert.equal(repair.saved, true, JSON.stringify(repair.report));
  assert.deepEqual(repair.affected, ["teal"]);
  assert.equal(await readFile(output, "utf8"), withHeading(fixture.source));
});

test("localized release repairs preserve four apps' rendered properties and behavior", async t => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "release-repairs-"));
  const directory = openDirectory(join(work, "directory.sqlite"));
  t.after(() => directory.close());
  const applications = [
    {
      app: "appointment",
      edit: { id: "intro", property: "label", expected: "Choose a date and enter your email to confirm your appointment.",
        value: "Choose an appointment date and enter the email to show on the confirmation page." },
      protect: [
        preserve("email", "visible", "width", "value", "style:padding"),
        fill("date", "2027-01-15"), fill("email", "preserved@example.test"), click("confirm"), show("receipt"),
        preserve("confirmationResult", "visible", "text", "style:color"),
        click("back"), show("booking"), preserve("email", "value"),
      ],
    },
    {
      app: "workboard",
      build: { css: "examples/workboard.brand.css" },
      edit: { id: "report", property: "label", expected: "Directory", value: "Team directory" },
      protect: [
        preserve("cards--project--item--atlas", "visible", "width", "style:border-radius", "style:background-color"),
        click("report"), show("roster"),
        preserve("roster--name--item--atlas", "text", "style:color"),
      ],
    },
    {
      app: "availability",
      locale: "ar-EG",
      build: { host: "examples/availability.host.js" },
      api: availability,
      edit: { id: "intro", property: "label", expected: "تحقق من توفر مواعيد الاستشارة.",
        value: "تحقق من المواعيد المتاحة للاستشارة." },
      protect: [
        preserve("requested", "visible", "width", "lang", "style:direction"),
        fill("requested", "2030-01-15"), click("lookupButton"),
        { op: "text", id: "result", value: "يتوفر موعد واحد." },
        preserve("result", "visible", "text", "lang", "style:direction"),
      ],
    },
    {
      app: "directory",
      build: { host: "examples/directory.host.js" },
      api: directory.handler,
      edit: { id: "title", property: "label", expected: "Find a teammate", value: "Find a team member" },
      protect: [
        preserve("query", "visible", "width", "value", "style:padding"),
        fill("query", "design"), click("submit"), show("results--member--name--item--mia-chen"),
        preserve("results--member--name--item--mia-chen", "text", "style:color"),
        preserve("results--member--mark--item--mia-chen", "text"),
      ],
    },
  ];
  for (const entry of applications) {
    await t.test(entry.app, async selected => {
      const input = "examples/" + entry.app + ".solui";
      const before = await readFile(input, "utf8");
      const scenarios = parseScenarios(JSON.parse(await readFile("examples/" + entry.app + ".scenarios.json", "utf8")));
      scenarios.push({ name: "Preserve rendered behavior and show the revised wording", steps: [
        ...entry.protect, { op: "text", id: entry.edit.id, value: entry.edit.value },
      ] });
      const destination = join(work, entry.app + ".solui");
      const result = await guardedRepair(input, destination, {
        changes: [entry.edit],
        verify: { views: views.map(view => ({ ...view, locale: entry.locale })), scenarios },
      }, entry.build, entry.api);
      const report = join(work, entry.app + ".json");
      await writeFile(report, JSON.stringify(result.report, null, 2) + "\n");
      assert.equal(result.saved, true, JSON.stringify(result.report));
      assert.deepEqual(result.affected, [entry.edit.id]);
      assert.equal(await readFile(input, "utf8"), before);
      const preserved = entry.protect.filter(step => step.op === "preserve").length;
      assert.deepEqual(result.report.results.map(view => view.preserved), views.map(() => preserved));
      assert.ok(result.report.results.every(view => view.scenarios.length === scenarios.length && view.scenarios.every(run => run.passed)));
      selected.diagnostic(JSON.stringify({ report, preservedChecks: preserved * views.length, passedScenarios: scenarios.length * views.length }));
    });
  }
});
