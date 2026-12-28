import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { chromium, firefox, webkit } from "playwright";
import { compile, parse, predictLayout, prepareBuild, publish, replaceProperty, verify } from "../dist/index.js";
import { gridCase, nestedCase, spatialCase } from "./spatial-cases.mjs";

const [output] = process.argv.slice(2);
if (!output) throw new Error("Usage: node benchmark/spatial-browser.mjs <new-report.json>");
const engines = ["chromium", "firefox", "webkit"];
const playwright = createRequire(import.meta.url)("playwright/package.json").version;
const releaseAppsOnly = process.env.SOLUI_SPATIAL_APPS_ONLY === "1";
const equivalentGrid = !releaseAppsOnly && process.env.SOLUI_SPATIAL_GRID === "1";
const equivalentNested = !releaseAppsOnly && process.env.SOLUI_SPATIAL_NESTED === "1";
const widthInSource = process.env.SOLUI_SPATIAL_SOURCE_WIDTH === "1";
const firstSeed = Number(process.env.SOLUI_SPATIAL_SEED ?? 0);
if (!Number.isInteger(firstSeed) || firstSeed < 0 || firstSeed > 26) throw new Error("Invalid spatial seed range");
const seeds = Array.from({ length: 6 }, (_, index) => firstSeed + index);
const layouts = [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 844, height: 390 },
  { width: 320, height: 800, textScale: 2 }];
const views = engines.flatMap(engine => layouts.map(view => ({ ...view, engine })));
const root = await mkdtemp(join(tmpdir(), "solui-spatial-bench-"));
const cases = [];

function checkRelations(elements, actual) {
  const checks = {
    horizontalOrder: { total: 0, matched: 0 },
    verticalOrder: { total: 0, matched: 0 },
    overlap: { total: 0, expected: 0, found: 0, falseAlarms: 0 },
    containment: { total: 0, expected: 0, found: 0, falseAlarms: 0 },
  };
  const approximate = 0.1;
  const order = (a, b, axis) => {
    const delta = a[axis] - b[axis];
    return Math.abs(delta) <= approximate * Math.min(a[axis + 2], b[axis + 2]) ? 0 : Math.sign(delta);
  };
  const area = ([, , w, h]) => w * h;
  const intersection = ([x, y, w, h], [bx, by, bw, bh]) =>
    Math.max(0, Math.min(x + w, bx + bw) - Math.max(x, bx)) *
    Math.max(0, Math.min(y + h, by + bh) - Math.max(y, by));
  const intersects = (a, b) => intersection(a, b) > approximate * Math.min(area(a), area(b));
  const inside = (child, parent) => intersection(child, parent) >= (1 - approximate) * area(child);
  function tally(metric, expected, predicted) {
    metric.total++;
    if (expected) {
      metric.expected++;
      if (predicted) metric.found++;
    } else if (predicted) metric.falseAlarms++;
  }

  const predictedBoxes = new Map(elements.map(([id, , , box]) => [id, box]));
  const byParent = new Map();
  for (const [id, , parent, predicted] of elements) {
    const observed = actual.get(id);
    if (!parent || !observed || observed[2] <= 0 || observed[3] <= 0) continue;
    const siblings = byParent.get(parent) ?? [];
    for (const sibling of siblings) {
      for (const [axis, metric] of [checks.horizontalOrder, checks.verticalOrder].entries()) {
        metric.total++;
        if (order(observed, sibling.observed, axis) === order(predicted, sibling.predicted, axis)) metric.matched++;
      }
      tally(checks.overlap, intersects(observed, sibling.observed), intersects(predicted, sibling.predicted));
    }
    siblings.push({ observed, predicted });
    byParent.set(parent, siblings);
    const parentObserved = actual.get(parent);
    const parentPredicted = predictedBoxes.get(parent);
    if (parentObserved && parentPredicted) tally(checks.containment, inside(observed, parentObserved), inside(predicted, parentPredicted));
  }
  return checks;
}

function relationsAgree(relations) {
  return relations.horizontalOrder.matched === relations.horizontalOrder.total &&
    relations.verticalOrder.matched === relations.verticalOrder.total &&
    [relations.overlap, relations.containment].every(metric => metric.expected === metric.found && !metric.falseAlarms);
}

