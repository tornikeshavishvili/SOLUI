import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";
import { buildFile, exportSite, serve } from "../dist/index.js";
import { openDirectory } from "../examples/directory-store.mjs";
import { launchDirectoryDeployment } from "./directory-deployment.mjs";

const args = process.argv.slice(2);
const requireHttps = args[0] === "--https";
const [cycleCount = "30", fixtures = "512", builtSite, ...extra] = requireHttps ? args.slice(1) : args;
const cycles = Number(cycleCount);
const fixtureCount = Number(fixtures);
if (extra.length || !Number.isSafeInteger(cycles) || cycles < 1 || cycles > 1000 ||
  !Number.isSafeInteger(fixtureCount) || fixtureCount < 16 || fixtureCount > 1000) {
  throw new Error("Usage: node benchmark/directory-soak.mjs [--https] [1–1000 cycles] [16–1000 fixture contacts] [built site]");
}

const clients = 4;
const checkpointEvery = Math.max(5, Math.ceil(cycles / 100) * 5);
const bins = { create: [], "search-exact": [], "search-empty": [], "search-invalid": [], "search-full": [] };
const browserErrors = [];
const checkpoints = [];
const navigation = [];
const caddy = process.env.SOLUI_DIRECTORY_CADDY || (requireHttps ? "caddy" : undefined);
const run = promisify(execFile);
const backupScript = fileURLToPath(new URL("../examples/directory-backup.mjs", import.meta.url));
const checkScript = fileURLToPath(new URL("../examples/directory-check.mjs", import.meta.url));

function checkDeployment(deployment, directory) {
  const { username, password } = deployment.httpsOptions.httpCredentials;
  return run(process.execPath, [checkScript, deployment.url, directory], {
    env: { ...process.env, NODE_EXTRA_CA_CERTS: deployment.certificateAuthorityPath,
      SOLUI_CHECK_USER: username, SOLUI_CHECK_PASSWORD: password },
  });
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const quantile = fraction => Math.round(sorted[Math.ceil(sorted.length * fraction) - 1] * 100) / 100;
  return { samples: samples.length, p50Ms: quantile(0.5), p95Ms: quantile(0.95), maxMs: quantile(1) };
}

async function post(site, name, team) {
  const response = await site.request("/api/directory", {
    method: "POST",
    headers: { "content-type": "application/json", origin: new URL(site.url).origin },
    body: JSON.stringify({ name, team }),
  });
  assert.equal(response.status, 201, name);
  assert.equal(await response.json(), name);
}

async function search(page, query, bin, count, heading, measure = true) {
  await page.getByRole("searchbox").fill(query);
  const started = performance.now();
  await page.getByRole("button", { name: "Search" }).click();
  if (bin === "search-invalid") {
    await page.getByText("Enter at least two letters and try again.").waitFor();
  } else if (bin === "search-empty") {
    await page.getByText("No teammates found.").waitFor();
  } else {
    if (heading) await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    await page.waitForFunction(count => document.querySelectorAll("[data-slot=avatar][data-mounted=true]").length === count, count);
  }
  if (measure) bins[bin].push(performance.now() - started);
  assert.equal(await page.locator("[data-slot=avatar]").count(), count);
}

function observePage(page, client) {
  page.on("pageerror", error => browserErrors.push({ client, message: error.message }));
  return page.addInitScript(() => {
    window.soakErrors = [];
    document.addEventListener("solui:error", event => window.soakErrors.push(event.detail?.message));
  });
}

const contactName = (client, cycle) => "Soak contact " + client + "-" + String(cycle).padStart(3, "0");
const contactTeam = client => "Soak browser " + client;
const fixtureName = index => "Fixture " + String(index).padStart(4, "0");
const restartTeam = "Restart cohort verification";
async function namesFrom(site, query) {
  const endpoint = new URL("/api/directory", site.url);
  endpoint.searchParams.set("q", query);
  const response = await site.request(endpoint.pathname + endpoint.search);
  assert.equal(response.status, 200);
  const rows = await response.json();
  assert.equal(new Set(rows.map(row => row.key)).size, rows.length);
  return rows.map(row => row.fields.name).sort();
}

