import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { get } from "node:http";
import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { compile } from "../dist/compiler.js";
import { buildFile, readPublishedFiles } from "../dist/build.js";
import { loadProject } from "../dist/project.js";
import { exportSite } from "../dist/export.js";
import { serve } from "../dist/serve.js";
import { verify } from "../dist/verify.js";

const example = 'app media "Gallery" version=1 { page home "Home" { heading title "Gallery"; image photo alt="Tile" src="tile.png"; } }';
const exec = promisify(execFile);

test("the CLI applies compiler edit coordinates from the original module and preserves the source", async () => {
  await mkdir(".solui", { recursive: true });
  const dir = await mkdtemp(join(".solui", "compiler-edit-"));
  const input = join(dir, "layout.solui");
  const detail = join(dir, "detail.solui");
  const request = join(dir, "choice.json");
  const output = join(dir, "fixed.solui");
  const source = 'module detail version=1{\r\npage settings "Settings"{\r\nlink homeLink=missing "Home"\r\n}\r\n}';
  await writeFile(input, 'app layout version=1{\npage home "Home"{ heading welcome "Welcome"; }\ninclude detail="detail.solui"\n}');
  await writeFile(detail, source);
  let diagnostic;
  await assert.rejects(exec(process.execPath, ["dist/cli.js", "build", input, join(dir, "out")]), error => {
    diagnostic = JSON.parse(error.stderr);
    assert.equal(diagnostic.file, "detail.solui");
    assert.equal(diagnostic.edit.location.line, 3);
    assert.equal(source.slice(diagnostic.edit.location.start, diagnostic.edit.location.end), "missing");
    return true;
  });
  await writeFile(request, JSON.stringify({ edit: diagnostic.edit, choice: "home" }));
  await exec(process.execPath, ["dist/cli.js", "apply-diagnostic", detail, request, output]);
  const corrected = await readFile(output, "utf8");
  assert.equal(corrected, source.replace("=missing", '="home"'));
  assert.equal(await readFile(detail, "utf8"), source);
  const correctedProject = await loadProject(input, new Map([["detail.solui", corrected]]));
  assert.match(correctedProject.app.html, /data-solui="homeLink"[^>]*href="#home"/);
  await assert.rejects(exec(process.execPath, ["dist/cli.js", "apply-diagnostic", detail, request, output]), /EEXIST/);
});

test("a build publishes declared assets, bundled type and licenses and skips identical outputs", async t => {
  await mkdir(".solui", { recursive: true });
  const dir = await mkdtemp(join(".solui", "assets-"));
  const input = join(dir, "gallery.solui");
  const output = join(dir, "out");
  const assets = join(dir, "images");
  await mkdir(assets);
  await writeFile(input, example);
  const tile = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==", "base64");
  await writeFile(join(assets, "tile.png"), tile);
  await writeFile(join(assets, "private.txt"), "Internal");
  await assert.rejects(buildFile(input, output), /Missing media asset/);
  await buildFile(input, output, { assets });
  const js = join(output, "app.js");
  const modified = (await stat(js)).mtimeMs;
  assert.deepEqual((await buildFile(input, output, { assets })).changed, []);
  await writeFile(input, example.replace('title "Gallery"', 'title "Mosaic"'));
  const { changed } = await buildFile(input, output, { assets });
  assert.ok(changed.includes("index.html"));
  assert.equal((await stat(js)).mtimeMs, modified);
  assert.ok(!changed.includes("app.css"));
  assert.ok((await readFile(join(output, "third-party-licenses.txt"), "utf8")).includes("Roboto Project Authors"));
  const { server, url } = await serve(output);
  t.after(() => server.close());
  const response = await fetch(url + "assets/tile.png");
  assert.equal(response.headers.get("Content-Type"), "image/png");
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), tile);
  const unexpectedHost = await new Promise((resolve, reject) => {
    get(url, { headers: { Host: "untrusted.example" } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on("error", reject);
  });
  assert.equal(unexpectedHost, 421);
  for (const path of ["assets/private.txt", "solui-build.json", "solui-map.json", "assets/%2e%2e/gallery.solui"]) {
    assert.equal((await fetch(url + path)).status, 404);
  }
  await writeFile(input, "broken input");
  await assert.rejects(buildFile(input, output, { assets }));
  assert.match(await (await fetch(url)).text(), /Mosaic/);
  const exported = join(dir, "public");
  await exportSite(output, exported);
  await assert.rejects(readFile(join(exported, "solui-map.json")), { code: "ENOENT" });
  await assert.rejects(readFile(join(exported, "solui-build.json")), { code: "ENOENT" });
  const publicPreview = await serve(exported);
  t.after(() => publicPreview.server.close());
  assert.equal((await fetch(publicPreview.url + "assets/tile.png")).status, 200);
  assert.match(await (await fetch(publicPreview.url)).text(), /Mosaic/);
  const snapshot = await readPublishedFiles(output, await readFile(join(output, "solui-build.json")));
  const verifiedPreview = await serve(output, 0, undefined, undefined, snapshot);
  t.after(() => verifiedPreview.server.close());
  await writeFile(join(output, "app.css"), "/* unexpected change */");
  assert.deepEqual(Buffer.from(await (await fetch(verifiedPreview.url + "app.css")).arrayBuffer()), snapshot.files.get("app.css"));
  await assert.rejects(verify(output, [{ width: 390, height: 844 }]), /Build changed since compilation: app.css/);
  await assert.rejects(exportSite(output, join(dir, "stale")), /changed since compilation/);
  await assert.rejects(stat(join(dir, "stale")), { code: "ENOENT" });
});

