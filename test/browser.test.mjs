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
  await writeFile(fixedPath, patched.source);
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