async function verifyPersisted(site) {
  if (caddy) assert.deepEqual(await namesFrom(site, "Design"), []);
  for (let client = 0; client < clients; client++) {
    assert.deepEqual(await namesFrom(site, contactTeam(client)),
      Array.from({ length: cycles }, (_, index) => contactName(client, index + 1)).sort());
  }
  assert.deepEqual(await namesFrom(site, "Soak fixture"), Array.from({ length: fixtureCount }, (_, index) => fixtureName(index)));
}

async function recoverConcurrentWrites(site, connectBrowser) {
  const endpoint = new URL("/api/directory", site.url).href;
  const releaseRequests = Promise.withResolvers();
  const attempts = [];
  const isWrite = request => request.method() === "POST" && request.url() === endpoint;
  try {
    for (let index = 0; index < clients; index++) {
      const context = await connectBrowser();
      const attempt = { context, name: "Restart fixture contact " + (index + 1), commitBeforeRestart: index % 2 === 0 };
      attempts.push(attempt);
      const page = await context.newPage();
      attempt.page = page;
      page.setDefaultTimeout(8000);
      await observePage(page, "restart-" + (index + 1));
      await page.goto(site.url);
      await page.getByRole("textbox", { name: "Full name" }).fill(attempt.name);
      await page.getByRole("textbox", { name: "Team" }).fill(restartTeam);
    }
    const preparations = await Promise.allSettled(attempts.map(async attempt => {
      const { page, commitBeforeRestart } = attempt;
      const staged = Promise.withResolvers();
      await page.route(endpoint, async route => {
        try {
          if (commitBeforeRestart) {
            const response = await route.fetch({ timeout: 5000 });
            attempt.firstStatus = response.status();
            await response.dispose();
          }
          staged.resolve();
          await releaseRequests.promise;
          if (commitBeforeRestart) {
            await route.abort();
          } else {
            const response = await route.fetch({ timeout: 5000 });
            attempt.firstStatus = response.status();
            try {
              await route.fulfill({ response });
            } finally {
              await response.dispose();
            }
          }
        } catch (error) {
          attempt.error = error.message;
          staged.resolve();
          await route.abort().catch(() => {});
        }
      }, { times: 1 });
      try {
        const [request] = await Promise.all([
          page.waitForRequest(isWrite), page.getByRole("button", { name: "Add teammate" }).click(),
        ]);
        attempt.key = await request.headerValue("idempotency-key");
        await staged.promise;
      } catch (error) {
        attempt.error = error.message;
      }
    }));
    const unprepared = preparations.find(result => result.status === "rejected");
    if (unprepared) throw unprepared.reason;
    assert.ok(attempts.every(attempt => attempt.key && !attempt.error),
      attempts.map(({ name, error }) => name + ": " + (error ?? "ready")).join(", "));
    assert.equal(new Set(attempts.map(attempt => attempt.key)).size, clients);
    const committed = attempts.filter(attempt => attempt.commitBeforeRestart).map(attempt => attempt.name).sort();
    assert.deepEqual(await namesFrom(site, restartTeam), committed);
    const stoppedAt = performance.now();
    await site.stopService();
    releaseRequests.resolve();
    await Promise.all(attempts.map(async attempt => {
      await attempt.page.getByText("Could not add this contact. Check the details and try again.", { exact: true }).waitFor();
      assert.equal(attempt.firstStatus, attempt.commitBeforeRestart ? 201 : 502, attempt.error);
      assert.equal(await attempt.page.getByRole("textbox", { name: "Full name" }).inputValue(), attempt.name);
      assert.equal(await attempt.page.getByRole("textbox", { name: "Team" }).inputValue(), restartTeam);
    }));
    await site.startService();
    const msThroughRestart = Math.round(performance.now() - stoppedAt);
    assert.deepEqual(await namesFrom(site, restartTeam), committed);
    const retries = await Promise.allSettled(attempts.map(async attempt => {
      const { page } = attempt;
      const started = performance.now();
      const [acknowledged] = await Promise.all([
        page.waitForResponse(response => isWrite(response.request())),
        page.getByRole("button", { name: "Add teammate" }).click(),
      ]);
      await page.getByRole("status").getByText(attempt.name, { exact: true }).waitFor();
      assert.equal(await acknowledged.request().headerValue("idempotency-key"), attempt.key);
      assert.equal(acknowledged.status(), 201);
      assert.deepEqual(await page.evaluate(() => window.soakErrors), []);
      return { name: attempt.name, commitBeforeRestart: attempt.commitBeforeRestart,
        firstStatus: attempt.firstStatus, retryStatus: acknowledged.status(), reusedKey: true,
        retryMs: Math.round(performance.now() - started) };
    }));
    const failed = retries.find(result => result.status === "rejected");
    if (failed) throw failed.reason;
    assert.deepEqual(await namesFrom(site, restartTeam), attempts.map(attempt => attempt.name).sort());
    return { clientCount: clients, committedBeforeRestart: committed.length, persistedAfterRetry: clients,
      msThroughRestart, requests: retries.map(result => result.value) };
  } finally {
    releaseRequests.resolve();
    await Promise.allSettled(attempts.map(attempt => attempt.context.close()));
  }
}

