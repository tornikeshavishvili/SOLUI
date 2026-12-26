import { mkdir, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { prepareBuild, publish } from "../dist/build.js";
import { serve } from "../dist/serve.js";

const sizes = process.argv.slice(2).map(Number);
if (!sizes.length) sizes.push(200, 1000, 5000);
if (sizes.some(size => !Number.isSafeInteger(size) || size < 1 || size > 10000)) {
  throw new Error("Catalogue sizes must be integers from 1 to 10000");
}
const engines = { chromium, firefox, webkit };
const engine = process.env.SOLUI_BENCH_ENGINE ?? "chromium";
if (!Object.hasOwn(engines, engine)) throw new Error("SOLUI_BENCH_ENGINE must be chromium, firefox or webkit");

function statistics(samples) {
  const values = [...samples].sort((a, b) => a - b);
  const percentile = fraction => Math.round(values[Math.ceil(fraction * values.length) - 1] * 100) / 100;
  return { samples: values.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

await mkdir(".solui", { recursive: true });
const folder = await mkdtemp(join(".solui", "runtime-"));
const browser = await engines[engine].launch();
const results = [];
try {
  for (const count of sizes) {
    const rows = Array.from({ length: count }, (_, index) => 'item row' + index + ' name="Item ' + index + '";').join("\n");
    const description = 'app demo "Catalogue" version=1 { collection entries { ' + rows +
      ' } page home "Catalogue" { heading title "Catalogue"; table records "Records" collection=entries sort=name { column name "Name"; } } }';
    const output = join(folder, String(count));
    const compileTimes = [];
    let build;
    for (let repetition = 0; repetition < 10; repetition++) {
      const start = performance.now();
      build = await prepareBuild(description, {});
      compileTimes.push(performance.now() - start);
    }
    await publish(output, build);
    const { server, url } = await serve(output);
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        const page = await context.newPage();
        const loadTimes = [];
        for (let repetition = 0; repetition < 10; repetition++) {
          const start = performance.now();
          await page.goto(url);
          await page.locator('[data-key="row' + (count - 1) + '"]').waitFor({ state: "attached" });
          loadTimes.push(performance.now() - start);
        }
        const updates = await page.evaluate(size => {
          const key = "row" + (size - 1);
          const selector = '[data-key="' + key + '"]';
          const node = document.querySelector(selector);
          const items = window.solui.rows("entries");
          const times = [];
          for (let iteration = 0; iteration < 25; iteration++) {
            items[size - 1].fields.name = "Updated " + iteration;
            const start = performance.now();
            window.solui.replace("entries", items);
            times.push(performance.now() - start);
            if (document.querySelector(selector) !== node || node.textContent !== "Updated " + iteration) {
              throw new Error("Catalogue update did not preserve row identity or show the new value");
            }
          }
          return times;
        }, count);
        results.push({
          rows: count,
          compile: statistics(compileTimes),
          load: statistics(loadTimes),
          update: statistics(updates),
          appBytes: ["index.html", "app.css", "app.js", "roboto.woff2"].reduce((total, name) => total + build.files.get(name).byteLength, 0),
        });
      } finally {
        await context.close();
      }
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  }
  console.log(JSON.stringify({ node: process.version, engine, browser: browser.version(), results }, null, 2));
} finally {
  await browser.close();
}
