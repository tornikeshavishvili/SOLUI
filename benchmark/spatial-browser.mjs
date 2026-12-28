import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { chromium, firefox, webkit } from "playwright";
import { compile, predictLayout, prepareBuild, publish, verify } from "../dist/index.js";
import { gridCase, nestedCase, spatialCase } from "./spatial-cases.mjs";

const [output] = process.argv.slice(2);
if (!output) throw new Error("Usage: node benchmark/spatial-browser.mjs <new-report.json>");
const engines = ["chromium", "firefox", "webkit"];
const playwright = createRequire(import.meta.url)("playwright/package.json").version;
const equivalentGrid = process.env.SOLUI_SPATIAL_GRID === "1";
const equivalentNested = process.env.SOLUI_SPATIAL_NESTED === "1";
const firstSeed = Number(process.env.SOLUI_SPATIAL_SEED ?? 0);
if (!Number.isInteger(firstSeed) || firstSeed < 0 || firstSeed > 26) throw new Error("Invalid spatial seed range");
const seeds = Array.from({ length: 6 }, (_, index) => firstSeed + index);
const layouts = [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 844, height: 390 },
  { width: 320, height: 800, textScale: 2 }];
const views = engines.flatMap(engine => layouts.map(view => ({ ...view, engine })));
const root = await mkdtemp(join(tmpdir(), "solui-spatial-bench-"));
const cases = [];

function measure(before, actual, expected, revised, clipping) {
  const actualBoxes = new Map(actual.elements.map(({ id, box }) => [id, box]));
  const observed = new Set();
  const byId = Object.create(null);
  const frame = actualBoxes.get("frame");
  const missing = [];
  for (const [id, , , predicted, , caveats] of before.elements) {
    const result = actualBoxes.get(id);
    if (!result) {
      missing.push(id);
      continue;
    }
    observed.add(id);
    const maxError = Math.max(...result.map((value, i) => Math.abs(value - predicted[i])));
    byId[id] = { predicted, result, maxError: Number(maxError.toFixed(2)), caveats };
    if (frame && expected && expected[id]) {
      const local = [result[0] - frame[0], result[1] - frame[1], result[2], result[3]];
      byId[id].oracle = expected[id];
      byId[id].oraclePass = local.every((value, i) => Math.abs(value - expected[id][i]) <= 1);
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
}

async function verifyNative(fixtures) {
  const results = [];
  for (const [engine, browserType] of Object.entries({ chromium, firefox, webkit })) {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage();
      for (const { seed, markup, oracleFor } of fixtures) {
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
          results.push({ engine, browser: browser.version(), seed, width, height, boxes, oracle, maxError, passed: maxError < .2 });
        }
      }
    } finally {
      await browser.close();
    }
  }
  return results;
}

try {
  for (const seed of firstSeed ? seeds : seeds.slice(0, 3)) {
    const fixture = spatialCase(seed);
    await execute("geometry-" + seed, fixture.source, {}, view => view.width < 600 ? fixture.phone : fixture.base, false);
    await execute("revision-" + seed, fixture.revisedSource, {}, view => ({
      ...fixture.revised, ...(view.width < 600 ? { frame: fixture.phone.frame, coral: fixture.phone.coral } : {}),
    }), true);
    await execute("inline-" + seed, fixture.inline, {}, () => fixture.base, false);
  }
  for (const rtl of [false, true]) {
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
  const fixture = spatialCase();
  const clipped = fixture.inline.replace("@x=156", "@x=224");
  await execute("clipping", clipped, {}, () => ({ ...fixture.base, coral: [224, 88, 44, 34] }), false, true);
  for (const name of ["appointment", "workboard", "availability", "directory"]) {
    const options = name === "workboard" ? { css: "examples/workboard.brand.css" } :
      name === "availability" || name === "directory" ? { host: "examples/" + name + ".host.js" } : {};
    await execute(name, await readFile("examples/" + name + ".solui", "utf8"), options);
  }
  const summary = cases.map(({ name, measured, predictionMs, browserMs }) => {
    const boxes = measured.flatMap(view => Object.values(view.byId));
    const exact = boxes.filter(box => !box.caveats.length);
    const oracle = boxes.filter(box => box.oracle);
    return { name, predictionMs, browserMs, matched: boxes.length, within2px: boxes.filter(box => box.maxError <= 2).length,
      modeled: exact.length, modeledWithin2px: exact.filter(box => box.maxError <= 2).length,
      oracleBoxes: oracle.length + measured.reduce((sum, view) => sum + (view.missingOracle?.length ?? 0), 0),
      oraclePassed: oracle.filter(box => box.oraclePass).length,
      oracleModeled: oracle.filter(box => !box.caveats.length).length,
      overlapChecks: measured.filter(view => view.overlapExpected !== undefined).length,
      overlapCorrect: measured.filter(view => view.overlapExpected !== undefined &&
        view.overlapExpected === view.overlapPredicted && view.overlapExpected === view.overlapRendered).length,
      clippingChecks: measured.filter(view => view.clippingPredicted !== undefined).length,
      clippingCorrect: measured.filter(view => view.clippingPredicted && view.clippingRendered && view.clippingDiagnostic).length,
      missingInPlan: measured.reduce((sum, view) => sum + view.absentInPlan.length, 0),
      missingInBrowser: measured.reduce((sum, view) => sum + view.absentInBrowser.length, 0) };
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
  const nativeSvg = equivalentNested ? await verifyNative(nested.map(({ seed, svg, boxes }) =>
    ({ seed, markup: svg, oracleFor: () => boxes }))) : [];
  const result = { protocol: equivalentNested ? "spatial-browser-v5" : "spatial-browser-v4",
    node: process.version, platform: process.platform, playwright, firstSeed, layouts, engines,
    modeledByEngine, summary, cases,
    ...(nativeGrid.length && { nativeGrid }), ...(nativeSvg.length && { nativeSvg }) };
  await writeFile(output, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(summary));
  if (summary.some(row => row.oracleBoxes !== row.oraclePassed || row.overlapChecks !== row.overlapCorrect ||
    row.clippingChecks !== row.clippingCorrect || row.oracleBoxes && row.oracleModeled / row.oracleBoxes < .95) ||
    nativeGrid.some(view => !view.passed) || nativeSvg.some(view => !view.passed) ||
    modeledByEngine.some(result => !result.boxes || result.within2px / result.boxes < .95)) process.exitCode = 1;
} finally {
  await rm(root, { recursive: true, force: true });
}