await mkdir(".solui", { recursive: true });
const work = await mkdtemp(join(".solui", "directory-soak-"));
const site = builtSite ? resolve(builtSite) : join(work, "site");
const databasePath = join(work, "contacts.sqlite");
if (!builtSite) await buildFile("examples/directory.solui", site, { host: "examples/directory.host.js" });
const manifestPath = join(site, "solui-build.json");
const manifest = await readFile(manifestPath);
const exported = join(work, "public");
if (caddy) await exportSite(site, exported);
async function startSite() {
  if (caddy) return launchDirectoryDeployment({ caddy, site: exported, database: databasePath, workspace: work });
  const store = openDirectory(databasePath);
  const { server, url } = await serve(site, 0, store.handler);
  return {
    url,
    request: (path, options) => fetch(new URL(path, url), { ...options, signal: AbortSignal.timeout(10000) }),
    async close() {
      await new Promise(resolve => server.close(resolve));
      store.close();
    },
  };
}
const deployed = await startSite();
const { url } = deployed;
const transportChecks = [];
const proof = async (name, task) => { await task(); transportChecks.push(name); };
const retryContact = { name: "Unacknowledged fixture write", team: "Retry verification" };
let retryKey;
let writeRecovery;
let concurrentWriteRecovery;
let chromiumVersion;
let elapsedMs;
let recovery;
try {
  if (caddy) {
    await proof("authorization required for application and API", async () => {
      for (const path of ["/", "/api/directory?q=Design"]) assert.equal((await deployed.request(path, { anonymous: true })).status, 401);
    });
    await proof("the deployment check rejects an API route outside gateway authentication", async () => {
      const reference = await readFile(new URL("../examples/directory.Caddyfile", import.meta.url), "utf8");
      const config = join(work, "anonymous-api.Caddyfile");
      await writeFile(config, reference.replace("basic_auth {", "@protected not path /api/directory\n\tbasic_auth @protected {"));
      const misconfigured = await launchDirectoryDeployment({ caddy, site: exported, config,
        database: join(work, "anonymous-api.sqlite"), workspace: join(work, "anonymous-api") });
      try {
        assert.equal((await misconfigured.request("/", { anonymous: true })).status, 401);
        assert.equal((await misconfigured.request("/api/directory?q=", { anonymous: true })).status, 422);
        await assert.rejects(checkDeployment(misconfigured, exported), {
          code: 1, stderr: /^\/api\/directory\?q= returned 422, expected 401\./,
        });
      } finally { await misconfigured.close(); }
    });
    await proof("the deployment check validates TLS and rejects stale export bytes", async () => {
      const { stdout } = await checkDeployment(deployed, exported);
      assert.deepEqual(JSON.parse(stdout), {
        origin: new URL(url).origin,
        verifiedFiles: ["index.html", "app.css", "app.js", "host.js", "roboto.woff2", "third-party-licenses.txt"],
        protectedPaths: ["/", "/app.css", "/app.js", "/host.js", "/roboto.woff2", "/third-party-licenses.txt", "/index.html", "/api/directory?q="],
        anonymousAccess: 401,
        apiValidation: 422
      });
      const stale = join(work, "stale-public");
      await exportSite(site, stale);
      await appendFile(join(stale, "app.js"), "\n");
      await assert.rejects(checkDeployment(deployed, stale), {
        code: 1, stderr: /^app\.js differs from the reviewed export\./
      });
    });
    await proof("production startup leaves an empty directory unseeded", async () => {
      const database = new DatabaseSync(databasePath, { readOnly: true });
      try {
        assert.equal(database.prepare("SELECT count(*) AS count FROM contacts").get().count, 0);
      } finally {
        database.close();
      }
      assert.deepEqual(await namesFrom(deployed, "Design"), []);
    });
    await proof("HTTPS certificate validated by the Node client and security headers present", async () => {
      const response = await deployed.request("/");
      assert.equal(response.status, 200);
      assert.equal(response.headers["cache-control"], "private, no-store");
      assert.match(response.headers["strict-transport-security"], /max-age=/);
      assert.match(response.headers["content-security-policy"], /frame-ancestors 'none'/);
      assert.equal(response.headers["x-content-type-options"], "nosniff");
    });
    await proof("deployment paths exclude source and SQLite data", async () => {
      for (const path of ["/solui-map.json", "/solui-build.json", "/contacts.sqlite", "/directory.solui"]) {
        assert.equal((await deployed.request(path)).status, 404);
      }
    });
    await proof("upstream requires gateway credentials", async () => {
      const response = await fetch("http://127.0.0.1:" + deployed.servicePort + "/api/directory?q=Design", {
        signal: AbortSignal.timeout(10000),
      });
      assert.equal(response.status, 403);
    });
    await proof("write requires the site origin", async () => {
      const response = await deployed.request("/api/directory", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "No-origin check", team: "Deployment verification" }),
      });
      assert.equal(response.status, 403);
      const query = await deployed.request("/api/directory?q=No-origin+check");
      assert.deepEqual(await query.json(), []);
    });
  }
  for (let start = 0; start < fixtureCount; start += clients) {
    await Promise.all(Array.from({ length: Math.min(clients, fixtureCount - start) }, (_, position) =>
      post(deployed, fixtureName(start + position), "Soak fixture")));
  }
  const browser = await chromium.launch();
  try {
    chromiumVersion = browser.version();
    const connectBrowser = async () => {
      const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, serviceWorkers: "block", ...deployed.httpsOptions });
      const origin = new URL(url).origin;
      await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      return context;
    };
    if (caddy) {
      await proof("same browser recovers after the separate service restarts", async () => {
        const context = await connectBrowser();
        try {
          const page = await context.newPage();
          await page.goto(url);
          assert.ok(await page.evaluate(() => isSecureContext));
          await deployed.stopService();
          await page.getByRole("searchbox").fill("Soak fixture");
          const response = page.waitForResponse(reply => new URL(reply.url()).pathname === "/api/directory");
          await page.getByRole("button", { name: "Search" }).click();
          assert.equal((await response).status(), 502);
          await page.getByRole("status").getByText("Search is temporarily unavailable. Try again.").waitFor();
          await deployed.startService();
          await search(page, "Soak fixture", "search-full", fixtureCount, fixtureName(fixtureCount - 1), false);
        } finally {
          await context.close();
        }
      });
      await proof("a lost create response is recovered through a service restart", async () => {
        const context = await connectBrowser();
        try {
          const page = await context.newPage();
          await page.goto(url);
          const endpoint = new URL("/api/directory", url).href;
          const status = page.locator('[data-solui="saved"]');
          const submit = page.getByRole("button", { name: "Add teammate" });
          let firstStatus;
          await page.getByRole("textbox", { name: "Full name" }).fill(retryContact.name);
          await page.getByRole("textbox", { name: "Team" }).fill(retryContact.team);
          await page.route(endpoint, async route => {
            retryKey = await route.request().headerValue("idempotency-key");
            const committed = await route.fetch();
            firstStatus = committed.status();
            await committed.dispose();
            await route.abort();
          }, { times: 1 });
          await submit.click();
          await status.getByText("Could not add this contact. Check the details and try again.").waitFor();
          assert.ok(retryKey);
          assert.equal(firstStatus, 201);
          assert.deepEqual(await namesFrom(deployed, retryContact.name), [retryContact.name]);
          const started = performance.now();
          await deployed.stopService();
          await deployed.startService();
          const response = page.waitForResponse(reply => reply.url() === endpoint && reply.request().method() === "POST");
          await submit.click();
          await status.getByText(retryContact.name, { exact: true }).waitFor();
          const acknowledged = await response;
          const msThroughRestart = Math.round(performance.now() - started);
          assert.equal(await acknowledged.request().headerValue("idempotency-key"), retryKey);
          assert.equal(acknowledged.status(), 201);
          assert.deepEqual(await namesFrom(deployed, retryContact.name), [retryContact.name]);
          const conflict = await deployed.request("/api/directory", {
            method: "POST",
            headers: { "content-type": "application/json", origin: new URL(url).origin, "idempotency-key": retryKey },
            body: JSON.stringify({ ...retryContact, name: "Conflicting fixture write" }),
          });
          assert.equal(conflict.status, 409);
          assert.equal((await conflict.json()).code, "idempotency_conflict");
          assert.deepEqual(await namesFrom(deployed, "Conflicting fixture write"), []);
          writeRecovery = { firstCommitStatus: firstStatus, retryStatus: acknowledged.status(), conflictingRetryStatus: conflict.status,
            persistedMatches: 1, msThroughRestart };
        } finally {
          await context.close();
        }
      });
      await proof("four browsers recover writes across one service restart", async () => {
        concurrentWriteRecovery = await recoverConcurrentWrites(deployed, connectBrowser);
      });
    }
    const started = performance.now();
    const workload = Array.from({ length: clients }, async (_, client) => {
      const context = await connectBrowser();
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        await observePage(page, client);
        const initial = performance.now();
        await page.goto(url);
        await page.getByRole("searchbox").waitFor();
        navigation.push(performance.now() - initial);
        await search(page, "Soak fixture", "search-full", fixtureCount, fixtureName(fixtureCount - 1));
        for (let cycle = 1; cycle <= cycles; cycle++) {
          const name = contactName(client, cycle);
          await page.getByRole("textbox", { name: "Full name" }).fill(name);
          await page.getByRole("textbox", { name: "Team" }).fill(contactTeam(client));
          const started = performance.now();
          await page.getByRole("button", { name: "Add teammate" }).click();
          await page.getByRole("status").getByText(name, { exact: true }).waitFor();
          bins.create.push(performance.now() - started);
          assert.ok(await page.getByRole("button", { name: "Add teammate" }).isEnabled());
          await search(page, name, "search-exact", 1, name);
          await search(page, "No matching fixture " + client, "search-empty", 0);
          await search(page, "x", "search-invalid", 0);
          if (cycle % 5 === 0) {
            await search(page, "Soak fixture", "search-full", fixtureCount, fixtureName(fixtureCount - 1));
          }
          if (cycle % checkpointEvery === 0 || cycle === cycles) {
            checkpoints.push({ client, cycle, browserNodes: await page.locator("*").count(), nodeRssBytes: process.memoryUsage.rss(),
              ...(caddy && { serviceRssBytes: (await deployed.measureService()).rssBytes }) });
          }
        }
        assert.deepEqual(await page.evaluate(() => window.soakErrors), []);
      } finally { await context.close(); }
    });
    const outcomes = await Promise.allSettled(workload);
    const rejected = outcomes.find(result => result.status === "rejected");
    if (rejected) throw rejected.reason;
    elapsedMs = Math.round(performance.now() - started);
    if (caddy) {
      await proof("an online SQLite snapshot restores read and write access behind the same HTTPS gateway", async () => {
        const restored = join(work, "restored.sqlite");
        const beforeBackup = performance.now();
        const name = contactName(0, cycles);
        const backupArgs = [backupScript, databasePath, restored];
        const [copy, read] = await Promise.allSettled([run(process.execPath, backupArgs), namesFrom(deployed, name)]);
        if (copy.status === "rejected") throw copy.reason;
        if (read.status === "rejected") throw read.reason;
        assert.deepEqual(read.value, [name]);
        const { pages, contacts } = JSON.parse(copy.value.stdout);
        const backupMs = Math.round(performance.now() - beforeBackup);
        assert.ok(pages > 0);
        assert.equal(contacts, clients * cycles + fixtureCount + 1 + concurrentWriteRecovery.persistedAfterRetry);
        const savedSnapshot = await readFile(restored);
        await assert.rejects(run(process.execPath, backupArgs), { code: 1, stderr: /EEXIST/ });
        assert.deepEqual(await readFile(restored), savedSnapshot);
        assert.equal((await deployed.request("/restored.sqlite")).status, 404);
        const context = await connectBrowser();
        try {
          const page = await context.newPage();
          await observePage(page, "restore");
          await page.goto(url);
          await page.getByRole("searchbox").waitFor();
          const restoreStarted = performance.now();
          await deployed.stopService();
          await deployed.startService(restored);
          await search(page, contactName(0, cycles), "search-exact", 1, contactName(0, cycles), false);
          const restoreMs = Math.round(performance.now() - restoreStarted);
          await verifyPersisted(deployed);
          assert.deepEqual(await namesFrom(deployed, restartTeam),
            concurrentWriteRecovery.requests.map(request => request.name).sort());
          concurrentWriteRecovery.restoredCount = concurrentWriteRecovery.requests.length;
          const restoredRetry = await deployed.request("/api/directory", {
            method: "POST",
            headers: { "content-type": "application/json", origin: new URL(url).origin, "idempotency-key": retryKey },
            body: JSON.stringify(retryContact),
          });
          assert.equal(restoredRetry.status, 201);
          assert.equal(await restoredRetry.json(), retryContact.name);
          assert.deepEqual(await namesFrom(deployed, retryContact.name), [retryContact.name]);
          writeRecovery.snapshotRetryStatus = restoredRetry.status;
          const restoredContact = "Restored fixture write";
          await page.getByRole("textbox", { name: "Full name" }).fill(restoredContact);
          await page.getByRole("textbox", { name: "Team" }).fill("Restore verification");
          await page.getByRole("button", { name: "Add teammate" }).click();
          await page.getByRole("status").getByText(restoredContact, { exact: true }).waitFor();
          await search(page, restoredContact, "search-exact", 1, restoredContact, false);
          assert.deepEqual(await page.evaluate(() => window.soakErrors), []);
          recovery = { pages, contacts, backupMs, keptExistingSnapshot: true, restoreMs, recoveredWorkloadContacts: clients * cycles + fixtureCount };
        } finally {
          await context.close();
        }
      });
    }
    assert.deepEqual(browserErrors, []);
  } finally { await browser.close(); }
} finally {
  await deployed.close();
}

