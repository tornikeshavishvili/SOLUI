import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { buildFile, serve } from "../dist/index.js";
import availability from "../examples/availability.api.mjs";
import { openDirectory } from "../examples/directory-store.mjs";

const [engineName = "chromium", ...extra] = process.argv.slice(2);
const engines = { chromium, firefox, webkit };
if (extra.length || !Object.hasOwn(engines, engineName)) {
  throw new Error("Usage: node benchmark/review-defaults.mjs [chromium|firefox|webkit]");
}
const engine = engines[engineName];
await mkdir(".solui", { recursive: true });
const workspace = await mkdtemp(join(".solui", "release-design-review-"));
const directory = openDirectory(join(workspace, "contacts.sqlite"));
const views = [
  { label: "Phone", viewport: { width: 390, height: 844 }, textScale: 1 },
  { label: "Desktop", viewport: { width: 1280, height: 800 }, textScale: 1 },
  { label: "Narrow with enlarged text", viewport: { width: 320, height: 800 }, textScale: 2 },
];
const examples = [
  {
    name: "appointment", title: "Appointment desk",
    async exercise({ page, field, capture }) {
      await field("date").fill("2027-01-15");
      await field("email").fill("invalid");
      await field("confirm").press("Enter");
      assert.equal(await field("email").evaluate(input => input.validity.typeMismatch), true);
      await capture("invalid email");
      await field("email").fill("case@example.test");
      await field("email").press("Enter");
      await field("confirmationResult").getByText("case@example.test", { exact: true }).waitFor();
      await capture("confirmation");
      await field("back").press("Enter");
      await field("booking").waitFor({ state: "visible" });
      await field("receipt").waitFor({ state: "hidden" });
      await page.waitForFunction(() => document.activeElement?.getAttribute("data-solui") === "booking");
      assert.equal(await field("email").inputValue(), "case@example.test");
      assert.equal(await field("date").inputValue(), "2027-01-15");
      await capture("return with fields preserved");
    },
  },
  {
    name: "workboard", title: "Workboard",
    async exercise({ field, capture }) {
      await field("search").fill("habitat");
      await field("cards--project--item--habitat").waitFor();
      await field("cards--project--item--atlas").waitFor({ state: "hidden" });
      await capture("filtered projects");
      await field("create").press("Enter");
      await field("composer").waitFor();
      await capture("project dialog");
      await field("submitProject").press("Enter");
      assert.equal(await field("name").evaluate(input => input.validity.valueMissing), true);
      await capture("required name");
      await field("name").fill("Fieldwork");
      await field("owner").fill("Lea");
      await field("group").selectOption({ label: "Editorial" });
      await field("submitProject").press("Enter");
      await field("composer").waitFor({ state: "hidden" });
      await field("cards--project--title--item--row_1").getByText("Fieldwork", { exact: true }).waitFor();
      await capture("project added");
    },
  },
  {
    name: "availability", title: "Arabic availability", locale: "ar-EG",
    build: { host: "examples/availability.host.js" }, api: availability,
    async exercise({ field, capture }) {
      for (const { date, state, message } of [
        { date: "2026-01-15", state: "out of range", message: "التاريخ خارج نطاق الحجز. اختر يومًا آخر." },
        { date: "2030-01-15", state: "retry succeeds", message: "يتوفر موعد واحد." },
        { date: "2030-01-20", state: "no availability", message: "لا توجد مواعيد متاحة في هذا اليوم." },
      ]) {
        await field("requested").fill(date);
        await field("lookupButton").press("Enter");
        await field("result").getByText(message, { exact: true }).waitFor();
        await capture(state);
      }
    },
  },
  {
    name: "directory", title: "Team directory",
    build: { host: "examples/directory.host.js" }, api: directory.handler,
    async exercise({ page, field, capture }) {
      await field("query").fill("m");
      await field("submit").press("Enter");
      await field("searchStatus").getByText("Enter at least two letters and try again.", { exact: true }).waitFor();
      await capture("invalid search");
      const release = Promise.withResolvers();
      await page.route(url => url.pathname === "/api/directory" && url.searchParams.get("q") === "design", async route => {
        await release.promise;
        await route.continue();
      }, { times: 1 });
      try {
        await field("query").fill("design");
        await field("submit").press("Enter");
        await field("searchStatus").getByText("Searching…", { exact: true }).waitFor();
        await capture("search in progress");
      } finally {
        release.resolve();
      }
      await field("results--member--name--item--mia-chen").getByText("Mia Chen", { exact: true }).waitFor();
      await capture("search results");
      await field("query").fill("community");
      await field("submit").press("Enter");
      await field("searchStatus").getByText("No teammates found.", { exact: true }).waitFor();
      await capture("no results");
    },
  },
];

