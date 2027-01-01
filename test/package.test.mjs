import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { promisify } from "node:util";
import test from "node:test";
import { decode, encode } from "@toon-format/toon";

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

  const installation = join(consumer, "node_modules", "solui");
  const cli = join(installation, "dist", "cli.js");
  assert.match(await readFile(join(installation, "LICENSE"), "utf8"), /Apache License\s+Version 2\.0, January 2004/);
  assert.match(await readFile(join(installation, "NOTICE"), "utf8"), /SOLUI/);
  assert.match(await readFile(join(installation, "THIRD_PARTY_NOTICES.md"), "utf8"), /Roboto/);
  const app = join(repository, "examples", "appointment.solui");
  const scenarios = JSON.parse(await readFile(join(repository, "examples", "appointment.scenarios.json"), "utf8"));
  const views = ["chromium", "firefox", "webkit"].flatMap(engine => [
    { engine, width: 390, height: 844 },
    { engine, width: 844, height: 390, scheme: "dark" },
  ]);
  const options = { cwd: consumer, maxBuffer: 8 * 1024 * 1024 };
  await writeFile(join(consumer, "scenarios.json"), JSON.stringify({ views, scenarios }));
  await run(process.execPath, [cli, "build", app, "site"], options);
  const verification = await run(process.execPath, [cli, "verify", "site", "scenarios.json", "--report", "verification.toon", "--summary"], options);
  const summary = JSON.parse(verification.stdout);
  const report = decode(await readFile(join(consumer, "verification.toon"), "utf8"));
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

  await run(process.execPath, [cli, "export", "site", "public", "--proof", "verification.toon"], options);
  const files = await readdir(join(consumer, "public"));
  for (const name of ["index.html", "app.css", "app.js", "solui-assets.json"]) assert.ok(files.includes(name), name);
  for (const name of ["solui-build.json", "solui-map.json"]) assert.ok(!files.includes(name), name);
  await run(process.execPath, [cli, "init", "catalog"], options);
  await assert.rejects(run(process.execPath, [cli, "init", "catalog"], options), /destination already exists/);
  const starter = join(consumer, "catalog");
  const starterOptions = { ...options, cwd: starter };
  const generated = await readdir(starter);
  for (const name of [".gitignore", ".env.example", "app.solui", "host.js", "proxy.toon", "fixtures.toon", "scenarios.toon"]) {
    assert.ok(generated.includes(name), name);
  }
  assert.ok(!generated.includes(".env"));
  assert.match(await readFile(join(starter, ".gitignore"), "utf8"), /^\.env$/m);
  const agentInstructions = await readFile(join(starter, "AGENTS.md"), "utf8");
  assert.match(agentInstructions, /Before your first edit[\s\S]+ONBOARDING\.md/);
  const { stdout: onboarding } = await run(process.execPath, [cli, "guide", "onboarding"], starterOptions);
  const onboardingText = JSON.parse(onboarding).text;
  assert.match(onboardingText, /before your first edit[\s\S]+solui plan[\s\S]+solui inspect[\s\S]+npm run verify/i);
  assert.equal(await readFile(join(starter, "ONBOARDING.md"), "utf8"), "# SOLUI onboarding\n\n" + onboardingText + "\n");
  const { stdout: operation } = await run(process.execPath, [cli, "proxy", "proxy.toon", "search", "--proxy-fixtures", "fixtures.toon"], starterOptions);
  assert.deepEqual(Object.keys(JSON.parse(operation).operations), ["search"]);
  await run(process.execPath, [cli, "config", "proxy.toon", "converted.json"], starterOptions);
  const { stdout: converted } = await run(process.execPath, [cli, "proxy", "converted.json", "search"], starterOptions);
  assert.deepEqual(JSON.parse(converted), JSON.parse(operation));
  await assert.rejects(run(process.execPath, [cli, "config", "proxy.toon", "converted.json"], starterOptions), /EEXIST/);
  await writeFile(join(starter, "malformed.toon"), "version: 1\nversion: 2\n");
  await assert.rejects(run(process.execPath, [cli, "config", "malformed.toon", "malformed.json"], starterOptions), /invalid TOON at line 2/);
  const { stdout: guide } = await run(process.execPath, [cli, "guide", "rest-proxy-quickstart"], starterOptions);
  assert.match(JSON.parse(guide).text, /POST \/api\/solui\//);
  const npmVerify = await run(process.execPath, [npm, "run", "--silent", "verify"], starterOptions);
  assert.equal(JSON.parse(npmVerify.stdout.trim().split(/\r?\n/).at(-1)).passed, true);
  const metrics = await run(process.execPath, [cli, "metrics", "--watch", "--once"], {
    ...starterOptions, env: { ...process.env, CODEX_HOME: join(root, "empty-codex-home"), CODEX_THREAD_ID: "" },
  });
  assert.match(metrics.stdout, /Reference benchmark · separate from your session/);
  assert.match(metrics.stdout, /Tests: passed/);

  const received = [];
  const upstream = createServer((request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const term = url.searchParams.get("q");
    received.push({ path: url.pathname, term, auth: request.headers.authorization });
    const products = term === "notebook" ? [{ id: "notebook", title: "Grid notebook", internal: "starter-token-for-testing" }] : [];
    response.writeHead(term === "offline" ? 503 : 200, { "content-type": "application/json" }).end(JSON.stringify({ products }));
  });
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => upstream.close(resolve)));
  const proxy = decode(await readFile(join(starter, "proxy.toon"), "utf8"));
  proxy.upstreams.catalog.origin = "http://127.0.0.1:" + upstream.address().port;
  proxy.upstreams.catalog.loopback = true;
  await writeFile(join(starter, "proxy.toon"), encode(proxy) + "\n");
  await writeFile(join(starter, ".env"), "CATALOG_TOKEN=starter-token-for-testing\n");
  const connectedScenarios = decode(await readFile(join(starter, "scenarios.toon"), "utf8"));
  await writeFile(join(starter, "connected.json"), JSON.stringify({ ...connectedScenarios, views: ["chromium", "firefox", "webkit"].map(engine => ({
    engine, width: 390, height: 844,
  })) }));
  const connectedEnv = { ...process.env };
  delete connectedEnv.CATALOG_TOKEN;
  const connected = await run(process.execPath, [
    cli, "verify", ".solui/site", "connected.json", "--proxy", "proxy.toon", "--proxy-env", ".env", "--summary",
  ], { ...starterOptions, env: connectedEnv });
  assert.equal(JSON.parse(connected.stdout).passed, true);
  assert.deepEqual(new Set(received.map(request => request.term)), new Set(["offline", "notebook", "unmatched"]));
  assert.ok(received.every(request => request.path === "/products" && request.auth === "Bearer starter-token-for-testing"));
  for (const name of ["index.html", "app.js", "host.js"]) {
    assert.doesNotMatch(await readFile(join(starter, ".solui", "site", name), "utf8"), /starter-token-for-testing/);
  }
  t.diagnostic(JSON.stringify({ package: tarball.filename, bytes: tarball.size, views, scenarios: scenarios.length, files }));
});