const second = await startSite();
try {
  await verifyPersisted(second);
  if (recovery) assert.deepEqual(await namesFrom(second, "Restored fixture write"), []);
  if (writeRecovery) assert.deepEqual(await namesFrom(second, retryContact.name), [retryContact.name]);
  if (concurrentWriteRecovery) {
    assert.deepEqual(await namesFrom(second, restartTeam), concurrentWriteRecovery.requests.map(request => request.name).sort());
  }
} finally {
  await second.close();
}
assert.deepEqual(await readFile(manifestPath), manifest, "Build changed during the workload");
console.log(JSON.stringify({
  protocol: caddy ? "directory-https-soak-v7" : "directory-soak-v1",
  ...(caddy && { gateway: deployed.version, transportChecks, browserCertificateMode: "Isolated browser accepts the local test issuer. The Node client verifies TLS and the server name using the generated root." }),
  node: process.version,
  chromium: chromiumVersion,
  cpu: cpus()[0]?.model,
  buildManifestSha256: createHash("sha256").update(manifest).digest("hex"),
  clients, cyclesPerClient: cycles, fixtureCount, elapsedMs,
  persistedContactCount: clients * cycles + fixtureCount,
  ...(recovery && { recovery }),
  ...(writeRecovery && { writeRecovery }),
  ...(concurrentWriteRecovery && { concurrentWriteRecovery }),
  browserErrors: browserErrors.length,
  navigation: summarize(navigation),
  measurements: Object.fromEntries(Object.entries(bins).map(([name, values]) => [name, summarize(values)])),
  checkpoints: checkpoints.sort((a, b) => a.cycle - b.cycle || a.client - b.client),
}, null, 2));
