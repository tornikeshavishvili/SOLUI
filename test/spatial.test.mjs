import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import { spatialCase } from "../benchmark/spatial-cases.mjs";
import { compile, compactSource, compareLayouts, parse, predictLayout, replaceProperty, loadProject } from "../dist/index.js";

const run = promisify(execFile);

test("compact conversion preserves all released HTML, CSS, JS and edit addresses", async () => {
  for (const file of await readdir("examples")) {
    if (!file.endsWith(".solui")) continue;
    const original = await readFile(join("examples", file), "utf8");
    const encoded = compactSource(original);
    const baseline = compile(original);
    const compact = compile(encoded);
    assert.equal(compact.html, baseline.html, file);
    assert.equal(compact.cssOverrides, baseline.cssOverrides, file);
    assert.equal(compact.js, baseline.js, file);
    assert.deepEqual(Object.keys(compact.sourceMap), Object.keys(baseline.sourceMap), file);
    assert.equal(compactSource(encoded), encoded, file);
  }
  const app = 'app demo version=1{\nstate name=Alice\naction save{\nset name=Bob\n}\npage index "One"{\ntext name bind=name\n}\n}';
  const edit = replaceProperty(app, "action/save/0", "value", "Bob", "Carol");
  assert.equal(edit.source, app.replace("=Bob", '="Carol"'));
  assert.equal(parse("state enabled=-0").props.value, -0);
  assert.throws(() => parse("state x=true value=false"), /Duplicate property value/);
});

test("an implicit form submit uses native validation without changing action buttons", () => {
  const base = 'app a version=1{state r=""; action record{set r from=name;} action clear{set r="";} ' +
    'page home "Home"{form f=record{input name "Name" required=true; button save "Save"; button cancel "Cancel" action=clear;}}}';
  const { html } = compile(base);
  assert.match(html, /data-solui="save" class="filled" type="submit"/);
  assert.match(html, /data-solui="cancel" class="filled" type="button" data-action="clear"/);
  assert.match(html, /data-solui="name" name="name" required/);
  assert.equal(compile(compactSource(base.replace('button save "Save"', 'button save "Save" submit=true'))).html, html);
  assert.throws(() => compile(base.replace('button save "Save"', 'button save "Save" submit=false')), /Unknown action/);
});

