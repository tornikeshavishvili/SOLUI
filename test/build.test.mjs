import test from "node:test";
import assert from "node:assert/strict";
import { get } from "node:http";
import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { compile } from "../dist/compiler.js";
import { buildFile } from "../dist/build.js";
import { serve } from "../dist/serve.js";

const example = 'app media "Gallery" version=1 { page home "Home" { heading title "Gallery"; image photo alt="Tile" src="tile.png"; } }';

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