function measure(before, actual, expected, revised, clipping) {
  const actualBoxes = new Map(actual.elements.map(({ id, box }) => [id, box]));
  const observed = new Set();
  const byId = Object.create(null);
  const frame = actualBoxes.get("frame");
  const missing = [];
  for (const [id, , parent, predicted, , caveats] of before.elements) {
    const result = actualBoxes.get(id);
    if (!result) {
      missing.push(id);
      continue;
    }
    observed.add(id);
    const maxError = Math.max(...result.map((value, i) => Math.abs(value - predicted[i])));
    const viewportDrift = Math.max(...result.map((value, i) =>
      Math.abs(value - predicted[i]) / (i % 2 ? actual.view.height : actual.view.width)));
    byId[id] = { parent, predicted, result, maxError: Number(maxError.toFixed(2)), viewportDrift, caveats };
    if (frame && expected && expected[id]) {
      const local = [result[0] - frame[0], result[1] - frame[1], result[2], result[3]];
      byId[id].oracle = expected[id];
      byId[id].oracleWithin1px = local.every((value, i) => Math.abs(value - expected[id][i]) <= 1);
    }
  }
  const defects = actual.diagnostics.filter(({ code }) => /overlap|clipping|overflow/.test(code));
  const amber = actualBoxes.get("amber");
  const teal = actualBoxes.get("teal");
  const intersection = Boolean(amber && teal &&
    Math.min(amber[0] + amber[2], teal[0] + teal[2]) - Math.max(amber[0], teal[0]) > 1 &&
    Math.min(amber[1] + amber[3], teal[1] + teal[3]) - Math.max(amber[1], teal[1]) > 1);
  const coral = actualBoxes.get("coral");
  const clipped = Boolean(coral && frame && coral[0] + coral[2] > frame[0] + frame[2] + 1);
  return { view: actual.view, byId, absentInBrowser: missing, absentInPlan: [...actualBoxes.keys()].filter(id => !observed.has(id)),
    layoutRelations: checkRelations(before.elements, actualBoxes),
    ...(expected && { missingOracle: Object.keys(expected).filter(id => !frame || !Object.hasOwn(byId, id)) }),
    findings: before.findings, defects, ...(revised !== undefined && {
      overlapExpected: revised,
      overlapPredicted: before.findings.some(([code, id, other]) => code === "overlap" && id === "teal" && other === "amber"),
      overlapRendered: intersection,
    }), ...(clipping && { clippingPredicted: before.findings.some(([code, id]) => code === "clipping" && id === "coral"),
      clippingRendered: clipped, clippingDiagnostic: defects.some(({ code, id }) => code === "horizontal-clipping" && id === "frame") }),
  };
}

async function execute(name, source, options, oracle, revised, clipping) {
  const start = performance.now();
  const app = compile(source, { spatial: true });
  const prediction = predictLayout(app, { views: layouts, limit: 200, customCss: Boolean(options.css), host: Boolean(options.host) });
  const predictionMs = performance.now() - start;
  const build = await prepareBuild(source, options, app);
  const directory = join(root, name);
  await publish(directory, build);
  const browserStart = performance.now();
  const report = await verify(directory, views, [], { limit: 200 });
  const browserMs = performance.now() - browserStart;
  const measured = report.results.map((result, index) => measure(prediction.results[index % layouts.length], result,
    oracle?.(result.view), revised, clipping));
  cases.push({ name, predictionMs, browserMs, sourceSha256: createHash("sha256").update(source).digest("hex"), build: report.build, measured });
  return measured;
}