test("compact modules retain original source coordinates and compact CLI preserves an existing destination", async () => {
  const root = await mkdtemp(join(tmpdir(), "solui-spatial-"));
  try {
    const file = join(root, "app.solui");
    const module = join(root, "detail.solui");
    const compact = join(root, "compact.solui");
    await writeFile(file, 'app a version=1{\ninclude detail="detail.solui" # linked\n}');
    await writeFile(module, 'module m version=1{\npage home "Home"{\ntext notice "Notice"\n}\n}');
    const project = await loadProject(file, undefined, { spatial: true });
    assert.equal(project.app.sourceMap.notice.file, "detail.solui");
    assert.equal(project.app.sourceMap.notice.location.line, 3);
    assert.match((await run(process.execPath, ["dist/cli.js", "source", file, "notice"])).stdout, /detail\.solui/);
    await run(process.execPath, ["dist/cli.js", "compact", file, compact]);
    await assert.rejects(run(process.execPath, ["dist/cli.js", "compact", file, compact]), /EEXIST/);
    const { stdout } = await run(process.execPath, ["dist/cli.js", "plan", compact]);
    assert.equal(JSON.parse(stdout).authority, "pre-render");
    const rows = await run(process.execPath, ["dist/cli.js", "plan", compact, "--rows"]);
    assert.match(rows.stdout, /^plan home pre-render/m);
    assert.match(rows.stdout, /^box notice home text /m);
    const after = join(root, "after.json");
    await writeFile(after, JSON.stringify({ text: { notice: "A much longer label with additional copy. ".repeat(20) } }));
    const delta = await run(process.execPath, ["dist/cli.js", "plan", compact, "--after", after]);
    assert(JSON.parse(delta.stdout).comparison[0].changes.some(change => change.id === "notice"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("spatial layouts report responsive geometry and changes to overlapping boxes", () => {
  const fixture = spatialCase(2);
  const opts = { views: [{ width: 800, height: 600 }, { width: 390, height: 844 }],
    relations: [{ from: "amber", to: "teal" }] };
  const before = predictLayout(compile(fixture.source, { spatial: true }), opts);
  const patch = replaceProperty(fixture.source, "style/tealStyle", "x", fixture.base.teal[0], fixture.revised.teal[0]);
  assert.deepEqual(patch.affected, ["teal"]);
  assert.equal(patch.source, fixture.revisedSource);
  const after = predictLayout(compile(patch.source, { spatial: true }), opts);
  for (const [index, expected] of [fixture.base, fixture.phone].entries()) {
    const items = new Map(before.results[index].elements.map(([id, , , box]) => [id, box]));
    const [frameX, frameY] = items.get("frame");
    for (const [id, rect] of Object.entries(expected)) {
      const [x, y, width, height] = items.get(id);
      assert.deepEqual([+(x - frameX).toFixed(1), +(y - frameY).toFixed(1), width, height], rect, id);
    }
    assert.deepEqual(before.results[index].findings, []);
    assert(after.results[index].findings.some(([code, id, other]) => code === "overlap" && id === "teal" && other === "amber"));
  }
  assert.deepEqual(compareLayouts(before, after)[0].changes.map(({ id }) => id), ["teal"]);
  assert.equal(before.results[0].relations[0][4], fixture.base.teal[0] - fixture.base.amber[0] - fixture.base.amber[2]);
  assert.equal(before.results[0].relations[0][6], false);
  assert.equal(after.results[0].relations[0][6], true);
  const variant = replaceProperty(fixture.source, "style/coralStyle/compact", "x", fixture.phone.coral[0], 48);
  const changed = predictLayout(compile(variant.source, { spatial: true }), opts);
  assert.deepEqual(compareLayouts(before, changed).map(view => view.changes.map(change => change.id)), [[], ["coral"]]);
});

test("spatial reporting keeps private content out and marks dynamic and custom layout uncertainty", () => {
  const app = compile(`app a version=1 brand=false{
state visible=false
state name=Alice
page home "Home"{
when conditional state=visible equals=true{
text result bind=name
}
stack secret private=true{
text token "secret label"
}
}
}`, { spatial: true });
  const hidden = predictLayout(app);
  const visible = predictLayout(app, { state: { visible: true }, customCss: true });
  assert(!hidden.results[0].elements.some(([id]) => id === "result"));
  assert(!JSON.stringify(visible).includes("secret"));
  const item = visible.results[0].elements.find(([id]) => id === "result");
  assert(item[5].includes("dynamic-content"));
  assert(item[5].includes("custom-css"));
  assert.throws(() => predictLayout(app, { text: { token: "attempt" } }), /Invalid spatial text/);
});

test("inline styling uses the same layout semantics, keeps coordinates editable and rejects invalid values", () => {
  const fixture = spatialCase(2);
  const options = { views: [{ width: 800, height: 600 }] };
  const app = compile(fixture.inline, { spatial: true });
  const after = predictLayout(app, options);
  const before = predictLayout(compile(fixture.source, { spatial: true }), options);
  assert.deepEqual(after.results[0].elements.map(row => row.slice(0, 4)), before.results[0].elements.map(row => row.slice(0, 4)));
  const patch = replaceProperty(fixture.inline, "teal", "@x", fixture.base.teal[0], fixture.revised.teal[0]);
  assert.deepEqual(patch.affected, ["teal"]);
  const revised = predictLayout(compile(patch.source, { spatial: true }), options);
  assert(revised.results[0].findings.some(([code]) => code === "overlap"));
  assert.throws(() => replaceProperty(fixture.inline, "teal", "@x", fixture.base.teal[0], "invalid"), /Invalid length for x/);
});

test("spatial collection layouts use rendered row IDs and respect state-driven filters", async () => {
  const source = await readFile("examples/workboard.solui", "utf8");
  const app = compile(source, { spatial: true });
  const all = predictLayout(app);
  const filtered = predictLayout(app, { state: { query: "nonexistent" } });
  assert(all.results[0].elements.some(([id]) => id.endsWith("--item--atlas")));
  assert(!filtered.results[0].elements.some(([id]) => id.includes("--item--")));
  const table = predictLayout(app, { page: "directory", id: "roster", views: [{ width: 800, height: 600 }] });
  assert(table.results[0].elements.some(([id, kind, , , , caveats]) =>
    id === "roster--name--item--atlas" && kind === "column" && caveats.includes("native-or-interactive-layout")));
});
