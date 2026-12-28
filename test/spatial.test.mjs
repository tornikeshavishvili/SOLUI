import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { test } from "node:test";
import { nestedCase, spatialCase } from "../benchmark/spatial-cases.mjs";
import { compile, compactSource, compareLayouts, formatLayoutRows, parse, predictLayout, removeRedundantAssignment, replaceProperty, loadProject } from "../dist/index.js";

const run = promisify(execFile);

test("app width caps share one compiled and projected value and support edits by app ID", () => {
  const source = 'app layout version=1 brand=false { page home "Home" { stack content @height=40; } }';
  const view = { width: 1000, height: 800, textScale: 1.5 };
  const caps = [[480, "480px", 480], ["24rem", "24rem", 576], ["24em", "24em", 576],
    ["60%", "60%", 600], ["50vw", "50vw", 500], ["50vh", "50vh", 400]];
  const initial = compile(source, { spatial: true });
  assert.doesNotMatch(initial.cssOverrides, /--max-content/);
  for (const [value, cssValue, width] of caps) {
    const edit = replaceProperty(source, "app/layout", "maxWidth", null, value);
    assert.deepEqual(edit.affected, ["home", "content"]);
    const compiled = compile(edit.source, { spatial: true });
    assert(compiled.cssOverrides.includes(":root{--max-content:" + cssValue + "}"));
    const box = predictLayout(compiled, { views: [view] }).results[0].elements[0][3];
    assert.deepEqual(box.slice(0, 3), [(view.width - width) / 2, 0, width]);
    const restored = compile(replaceProperty(edit.source, "app/layout", "maxWidth", value, null).source);
    assert.equal(restored.cssOverrides, initial.cssOverrides);
    assert.equal(restored.html, initial.html);
  }
  for (const invalid of ['"-1rem"', 'true', '"max-content"', '"1px; color:red"']) {
    assert.throws(() => compile(source.replace("brand=false", "brand=false maxWidth=" + invalid)), /Invalid length for app maxWidth/);
  }
});

