import assert from "node:assert/strict";
import dns from "node:dns";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createRestProxy, serve } from "../dist/index.js";

function configuration(origin) {
  return {
    version: 1,
    upstreams: { fixture: { origin, loopback: true, bearerEnv: "FIXTURE_TOKEN" } },
    operations: {
      search: { upstream: "fixture", method: "GET", path: "/products/{product}", query: { query: "term" },
        response: { path: "results", fields: { id: "id", name: "details.label" } } },
      save: { upstream: "fixture", method: "POST", path: "/products", body: { title: "name" } },
    },
  };
}

async function prepare(t, upstreamHandler, env = { FIXTURE_TOKEN: "private-test-value" }, configure = () => {}) {
  const upstream = createServer(upstreamHandler);
  await new Promise(resolve => upstream.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => upstream.close(resolve)));
  const config = configuration("http://127.0.0.1:" + upstream.address().port);
  configure(config, upstream);
  const dir = await mkdtemp(join(tmpdir(), "solui-proxy-"));
  await writeFile(join(dir, "index.html"), "<!doctype html><title>Proxy fixture</title>");
  const site = await serve(dir, 0, createRestProxy(config, { env }));
  t.after(() => new Promise(resolve => site.server.close(resolve)));
  const send = (operation, body, headers = {}, method = "POST") => fetch(new URL("/api/solui/" + operation, site.url), {
    method, body: method === "POST" ? JSON.stringify(body) : undefined,
    headers: { "content-type": "application/json", ...headers },
  });
  return { send };
}

test("proxies named REST operations through server credentials and returns only projected fields", async t => {
  const seen = [];
  const { send } = await prepare(t, async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, cookie: req.headers.cookie,
      body: Buffer.concat(chunks).toString() });
    res.setHeader("content-type", "application/json");
    res.setHeader("set-cookie", "upstream=test");
    if (req.method === "GET") {
      res.end(JSON.stringify({ results: [{ id: 4, details: { label: "Graph notebook" }, hidden: "private-test-value" }] }));
    } else {
      res.writeHead(204).end();
    }
  });
  const read = await send("search", { product: "grid-book", term: "notes & pens" },
    { authorization: "Bearer browser-value", cookie: "client=fixture" });
  assert.equal(read.status, 200);
  assert.equal(read.headers.get("set-cookie"), null);
  assert.deepEqual(await read.json(), [{ id: 4, name: "Graph notebook" }]);
  assert.deepEqual(seen[0], { method: "GET", url: "/products/grid-book?query=notes+%26+pens", auth: "Bearer private-test-value",
    cookie: undefined, body: "" });
  const write = await send("save", { name: "Draft" });
  assert.equal(write.status, 200);
  assert.equal(await write.json(), null);
  assert.deepEqual(seen[1], { method: "POST", url: "/products", auth: "Bearer private-test-value", cookie: undefined,
    body: '{"title":"Draft"}' });
});

test("uses the upstream status for operations that do not project a response body", async t => {
  const { send } = await prepare(t, async (req, res) => {
    if (req.method === "GET") return res.writeHead(200).end("plain text");
    const chunks = await Array.fromAsync(req);
    const { title } = JSON.parse(Buffer.concat(chunks).toString());
    if (title === "empty") return res.writeHead(200).end();
    if (title === "created") return res.writeHead(201).end("private-test-value");
    return res.writeHead(422).end("private-test-value");
  });
  for (const name of ["empty", "created"]) {
    const result = await send("save", { name });
    assert.equal(result.status, 200, name);
    assert.equal(await result.json(), null);
  }
  const rejected = await send("save", { name: "invalid" });
  assert.equal(rejected.status, 502);
  assert.equal((await rejected.json()).code, "upstream_status");
  const malformed = await send("search", { product: "sample" });
  assert.equal(malformed.status, 502);
  assert.equal((await malformed.json()).code, "invalid_json");
});

test("rejects unknown arguments and origins and keeps redirects, credentials and errors private", async t => {
  const seen = [];
  const { send } = await prepare(t, (req, res) => {
    seen.push(req.url);
    if (req.url === "/products/redirect") return res.writeHead(302, { location: "/products/destination" }).end();
    res.end(JSON.stringify({ results: [{ id: 1, details: { label: "Bearer private-test-value" } }] }));
  });
  assert.equal((await send("search", { product: "sample" }, { origin: "https://other.example" })).status, 403);
  assert.equal((await send("search", { product: "sample", extra: "unused" })).status, 400);
  assert.equal((await send("search", { product: "nested/path" })).status, 400);
  assert.equal((await send("search", {}, {}, "GET")).status, 405);
  assert.equal((await send("search", { product: "sample" }, { "content-type": "text/plain" })).status, 415);
  assert.equal((await send("unknown", {})).status, 404);
  assert.deepEqual(seen, []);
  const redirect = await send("search", { product: "redirect" });
  assert.equal(redirect.status, 502);
  assert.equal((await redirect.json()).code, "upstream_status");
  const echo = await send("search", { product: "sample" });
  assert.equal(echo.status, 502);
  const result = await echo.text();
  assert.match(result, /response_private/);
  assert.doesNotMatch(result, /private-test-value/);
  assert.deepEqual(seen, ["/products/redirect", "/products/sample"]);
});

test("validates upstream configuration and reports missing credentials without networking", async t => {
  const config = configuration("https://api.example.com");
  config.upstreams.fixture.loopback = false;
  assert.doesNotThrow(() => createRestProxy(config));
  for (const origin of ["https://127.0.0.1", "http://api.example.com", "https://api.example.com/search"]) {
    assert.throws(() => createRestProxy({ ...config, upstreams: { fixture: { origin } } }), /origin/);
  }
  let requests = 0;
  const { send } = await prepare(t, (_req, res) => { requests++; res.end(); }, {});
  const response = await send("search", { product: "sample" });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "credential_missing");
  assert.equal(requests, 0);
});

test("public HTTPS upstreams reject private DNS answers before opening a socket", async t => {
  const realLookup = dns.lookup;
  const lookup = t.mock.method(dns, "lookup", (hostname, options, callback) => {
    if (hostname === "api.example.test") return callback(null, [{ address: "127.0.0.1", family: 4 }]);
    return realLookup(hostname, options, callback);
  });
  syncBuiltinESMExports();
  let connections = 0;
  try {
    const { send } = await prepare(t, (_req, res) => res.end(), undefined, (config, upstream) => {
      upstream.on("connection", () => connections++);
      config.upstreams.fixture = { origin: "https://api.example.test:" + upstream.address().port, bearerEnv: "FIXTURE_TOKEN" };
    });
    const response = await send("search", { product: "sample" });
    assert.equal(response.status, 502);
    assert.equal((await response.json()).code, "upstream_unavailable");
    assert.ok(lookup.mock.calls.some(({ arguments: args }) => args[0] === "api.example.test"));
    assert.equal(connections, 0);
  } finally {
    lookup.mock.restore();
    syncBuiltinESMExports();
  }
});