async function verifyWidthMigration(source, stylesheet, original) {
  const css = await readFile(stylesheet, "utf8");
  const declarations = [...css.matchAll(/^[ \t]*--max-content:[ \t]*([^;\r\n]+);[ \t]*$/gm)];
  if (declarations.length !== 1) throw new Error("The Workboard fixture must have one explicit content cap");
  const [declaration] = declarations;
  const cap = declaration[1].trim();
  const migrated = replaceProperty(source, "app/" + parse(source).id, "maxWidth", null, cap).source;
  const cssFile = join(root, "workboard-migrated.css");
  await writeFile(cssFile, css.slice(0, declaration.index) + css.slice(declaration.index + declaration[0].length));
  const revised = await execute("workboard-source-width", migrated, { css: cssFile });
  const samples = revised.map((view, index) => {
    const baseline = original[index];
    const ids = new Set([...Object.keys(view.byId), ...Object.keys(baseline.byId)]);
    const unmatched = [...ids].filter(id => !baseline.byId[id] || !view.byId[id]);
    const prior = Object.entries(baseline.byId).map(([id, box]) => [id, "", box.parent, box.result]);
    const rendered = new Map(Object.entries(view.byId).map(([id, box]) => [id, box.result]));
    const relations = checkRelations(prior, rendered);
    const largestViewportDrift = Math.max(0, ...[...ids].flatMap(id => {
      const old = baseline.byId[id]?.result;
      const current = rendered.get(id);
      return old && current ? old.map((value, axis) => Math.abs(value - current[axis]) /
        (axis % 2 ? view.view.height : view.view.width)) : [];
    }));
    return { view: view.view, boxes: ids.size, unmatched, relations, largestViewportDrift };
  });
  return { cap, samples };
}

async function verifyNative(fixtures) {
  const results = [];
  for (const [engine, browserType] of Object.entries({ chromium, firefox, webkit })) {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      for (const { seed, fixture, markup, oracleFor } of fixtures) {
        for (const { width, height } of layouts) {
          await page.setViewportSize({ width, height });
          await page.setContent(markup);
          const oracle = oracleFor(width);
          const boxes = await page.evaluate(ids => {
            const frame = document.querySelector("#frame").getBoundingClientRect();
            return Object.fromEntries(ids.map(id => {
              const { x, y, width, height } = document.getElementById(id).getBoundingClientRect();
              return [id, [x - frame.x, y - frame.y, width, height]];
            }));
          }, Object.keys(oracle));
          const maxError = Math.max(...Object.entries(boxes).flatMap(([id, box]) =>
            box.map((value, index) => Math.abs(value - oracle[id][index]))));
          const elements = Object.entries(oracle).map(([id, box]) => [id, "", id === "frame" ? null : "frame", box]);
          const relations = checkRelations(elements, new Map(Object.entries(boxes)));
          results.push({ engine, browser: browser.version(), ...(fixture && { fixture }), seed, width, height, boxes, oracle, maxError,
            relations, passed: relationsAgree(relations) });
        }
      }
    } finally {
      await browser.close();
    }
  }
  return results;
}