test("plan previews a guarded batch across modules with the same geometry as a candidate project", async () => {
  const work = await mkdtemp(join(tmpdir(), "solui-preview-edits-"));
  try {
    const entry = join(work, "app.solui");
    const layout = join(work, "layout.solui");
    const styles = join(work, "styles.solui");
    const changes = join(work, "changes.json");
    const options = join(work, "options.json");
    const entrySource = 'app preview version=1 brand=false{\ninclude layout="layout.solui"\ninclude styles="styles.solui"\n}';
    const layoutSource = 'module layout version=1{\npage home "Home"{\nstack frame style=surface{\n' +
      'stack marker @position=absolute @x=24 @y=32 @width=18 @height=24\n}\n}\n}';
    const styleSource = "module styles version=1{\nstyle surface position=relative width=200 height=80\n}";
    const edits = [
      { id: "marker", property: "@x", expected: 24, value: 40 },
      { id: "style/surface", property: "width", expected: 200, value: 240 },
      { id: "style/surface", property: "bg", expected: null, value: "#305570" },
    ];
    await Promise.all([
      writeFile(entry, entrySource), writeFile(layout, layoutSource), writeFile(styles, styleSource),
      writeFile(changes, JSON.stringify({ changes: edits })),
      writeFile(options, JSON.stringify({ id: "frame", origin: "frame", views: [{ width: 430, height: 800 }] })),
    ]);
    const cli = ["dist/cli.js", "plan", entry, options];
    const output = JSON.parse((await run(process.execPath, [...cli, "--changes", changes])).stdout);
    assert.equal(output.authority, "pre-render");
    assert.deepEqual(output.editedFiles, ["layout.solui", "styles.solui"]);
    const byId = new Map(output.comparison[0].changes.map(change => [change.id, change]));
    assert.deepEqual(byId.get("marker").before[2], [24, 32, 18, 24]);
    assert.deepEqual(byId.get("marker").after[2], [40, 32, 18, 24]);
    assert.deepEqual(byId.get("frame").after[2], [0, 0, 240, 80]);
    assert.equal(byId.get("frame").after[5].bg, "#305570");
    assert.deepEqual(await Promise.all([entry, layout, styles].map(path => readFile(path, "utf8"))),
      [entrySource, layoutSource, styleSource]);

    const candidate = join(work, "candidate.solui");
    await Promise.all([
      writeFile(candidate, entrySource.replace('"layout.solui"', '"candidate-layout.solui"').replace('"styles.solui"', '"candidate-styles.solui"')),
      writeFile(join(work, "candidate-layout.solui"), layoutSource.replace("@x=24", "@x=40")),
      writeFile(join(work, "candidate-styles.solui"), styleSource.replace("width=200 height=80", 'width=240 height=80 bg="#305570"')),
    ]);
    const reference = JSON.parse((await run(process.execPath, [...cli, "--against", candidate])).stdout);
    assert.deepEqual(reference.comparison, output.comparison);
    await assert.rejects(run(process.execPath, [...cli, "--changes", changes, "--against", candidate]), /Choose --against or --changes/);
    await writeFile(changes, JSON.stringify({ changes: [{ ...edits[0], expected: 25 }] }));
    await assert.rejects(run(process.execPath, [...cli, "--changes", changes]), /changed since inspection/);
    await writeFile(options, JSON.stringify({ id: "marker", origin: "frame", views: [{ width: 430, height: 800 }] }));
    await writeFile(changes, JSON.stringify({ changes: [{ id: "marker", op: "declaration",
      expected: "stack marker @position=absolute @x=24 @y=32 @width=18 @height=24", value: null }] }));
    const removed = JSON.parse((await run(process.execPath, [...cli, "--changes", changes])).stdout);
    assert.equal(removed.comparison[0].changes[0].id, "marker");
    assert.equal(removed.comparison[0].changes[0].after, null);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("projects nested geometry relative to a public origin across viewports and pagination", () => {
  const views = [{ width: 360, height: 800 }, { width: 1200, height: 600 }];
  for (const seed of [0, 1, 3, 5]) {
    const { source, boxes } = nestedCase(seed);
    const app = compile(source, { spatial: true });
    const frame = predictLayout(app, { id: "frame", origin: "frame", views });
    assert.match(formatLayoutRows(frame), /^origin frame$/m);
    for (const view of frame.results) {
      assert(view.originAvailable);
      assert.deepEqual(Object.fromEntries(view.elements.map(([id, , , xywh]) => [id, xywh])), boxes);
    }
    const offset = predictLayout(app, { id: "frame", origin: "panel", views, offset: 2, limit: 1 });
    assert.equal(offset.results[0].elements[0][0], "marker");
    assert.deepEqual(offset.results[0].elements[0][3], [
      boxes.marker[0] - boxes.panel[0], boxes.marker[1] - boxes.panel[1], ...boxes.marker.slice(2),
    ]);
    assert.throws(() => compareLayouts(frame, offset), /coordinate origins/);
    const hidden = compile(source.replace("stack panel ", "stack panel @display=none "), { spatial: true });
    const after = predictLayout(hidden, { id: "frame", origin: "panel", views, offset: 2, limit: 1 });
    assert.match(formatLayoutRows(after), /^origin unavailable$/m);
    assert.deepEqual(after.results.map(result => result.elements), [[], []]);
    assert.equal(compareLayouts(offset, after)[0].changes[0].after, "unobserved");
    const absent = predictLayout(app, { origin: "removed", views });
    assert(absent.results.every(result => !result.originAvailable && result.elements.length === 0));
  }
});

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

test("compact encoding puts supported metadata ahead of mixed ordinary and visual properties", () => {
  const source = `app geometry version=1{
state name value=""
action save{
set name from=answer
go second
}
page index "Home"{
link next "Second" @padding=4 to=second @inlinePadding=8
form details action=save{
input answer "Answer"
button done "Save" submit=true
}
}
page second "Details"{
text output bind=name
}
}`;
  const compact = compactSource(source);
  assert.match(compact, /link next=second "Second" @padding=4 @inlinePadding=8/);
  const original = compile(source);
  const result = compile(compact);
  assert.equal(original.html, result.html);
  assert.equal(original.cssOverrides, result.cssOverrides);
  assert.equal(original.js, result.js);
});

test("redundant assignments have an exact removal across declaration forms", () => {
  const declarations = [
    ['link goto=home "Home" to="home"', 'to="home"'],
    ['state show=true value=true', "value=true"],
    ['state budget=12 value=12.0', "value=12.0"],
    ['text note "Notice" label="Notice"', 'label="Notice"'],
    ['text note label="Notice" "Notice"', '"Notice"'],
    ['style surface @width=120 @width=1.2e2', "@width=1.2e2"],
    ['text note label="Notice" label="Notice"', 'label="Notice"'],
  ];
  for (const [declaration, extra] of declarations) {
    const input = declaration + " # keep";
    const fixed = removeRedundantAssignment(input);
    const start = declaration.lastIndexOf(extra);
    assert.equal(fixed.removed.expected, extra);
    assert.equal(fixed.source, input.slice(0, start) + input.slice(start + extra.length));
    assert.equal(removeRedundantAssignment(fixed.source), undefined);
  }
  for (const input of ['state enabled=true value=false', 'link a=one to=two', 'state threshold=-0 value=0',
    'text note label="Notice" "Other notice"']) {
    assert.throws(() => removeRedundantAssignment(input), error =>
      Boolean(error.detail.related.length && !error.detail.redundantAssignment));
  }
  assert.throws(() => removeRedundantAssignment('state a=1 value # keep\n= 1'), /Duplicate property/);
  assert.equal(parse(removeRedundantAssignment('state a=1 value\n=\n 1').source).props.value, 1);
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
    const duplicate = join(root, "duplicate.solui");
    await writeFile(duplicate, 'app draft version=1{\npage index "Home" title="Home" {}\n}');
    const fixed = join(root, "fixed.solui");
    await run(process.execPath, ["dist/cli.js", "fix-syntax", duplicate, fixed]);
    assert.match((await loadProject(fixed)).app.html, /<title>Home<\/title>/);
    await assert.rejects(run(process.execPath, ["dist/cli.js", "fix-syntax", duplicate, fixed]), /EEXIST/);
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

test("opt-in visual copy and font estimates preserve privacy and compact defaults", () => {
  const long = "a".repeat(119) + "🟢" + "b";
  const app = compile(`app a version=1 brand=false{
state name=Alice
page home "Home"{
heading headline "Course schedule" @size=26 @textAlign=center
text long "${long}"
text result bind=name
stack secret private=true{
text token "secret label"
}
}
}`, { spatial: true });
  const defaults = predictLayout(app);
  assert(!JSON.stringify(defaults).includes("Course schedule"));
  const detailed = predictLayout(app, { includeText: true });
  const first = detailed.results[0].elements;
  assert.deepEqual(first.find(([id]) => id === "headline")[6],
    { size: 26, textAlign: "center", fontPx: 26, label: "Course schedule" });
  assert.equal(first.find(([id]) => id === "long")[6].label, "a".repeat(119) + "🟢");
  assert.equal(first.find(([id]) => id === "long")[6].labelTruncated, true);
  assert(!JSON.stringify(detailed).includes("Alice"));
  assert(!JSON.stringify(detailed).includes("secret"));
  assert.match(formatLayoutRows(detailed), /fontPx=26 label="Course schedule"/);
});

test("compact default headings keep their responsive size at different text scales", () => {
  const app = compile('app a version=1 brand=false { page home "Home" { heading title "Book an appointment"; } }', { spatial: true });
  const views = [
    { width: 320, height: 800 }, { width: 320, height: 800, textScale: 2 },
    { width: 844, height: 390 }, { width: 844, height: 390, textScale: 2 },
  ];
  const report = predictLayout(app, { views, includeText: true });
  assert.deepEqual(report.results.map(result =>
    result.elements.find(([id]) => id === "title")[6].fontPx), [24, 48, 32, 64]);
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

test("collection snapshots use the runtime row contract across all routes", () => {
  const app = compile(`app test version=1 brand=false{
collection contacts{
item old name="Old" category="Archive"
}
page home "Contacts"{
repeat cardList=contacts{
text entry field=name
}
}
page detail "Categories"{
table categories=contacts "Categories"{
column category "Category"
}
}
}`, { spatial: true });
  const collections = { contacts: [{ key: "new", fields: { name: "New", category: "Current" } }] };
  assert(predictLayout(app, { collections }).results[0].elements.some(([id]) => id.endsWith("--item--new")));
  assert(!predictLayout(app, { collections }).results[0].elements.some(([id]) => id.endsWith("--item--old")));
  assert(predictLayout(app).results[0].elements.some(([id]) => id.endsWith("--item--old")));
  assert.throws(() => predictLayout(app, { collections: { invalid: [] } }), /Unknown collection invalid/);
  assert.throws(() => predictLayout(app, { collections: { contacts: [{ key: "new", fields: { name: "Missing" } }] } }),
    /Missing field contacts\.category/);
  assert.throws(() => predictLayout(app, { collections: { contacts: [...collections.contacts, ...collections.contacts] } }),
    /Invalid or duplicate key/);
  const rows = [collections.contacts[0], { key: "older", fields: { name: "Older", category: "Archive" } }];
  const first = predictLayout(app, { id: "cardList", offset: 1, limit: 1, collections: { contacts: rows } });
  const second = predictLayout(app, { id: "cardList", offset: 1, limit: 1, collections: { contacts: rows.toReversed() } });
  const comparison = compareLayouts(first, second)[0];
  assert.equal(comparison.truncated, true);
  assert.equal(comparison.changes.find(change => change.id.endsWith("--item--new")).after, "unobserved");
});

test("padding cascades in declaration order through named, breakpoint and inline styles", () => {
  const app = compile(`app layout version=1 brand=false{
style spacing padding=10 inlinePadding=15{
at compact padding=20
at medium blockPadding=30
}
page home "Layout"{
stack panel style=spacing @inlinePadding=5{
stack child @height=40
}
}
}`, { spatial: true });
  const sizes = [390, 720, 1000];
  const plan = predictLayout(app, { views: sizes.map(width => ({ width, height: 600 })),
    relations: [{ from: "panel", to: "child" }] });
  assert.deepEqual(plan.results.map(view => view.relations[0].slice(2, 4)), [[5, 20], [5, 30], [5, 10]]);
});
