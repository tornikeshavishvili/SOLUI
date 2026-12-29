import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { previewArtifact } from "./artifact-preview.mjs";
import { measureContrastPaint } from "./input-contrast-paint.mjs";

const [output, preferences, booking, directory] = process.argv.slice(2);
const preferencesOnly = booking === "--preferences-replay";
if (!output || !preferences || !booking || !directory) {
  throw new Error("Usage: node benchmark/review-input-contrast.mjs <report.json> <preferences-workspace> <booking-workspace> <directory-workspace> or <report.json> <preferences-workspace> --preferences-replay <replay.json>");
}
const preferencesProfile = { root: preferences, replay: "codex-preferences-continuing-cross-browser.json",
  fields: [["#preferred-name", "Avery"]] };
const profiles = preferencesOnly ? [preferencesProfile] : [
  preferencesProfile,
  { root: booking, replay: "codex-booking-setup-rerun-cross-browser.json", fields: [
    ["#appointment-date", "2027-02-15"], ["#email", "avery@example.test"],
  ] },
  { root: directory, replay: "codex-directory-replication-cross-browser.json", fields: [["#directory-query", "design"]], directory: true },
];
const read = path => readFile(path, "utf8").then(JSON.parse);
const evidence = [];
const sourceCases = [];

async function inputPaint(page, decoder, selector) {
  const input = page.locator(selector);
  const appearance = await input.evaluate(node => {
    const color = value => {
      const parsed = /^rgba?\((\d+(?:\.\d+)?), (\d+(?:\.\d+)?), (\d+(?:\.\d+)?)(?:, (\d+(?:\.\d+)?))?\)$/.exec(value);
      return parsed && parsed.slice(1, 5).map((channel, index) => Number(channel ?? (index === 3 ? 1 : 0)));
    };
    const style = getComputedStyle(node);
    const placeholder = node.matches(":placeholder-shown");
    const inkStyle = placeholder ? getComputedStyle(node, "::placeholder") : style;
    const ink = color(inkStyle.webkitTextFillColor || inkStyle.color);
    if (ink && placeholder) ink[3] *= Number(inkStyle.opacity);
    let effects = false;
    for (let parent = node; parent; parent = parent.parentElement) {
      const computed = getComputedStyle(parent);
      if (computed.opacity !== "1" || computed.filter !== "none" || computed.mixBlendMode !== "normal") effects = true;
    }
    return { inputType: node.type, hasValue: Boolean(node.value), placeholder, ink, effects };
  });
  const rule = "{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}";
  const screenshot = { animations: "disabled", caret: "hide", scale: "css" };
  const shown = await input.screenshot(screenshot);
  const hidden = await input.screenshot({ ...screenshot, style: selector + rule + selector + "::placeholder" + rule });
  const paint = await decoder.evaluate(measureContrastPaint, {
    images: [shown.toString("base64"), hidden.toString("base64")], ink: appearance.ink,
    separateBackgrounds: appearance.inputType === "date",
  });

  let status = "unverified";
  if (!appearance.effects && paint) {
    if (!paint.changed && !appearance.hasValue && !appearance.placeholder && appearance.inputType !== "date") {
      status = "empty";
    } else if (appearance.inputType !== "date" && paint.computedMinimum !== null) {
      status = paint.computedMinimum >= 4.5 && paint.peakObserved >= 4.5 ? "pass" :
        paint.computedMinimum < 4.5 && paint.backgroundCount === 1 ? "fail" : "unverified";
    }
  }
  return { selector, ...appearance, ...paint, status };
}

for (const profile of profiles) {
  const metadata = await read(join(profile.root, "metadata.json"));
  const runs = await read(join(profile.root, "runs.json"));
  const replay = preferencesOnly ? directory : profile.replay;
  const archived = await read(preferencesOnly ? replay : new URL("./results/" + replay, import.meta.url));
  for (const run of runs.filter(item => item.stack === "react-mui" && item.verified)) {
    const published = archived.cases.find(item => item.id === run.id);
    if (!published || !/^react-mui-[a-zA-Z0-9]+$/.test(run.artifactDirectory)) throw new Error("Missing reviewed artifact for " + run.id);
    const folder = join(profile.root, run.artifactDirectory);
    for (const name of ["index.html", "app.js"]) {
      const digest = createHash("sha256").update(await readFile(join(folder, name))).digest("hex");
      if (published.files[name] !== digest) throw new Error("Published asset changed for " + run.id + ": " + name);
    }
    sourceCases.push({ id: run.id, replay, assets: published.files });
    const preview = await previewArtifact(folder, profile.directory);
    try {
      for (const browserType of [chromium, firefox, webkit]) {
        const browser = await browserType.launch();
        try {
          const decoder = await browser.newPage();
          for (const viewport of metadata.views) {
            const page = await browser.newPage({ viewport, colorScheme: "light", reducedMotion: "reduce", serviceWorkers: "block" });
            try {
              const origin = new URL(preview.url).origin;
              await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
              await page.goto(preview.url);
              for (const [selector, sample] of profile.fields) {
                const field = page.locator(selector);
                await field.waitFor();
                const save = async state => evidence.push({ id: run.id, browser: browserType.name(), version: browser.version(),
                  viewport, state, ...await inputPaint(page, decoder, selector) });
                await save("initial");
                await field.fill(sample);
                await save("focused with value");
                if (profile.directory) {
                  const response = page.waitForResponse(result => result.url().includes("/api/directory?q=") && result.ok());
                  await field.press("Enter");
                  await response;
                  await page.getByRole("heading", { name: "Mia Chen" }).waitFor();
                }
                await field.blur();
                await save(profile.directory ? "results with value" : "unfocused with value");
              }
            } finally {
              await page.context().close();
            }
          }
        } finally {
          await browser.close();
        }
      }
    } finally {
      await new Promise(resolve => preview.server.close(resolve));
      preview.directory?.close();
    }
  }
}
const summary = Object.fromEntries(["pass", "fail", "empty", "unverified"].map(status =>
  [status, evidence.filter(result => result.status === status).length]));
if (!sourceCases.length || !evidence.length) throw new Error("No matching artifacts for contrast checks");
await writeFile(output, JSON.stringify({ criterion: "WCAG 2.2 SC 1.4.3", threshold: 4.5, scheme: "light",
  method: "Compare the checked field before and after hiding its ink. Compute the nominal ratio against pixels under changed ink. Native date segments are unverified because user-agent styles can differ from input styles.",
  sourceCases, summary, evidence }, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ output, summary }));
