import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const run = promisify(execFile);
const repository = fileURLToPath(new URL("../", import.meta.url));

test("a fresh tarball installation builds, verifies and exports the appointment app", async t => {
  const npm = process.env.npm_execpath;
  assert.ok(npm, "Run this test with npm run test:package");
  const temp = await realpath(tmpdir());
  const root = await mkdtemp(join(temp, "solui-package-"));
  t.after(async () => {
    assert.equal(dirname(root), temp);
    assert.match(basename(root), /^solui-package-[a-zA-Z0-9]+$/);
    await rm(root, { recursive: true, force: true });
  });

  const { stdout } = await run(process.execPath, [npm, "pack", "--json", "--pack-destination", root], {
    cwd: repository,
  });
  const [tarball] = JSON.parse(stdout);
  const consumer = join(root, "consumer");
  await mkdir(consumer);
  await writeFile(join(consumer, "package.json"), JSON.stringify({ name: "solui-package-check", private: true }));
  await run(process.execPath, [
    npm, "install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", join(root, tarball.filename),
  ], { cwd: consumer });

  const cli = join(consumer, "node_modules", "solui", "dist", "cli.js");
  const app = join(repository, "examples", "appointment.solui");
  const scenarios = JSON.parse(await readFile(join(repository, "examples", "appointment.scenarios.json"), "utf8"));
  const views = ["chromium", "firefox", "webkit"].flatMap(engine => [
    { engine, width: 390, height: 844 },
    { engine, width: 844, height: 390, scheme: "dark" },
  ]);
  const options = { cwd: consumer, maxBuffer: 8 * 1024 * 1024 };
  await writeFile(join(consumer, "scenarios.json"), JSON.stringify({ views, scenarios }));
  await run(process.execPath, [cli, "build", app, "site"], options);
  const verification = await run(process.execPath, [cli, "verify", "site", "scenarios.json", "--report", "verification.json", "--summary"], options);
  const summary = JSON.parse(verification.stdout);
  const report = JSON.parse(await readFile(join(consumer, "verification.json"), "utf8"));
  assert.equal(report.passed, true);
  assert.equal(summary.passed, true);
  assert.equal(summary.build, report.build);
  assert.deepEqual(summary.views, views);
  assert.deepEqual(summary.unverified, report.unverified);
  assert.deepEqual(summary.scenarios.map(scenario => scenario.views), scenarios.map(() => views.map((_, index) => index)));
  assert.deepEqual(report.results.map(result => result.view), views);
  for (const result of report.results) {
    assert.deepEqual(result.scenarios.map(scenario => scenario.name), scenarios.map(scenario => scenario.name));
    assert.ok(result.scenarios.every(scenario => scenario.passed));
  }

  await run(process.execPath, [cli, "export", "site", "public", "--proof", "verification.json"], options);
  const files = await readdir(join(consumer, "public"));
  for (const name of ["index.html", "app.css", "app.js", "solui-assets.json"]) assert.ok(files.includes(name), name);
  for (const name of ["solui-build.json", "solui-map.json"]) assert.ok(!files.includes(name), name);
  t.diagnostic(JSON.stringify({ package: tarball.filename, bytes: tarball.size, views, scenarios: scenarios.length, files }));
});
