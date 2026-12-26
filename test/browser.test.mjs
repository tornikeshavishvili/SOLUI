import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import test from "node:test";
import { replaceProperty } from "../dist/repair.js";
import { parseScenarios, verify } from "../dist/verify.js";
import { chromium, firefox, webkit } from "playwright";
import { serve } from "../dist/serve.js";
import directory from "../examples/directory.api.mjs";

const exec = promisify(execFile);
const original = await readFile("examples/appointment.solui", "utf8");
const scenarios = parseScenarios(JSON.parse(await readFile("examples/appointment.scenarios.json", "utf8")));
const views = [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
  { width: 844, height: 390, scheme: "dark" },
];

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
  assert.match(seeded.slice(defect.source.start, defect.source.end), /clip=true/);
  assert.ok(before.results[0].scenarios.every(({ passed }) => passed));

  const patched = replaceProperty(seeded, defect.id, "clip", true, false);
  assert.deepEqual(patched.affected, ["intro"]);
  assert.equal(patched.source, seeded.replace("clip=true", "clip=false"));
  assert.throws(() => replaceProperty(patched.source, defect.id, "clip", true, false), /changed since inspection/);
  const fixedPath = join(work, "fixed.solui");
  const fixedOutput = join(work, "fixed");
  const changePath = join(work, "change.json");
  await writeFile(changePath, JSON.stringify({ id: defect.id, property: "clip", expected: true, value: false }));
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
  const report = await verify(output, views, cases);
  assert.equal(report.passed, true, JSON.stringify(report));
});

test("reports a functional regression when confirmation binds the wrong form field", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "regression-"));
  const input = join(work, "broken.solui");
  const output = join(work, "output");
  await writeFile(input, original.replace("set confirmation from=email", "set confirmation from=date"));
  await exec(process.execPath, ["dist/cli.js", "build", input, output]);
  const report = await verify(output, [views[0]], scenarios);
  assert.equal(report.passed, false);
  const failures = report.results[0].diagnostics;
  assert.equal(failures.length, 1, JSON.stringify(failures));
  assert.equal(failures[0].code, "scenario");
  assert.equal(failures[0].id, "confirmationResult");
  assert.match(failures[0].message, /case@example\.test.*2027-01-15/);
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
});

test("keyed rendering and atomic host updates work across browser engines", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "engines-"));
  await exec(process.execPath, ["dist/cli.js", "build", "examples/workboard.solui", output]);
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
        await page.getByRole("button", { name: "Save project" }).click();
        await page.getByRole("heading", { name: "Sample" }).waitFor();
        const result = await page.evaluate(() => {
          const api = window.solui;
          const board = api.rows("projects");
          const first = document.querySelector('[data-key="atlas"]');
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
          return {
            retained, rejected, escaped: !first.querySelector("img"),
            title: first.querySelector("h2").textContent,
            values: [...document.querySelectorAll("tbody tr[data-key] td:first-child")].map(cell => cell.textContent),
          };
        });
        assert.deepEqual(result.rejected, [true, true, true]);
        assert.ok(result.retained);
        assert.ok(result.escaped);
        assert.equal(result.title, "<img src=x>");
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

test("directory calls its real HTTP API and mounts and removes a supplied component", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "directory-"));
  await exec(process.execPath, [
    "dist/cli.js", "build", "examples/directory.solui", output, "--host", "examples/directory.host.js",
  ]);
  const cases = parseScenarios(JSON.parse(await readFile("examples/directory.scenarios.json", "utf8")));
  const report = await verify(output, views, cases, undefined, directory);
  assert.equal(report.passed, true, JSON.stringify(report));
  const { server, url } = await serve(output, 0, directory);
  t.after(() => server.close());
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
  } finally {
    await browser.close();
  }
});