const browser = await engine.launch();
const evidence = [];
try {
  for (const example of examples) {
    const output = join(workspace, example.name);
    await buildFile("examples/" + example.name + ".solui", output, example.build);
    const { server, url } = await serve(output, 0, example.api);
    try {
      for (const { viewport, textScale } of views) {
        const context = await browser.newContext({ viewport, locale: example.locale, serviceWorkers: "block", reducedMotion: "reduce" });
        try {
          const origin = new URL(url).origin;
          await context.route("**/*", route =>
            new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
          const page = await context.newPage();
          page.setDefaultTimeout(4000);
          const errors = [];
          page.on("pageerror", error => errors.push(error.message));
          if (textScale > 1) {
            await page.addInitScript(scale => {
              document.addEventListener("DOMContentLoaded", () => {
                document.documentElement.style.fontSize = scale * 100 + "%";
              });
            }, textScale);
          }
          await page.goto(url);
          await page.getByRole("main").waitFor();
          const field = id => page.locator('[data-solui="' + id + '"]');
          const capture = async state => {
            await page.evaluate(() => document.fonts.ready);
            const filename = [example.name, viewport.width, state.replaceAll(" ", "-")].join("-") + ".png";
            const main = page.getByRole("main");
            const region = await main.getAttribute("data-solui");
            const screenshot = await page.screenshot({ path: join(workspace, filename), fullPage: true, animations: "disabled" });
            assert.equal(await main.getAttribute("data-solui"), region, "Main changed while capturing " + state);
            const layout = await page.evaluate(() => ({
              language: document.documentElement.lang,
              direction: getComputedStyle(document.body).direction,
              focus: document.activeElement?.getAttribute("data-solui"),
              fragment: location.hash,
              rootFontSize: getComputedStyle(document.documentElement).fontSize,
              documentWidth: document.documentElement.scrollWidth,
              viewportWidth: document.documentElement.clientWidth,
            }));
            assert.ok(layout.documentWidth <= layout.viewportWidth + 1, filename + " scrolls horizontally");
            evidence.push({ app: example.name, state, viewport, textScale, filename, sha256: createHash("sha256").update(screenshot).digest("hex"),
              main: region, ...layout });
          };
          await capture("initial");
          await example.exercise({ page, field, capture });
          assert.deepEqual(errors, []);
        } finally {
          await context.close();
        }
      }
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  }
  await writeFile(join(workspace, "captures.json"), JSON.stringify({ engine: engineName, browser: browser.version(), evidence }, null, 2) + "\n");
} finally {
  await browser.close();
  directory.close();
}

const review = [
  "# SOLUI default design review · " + engineName, "",
  "Review hierarchy, spacing, legibility, visible focus and form feedback. At each width, check whether someone can tell what to do next during loading, errors and recovery. Note the screenshot, visible issue and whether it blocks the interaction. Browser validation popups may appear outside a screenshot.",
];
for (const example of examples) {
  review.push("", "## " + example.title, "", "| State | " + views.map(view => view.label).join(" | ") + " |",
    "| " + Array(views.length + 1).fill("---").join(" | ") + " |");
  const captures = evidence.filter(item => item.app === example.name);
  for (const state of new Set(captures.map(item => item.state))) {
    const variants = captures.filter(item => item.state === state);
    review.push("| " + state + " | " + variants.map(item => "[View](" + item.filename + ")").join(" | ") + " |");
  }
}
await writeFile(join(workspace, "review.md"), review.join("\n") + "\n");
console.log(join(workspace, "review.md"));
