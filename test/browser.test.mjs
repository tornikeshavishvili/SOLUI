import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";
import test from "node:test";
import { replaceProperty } from "../dist/repair.js";
import { parseScenarios, verify } from "../dist/verify.js";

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
