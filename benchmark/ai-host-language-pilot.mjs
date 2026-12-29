import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { getEncoding } from "js-tiktoken";
import { buildFile, loadRestProxy, parseSuite, readConfig, verify } from "../dist/index.js";

const tools = resolve(process.argv[2] ?? ".solui/host-language-research");
const resultPath = process.argv[3];
const require = createRequire(join(tools, "package.json"));
const coffee = require("coffeescript");
const tlRoot = join(tools, "tl-lang", "lib");
const tlCommit = execFileSync("git", ["-C", tlRoot, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
assert.equal(tlCommit, "c75d15f14748340423c61ab21825cabd1317c0d8");
const zeroXVersion = JSON.parse(await readFile(join(tools, "node_modules", "0x-lang", "package.json"), "utf8")).version;
const { compileSource } = await import(pathToFileURL(join(tlRoot, "src", "index.js")));
const zeroX = await import(pathToFileURL(require.resolve("0x-lang")));
const telRoot = join(tools, "node_modules", "@codebam", "tel");
const telVersion = JSON.parse(await readFile(join(telRoot, "package.json"), "utf8")).version;
const { parse: parseTel } = await import(pathToFileURL(join(telRoot, "src", "parser.mjs")));
const { checkSource: checkTel } = await import(pathToFileURL(join(telRoot, "src", "check.mjs")));
const { compileProgram: compileTel } = await import(pathToFileURL(join(telRoot, "src", "codegen.mjs")));

const original = (await readFile("starter/host.js", "utf8")).replaceAll("\r\n", "\n").trimEnd();
const concise = `window.solui.provide("search", ["query"], async ({query}, signal) => {
  const res = await fetch("/api/solui/search", {
    method: "POST", headers: {"content-type": "application/json"},
    body: JSON.stringify({query}), signal
  });
  if (!res.ok) throw Error("Catalog search failed");
  const rows = await res.json();
  if (!Array.isArray(rows)) throw Error("Expected a list of products");
  return rows.map(({id, name}) => ({key: String(id), fields: {name}}));
});`;
const coffeeSource = String.raw`window.solui.provide "search", ["query"], ({query}, signal) ->
  response = await fetch "/api/solui/search",
    method: "POST"
    headers: {"content-type": "application/json"}
    body: JSON.stringify {query}
    signal: signal
  throw new Error "Catalog search failed" unless response.ok
  items = await response.json()
  throw new Error "Expected a list of products" unless Array.isArray items
  items.map ({id, name}) -> {key: String(id), fields: {name}}`;
const tlSource = String.raw`async fn find p s|r await fetch"/api/solui/search"#{method:"POST" headers:#{"content-type":"application/json"} body:(JSON.js#{query:p.query}) signal:s}|guard r.ok|!"Catalog search failed"<|xs await r.json()|guard(Array.ar xs)|!"Expected a list of products"<|xs.map(x=>#{key:(String x.id) fields:{name:x.name}})<window.solui.provide"search" ["query"] \find`;
const tlDictionary = "ar isArray js stringify";
const telSource = `import "./globals.mjs" as js
async fn search(p, signal):
  res = await js.fetch("/api/solui/search", {method: "POST", headers: {"content-type": "application/json"}, body: js.JSON.stringify({query: p.query}), signal: signal})
  if not res.ok: throw new Error("Catalog search failed")
  rows = await res.json()
  if not js.Array.isArray(rows): throw new Error("Expected a list of products")
  return rows.map(x => ({key: js.String(x.id), fields: {name: x.name}}))
js.window.solui.provide("search", ["query"], search)`;
const telGlobals = "export default globalThis;";
await mkdir(".solui", { recursive: true });
const workspace = await mkdtemp(join(resolve(".solui"), "host-language-pilot-"));
await writeFile(join(workspace, "tl.def"), tlDictionary + "\n");
await writeFile(join(workspace, "globals.mjs"), telGlobals);
const tl = compileSource(tlSource, { file: join(workspace, "host.tl") });
const telPath = join(workspace, "catalog.tel");
assert.deepEqual(checkTel(telSource, { file: telPath }), []);
const bundle = contents => build({ stdin: { contents, resolveDir: workspace }, bundle: true,
  platform: "browser", format: "esm", write: false, logLevel: "silent" });
const tel = await bundle(compileTel(parseTel(telSource, { file: telPath }), { target: "web" }));
const versions = [
  { language: "JavaScript", source: original, js: original },
  { language: "Concise JavaScript", source: concise, js: concise },
  { language: "CoffeeScript", source: coffeeSource, js: coffee.compile(coffeeSource, { bare: true }) },
  { language: "Tel", source: telSource, support: telGlobals, js: tel.outputFiles[0].text },
  { language: "TL", source: tlSource, support: tlDictionary, js: tl.js },
];
const tokenizers = ["o200k_base", "cl100k_base"].map(name => [name, getEncoding(name)]);
const tlGuide = (await readFile(join(tlRoot, "TL_INSTRUCTIONS.md"), "utf8")).replaceAll("\r\n", "\n");
const rows = [];
const nativeFetch = globalThis.fetch;
const calls = [];
const server = createServer(async (request, response) => {
  const chunks = await Array.fromAsync(request);
  const payload = JSON.parse(Buffer.concat(chunks).toString());
  const { query } = payload;
  calls.push([request.method, request.url, request.headers["content-type"], payload]);
  response.writeHead(query === "offline" ? 503 : 200, { "content-type": "application/json" });
  response.end(JSON.stringify(query === "notebook" ? [{ id: 7, name: "Grid notebook" }] : query === "bad" ? {} : []));
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const base = "http://127.0.0.1:" + server.address().port;
try {
  for (const version of versions) {
    let provider;
    globalThis.window = { solui: { provide(name, args, callback) {
      assert.equal(name, "search");
      assert.deepEqual(args, ["query"]);
      provider = callback;
    } } };
    const signal = new AbortController().signal;
    globalThis.fetch = (path, options) => {
      assert.equal(options.signal, signal);
      return nativeFetch(new URL(path, base), options);
    };
    const host = join(workspace, version.language + ".mjs");
    await writeFile(host, version.js);
    await import(pathToFileURL(host));
    assert.equal(typeof provider, "function");
    calls.length = 0;
    assert.deepEqual(await provider({ query: "notebook", ignored: true }, signal), [{ key: "7", fields: { name: "Grid notebook" } }]);
    assert.deepEqual(await provider({ query: "unmatched" }, signal), []);
    await assert.rejects(provider({ query: "offline" }, signal), { message: "Catalog search failed" });
    await assert.rejects(provider({ query: "bad" }, signal), { message: "Expected a list of products" });
    assert.deepEqual(calls, ["notebook", "unmatched", "offline", "bad"].map(query =>
      ["POST", "/api/solui/search", "application/json", { query }]));
    const row = {
      language: version.language,
      tokens: Object.fromEntries(tokenizers.map(([name, encoder]) => {
        const source = encoder.encode(version.source).length;
        const support = version.support ? encoder.encode(version.support).length : 0;
        return [name, { source, support, total: source + support }];
      })),
      nodeHttpCasesPassed: 4,
    };
    if (version.language !== "TL") {
      globalThis.fetch = nativeFetch;
      const output = join(workspace, version.language);
      await buildFile("starter/app.solui", output, { host });
      const { scenarios } = parseSuite(await readConfig("starter/scenarios.toon"));
      const views = ["chromium", "firefox", "webkit"].map(engine => ({ engine, width: 390, height: 844 }));
      const api = await loadRestProxy("starter/proxy.toon", { fixturesFile: "starter/fixtures.toon" });
      const browser = await verify(output, views, scenarios, undefined, api);
      assert.equal(browser.passed, true, JSON.stringify(browser));
      row.browserEnginesPassed = browser.results.map((view, index) => views[index].engine);
    } else {
      const runtime = join(tlRoot, "runtime", "tl-runtime.js").replaceAll("\\", "/");
      row.browserBundle = await checkBrowserBundle(compileSource(tlSource, { file: join(workspace, "host.tl"), runtime }).js);
      const simple = compileSource("fn answer|42<", { file: join(workspace, "minimal.tl"), runtime }).js;
      row.minimalBrowserBundle = await checkBrowserBundle(simple);
      const control = simple.replace(/^import \* as \$ from .*;\r?\n/m, "");
      assert.notEqual(control, simple);
      row.minimalWithoutUnusedImport = await checkBrowserBundle(control);
    }
    rows.push(row);
  }
} finally {
  globalThis.fetch = nativeFetch;
  delete globalThis.window;
  await new Promise(resolve => server.close(resolve));
}

async function checkBrowserBundle(source) {
  try {
    await bundle(source);
    return { passed: true };
  } catch (error) {
    if (!error.errors) throw error;
    return { passed: false, diagnostics: error.errors.map(item => item.text) };
  }
}

const ui = 'component Hello:\n  layout:\n    text "Hello"';
const react = zeroX.compile(ui, { target: "react" });
assert.ok(react.code);
let directJavaScript;
try { zeroX.compile(ui, { target: "javascript" }); directJavaScript = true; }
catch { directJavaScript = false; }
const report = JSON.stringify({
  versions: { Node: process.version, CoffeeScript: coffee.VERSION, Tel: telVersion, TL: tlCommit, "0x": zeroXVersion },
  scope: "Equivalent starter catalog adapters. Source totals include the TL dictionary and Tel bridge module. TL setup guidance is reported separately. No model was invoked.",
  tlCoreGuideTokens: Object.fromEntries(tokenizers.map(([name, encoder]) => [name, encoder.encode(tlGuide).length])),
  candidates: rows,
  zeroX: { reactCompiled: !!react.code, directJavaScriptTarget: directJavaScript },
}, null, 2) + "\n";
process.stdout.write(report);
if (resultPath) await writeFile(resultPath, report, { flag: "wx" });