test("limits source-controlled paths and CSS to declared values", () => {
  for (const path of ["../tile.png", "/tile.png", "https://example.invalid/tile.png", "tile.exe", "a%2fb.svg", "CON.png"]) {
    assert.throws(() => compile(example.replace("tile.png", path)), /local image/);
  }
  const content = 'app demo "Example" version=1 { style masthead bg=primary color=onPrimary radius=8 { at compact padding=12; } page home "Home" { heading title "Gallery" style=masthead; } }';
  const app = compile(content);
  assert.match(app.cssOverrides, /--on-primary:/);
  assert.match(app.cssOverrides, /@media\(max-width:599px\).*padding:12px/);
  assert.throws(() => compile(content.replace("bg=primary", 'bg="url(https://example.invalid)"')), /color role/);
  assert.throws(() => compile(content.replace("radius=8", 'radius="8px;position:fixed"')), /Invalid length/);
  assert.throws(() => compile(content.replace("version=1", 'version=1 icon="../other"')), /icon name/);
});

test("preview services accept local requests and reject other browser origins", async t => {
  await mkdir(".solui", { recursive: true });
  const output = await mkdtemp(join(".solui", "preview-origin-"));
  await writeFile(join(output, "index.html"), "<!doctype html><title>Local preview</title>");
  let received = 0;
  const { server, url } = await serve(output, 0, (_request, response) => {
    received++;
    response.writeHead(200).end("local");
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = new URL(url).origin;
  const endpoint = url + "api/check";
  for (const headers of [{}, { origin, "sec-fetch-site": "same-origin" }, { "sec-fetch-site": "none" }]) {
    const response = await fetch(endpoint, { headers });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "local");
  }
  for (const headers of [{ origin: "https://example.invalid" }, { origin: "null" },
    { "sec-fetch-site": "same-site" }, { "sec-fetch-site": "cross-site" }]) {
    const response = await fetch(endpoint, { headers });
    assert.equal(response.status, 403);
    assert.equal(await response.text(), "");
  }
  assert.equal(received, 3);
});

test("builds nested modules and reports source locations in their original files", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "modules-"));
  const input = join(work, "app.solui");
  await mkdir(join(work, "views"));
  await mkdir(join(work, "components"));
  const app = 'app example "Modules" version=1 { include views file="views/home.solui"; }';
  const page = 'module views version=1 { include card file="../components/card.solui"; page home "Home" { use overview component=box; } }';
  const card = 'module components version=1 {\n  component box { heading title "A heading"; }\n}';
  await writeFile(input, app);
  await writeFile(join(work, "views", "home.solui"), page);
  await writeFile(join(work, "components", "card.solui"), card);
  const project = await loadProject(input);
  const title = project.app.sourceMap["overview--title"];
  assert.equal(title.file, "components/card.solui");
  assert.equal(title.instanceFile, "views/home.solui");
  assert.equal(title.location.line, 2);
  assert.equal(card.slice(title.location.start, title.location.end), 'heading title "A heading";');
  await buildFile(input, join(work, "output"));
  const duplicate = 'module components version=1 {\n  page duplicate "Next" { heading overview "Duplicate"; }\n' +
    '  component box { heading title "A heading"; }\n}';
  await writeFile(join(work, "components", "card.solui"), duplicate);
  await assert.rejects(loadProject(input), error => {
    const sources = { "views/home.solui": page, "components/card.solui": duplicate };
    const [first] = error.detail?.related ?? [];
    const position = error.location;
    return /Duplicate rendered ID overview/.test(error.message) && first && error.file !== first.file &&
      sources[error.file].slice(position.start, position.end) === "overview" &&
      sources[first.file].slice(first.location.start, first.location.end).includes("overview") &&
      error.detail.hint.includes("different pages");
  });
  await writeFile(join(work, "components", "card.solui"), card.replace("heading title", "bad title"));
  await assert.rejects(loadProject(input), error => error.file === "components/card.solui" && /Unknown visual element/.test(error.message));
  await writeFile(join(work, "views", "home.solui"), 'module views version=1 { include cycle file="../app.solui"; }');
  await assert.rejects(loadProject(input), /include cycle/i);
  await writeFile(input, 'app example "Modules" version=1 { include bad file="../outside.solui"; }');
  await assert.rejects(loadProject(input), /leaves the project directory/);
});

test("counts original source bytes across all included documents", async () => {
  await mkdir(".solui", { recursive: true });
  const work = await mkdtemp(join(".solui", "project-budget-"));
  const input = join(work, "app.solui");
  const comments = "# " + "文".repeat(3_600_000) + "\n";
  const names = ["intro", "reference", "notes"];
  const declarations = names.map(id => 'include ' + id + ' file="' + id + '.solui";');
  const module = id => 'module ' + id + ' version=1 {\n' + comments + '}';
  const page = 'page home "Home" { heading headline "Project"; }';
  const app = includes => 'app example "Project" version=1 { ' + includes.join(" ") + " " + page + " }";
  for (const name of names) await writeFile(join(work, name + ".solui"), module(name));
  await writeFile(input, app(declarations.slice(0, 2)));
  const result = await loadProject(input);
  assert.equal(result.documents.size, 3);
  await writeFile(input, app(declarations));
  await assert.rejects(loadProject(input), /exceeds 32 million source bytes while reading notes\.solui/);
  await writeFile(join(work, "notes.solui"), "module notes version=1 {}");
  await assert.rejects(loadProject(input, new Map([["notes.solui", module("notes")]])),
    /exceeds 32 million source bytes while reading notes\.solui/);
});