try {
  for (const seed of releaseAppsOnly ? [] : firstSeed ? seeds : seeds.slice(0, 3)) {
    const fixture = spatialCase(seed);
    await execute("geometry-" + seed, fixture.source, {}, view => view.width < 600 ? fixture.phone : fixture.base, false);
    await execute("revision-" + seed, fixture.revisedSource, {}, view => ({
      ...fixture.revised, ...(view.width < 600 ? { frame: fixture.phone.frame, coral: fixture.phone.coral } : {}),
    }), true);
    await execute("inline-" + seed, fixture.inline, {}, () => fixture.base, false);
  }
  for (const rtl of releaseAppsOnly ? [] : [false, true]) {
    const fixture = gridCase(rtl);
    await execute(rtl ? "grid-rtl" : "grid-ltr", fixture.source, {}, view => view.width < 600 ? fixture.phone : fixture.wide, false);
  }
  if (equivalentGrid) {
    for (const seed of seeds) {
      const fixture = gridCase(seed % 2 === 1, seed);
      await execute("matched-grid-" + seed, fixture.source, {}, view => view.width < 600 ? fixture.phone : fixture.wide, false);
    }
  }
  const nested = equivalentNested ? seeds.map(seed => ({ seed, ...nestedCase(seed) })) : [];
  for (const fixture of nested) {
    const { seed } = fixture;
    await execute("nested-" + seed, fixture.source, {}, () => fixture.boxes);
  }
  if (!releaseAppsOnly) {
    const fixture = spatialCase();
    const clipped = fixture.inline.replace("@x=156", "@x=224");
    await execute("clipping", clipped, {}, () => ({ ...fixture.base, coral: [224, 88, 44, 34] }), false, true);
  }
  let widthMigration;
  for (const name of ["appointment", "workboard", "availability", "directory"]) {
    const options = name === "workboard" ? { css: "examples/workboard.brand.css" } :
      name === "availability" || name === "directory" ? { host: "examples/" + name + ".host.js" } : {};
    const source = await readFile("examples/" + name + ".solui", "utf8");
    const measured = await execute(name, source, options);
    if (widthInSource && name === "workboard") widthMigration = await verifyWidthMigration(source, options.css, measured);
  }
  const summary = cases.map(({ name, measured, predictionMs, browserMs }) => {
    const boxes = measured.flatMap(view => Object.values(view.byId));
    const exact = boxes.filter(box => !box.caveats.length);
    const oracle = boxes.filter(box => box.oracle);
    const layoutRelations = Object.fromEntries(Object.entries(measured[0].layoutRelations).map(([relation, totals]) =>
      [relation, Object.fromEntries(Object.keys(totals).map(key =>
        [key, measured.reduce((sum, view) => sum + view.layoutRelations[relation][key], 0)]))]));
    return { name, predictionMs, browserMs, matched: boxes.length, within2px: boxes.filter(box => box.maxError <= 2).length,
      modeled: exact.length, modeledWithin2px: exact.filter(box => box.maxError <= 2).length,
      oracleBoxes: oracle.length + measured.reduce((sum, view) => sum + (view.missingOracle?.length ?? 0), 0),
      oracleObserved: oracle.length,
      oracleWithin1px: oracle.filter(box => box.oracleWithin1px).length,
      oracleModeled: oracle.filter(box => !box.caveats.length).length,
      overlapChecks: measured.filter(view => view.overlapExpected !== undefined).length,
      overlapCorrect: measured.filter(view => view.overlapExpected !== undefined &&
        view.overlapExpected === view.overlapPredicted && view.overlapExpected === view.overlapRendered).length,
      clippingChecks: measured.filter(view => view.clippingPredicted !== undefined).length,
      clippingCorrect: measured.filter(view => view.clippingPredicted && view.clippingRendered && view.clippingDiagnostic).length,
      missingInPlan: measured.reduce((sum, view) => sum + view.absentInPlan.length, 0),
      missingInBrowser: measured.reduce((sum, view) => sum + view.absentInBrowser.length, 0), layoutRelations };
  });
  const modeledByEngine = engines.map(engine => {
    const boxes = cases.flatMap(({ measured }) => measured.filter(result => result.view.engine === engine)
      .flatMap(result => Object.values(result.byId).filter(box => !box.caveats.length)));
    return { engine, boxes: boxes.length, within2px: boxes.filter(box => box.maxError <= 2).length };
  });
  const nativeGrid = equivalentGrid ? await verifyNative(seeds.map(seed => {
    const { html, phone, wide } = gridCase(seed % 2 === 1, seed);
    return { seed, markup: html, oracleFor: width => width < 600 ? phone : wide };
  })) : [];
  const nativeSvg = equivalentNested ? await verifyNative([
    ...seeds.map(seed => {
      const { svg, base } = spatialCase(seed);
      return { seed, fixture: "static", markup: svg, oracleFor: () => base };
    }),
    ...nested.map(({ seed, svg, boxes }) => ({ seed, fixture: "nested", markup: svg, oracleFor: () => boxes })),
  ]) : [];
  const result = { protocol: "spatial-browser-v7", scope: releaseAppsOnly ? "release-apps" : "full",
    node: process.version, platform: process.platform, playwright, firstSeed, layouts, engines,
    modeledByEngine, summary, cases,
    ...(nativeGrid.length && { nativeGrid }), ...(nativeSvg.length && { nativeSvg }), ...(widthMigration && { widthMigration }) };
  await writeFile(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(summary));
  if (summary.some(row => row.oracleBoxes !== row.oracleObserved || row.overlapChecks !== row.overlapCorrect ||
    row.clippingChecks !== row.clippingCorrect) ||
    nativeGrid.some(view => !view.passed) || nativeSvg.some(view => !view.passed) ||
    widthMigration?.samples.some(view => view.unmatched.length || !relationsAgree(view.relations))) process.exitCode = 1;
} finally {
  await rm(root, { recursive: true, force: true });
}
