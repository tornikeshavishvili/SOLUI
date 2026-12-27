import { createHash, randomInt } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { previewArtifact } from "./artifact-preview.mjs";
import { assessDirectory, directoryCopy } from "./directory-case.mjs";

const [workspace, seed] = process.argv.slice(2);
if (!workspace || !seed) throw new Error("Usage: node benchmark/review-directory.mjs <paired-workspace> <seed>");
const metadata = JSON.parse(await readFile(join(workspace, "metadata.json"), "utf8"));
const runs = JSON.parse(await readFile(join(workspace, "runs.json"), "utf8"));
if (metadata.task !== "arabic-directory-generation-and-targeted-revision" || !metadata.persistentStatus ||
    runs.length !== metadata.repeats * 3) throw new Error("Use a completed directory cohort with persistent status checks.");
const variants = runs.filter(run => run.pair === seed && run.verified);
if (variants.length < 2 || new Set(variants.map(run => run.stack)).size !== variants.length) {
  throw new Error("Use a seed with at least two accepted stacks.");
}
for (let index = variants.length - 1; index > 0; index--) {
  const selected = randomInt(index + 1);
  [variants[index], variants[selected]] = [variants[selected], variants[index]];
}

await mkdir(".solui", { recursive: true });
const output = await mkdtemp(join(".solui", "directory-design-review-"));
const states = ["initial", "loading", "results", "error", "empty"];
const views = [{ width: 360, height: 780 }, { width: 1200, height: 800 }];
const browser = await chromium.launch();
const evidence = [];
try {
  for (const [index, run] of variants.entries()) {
    const variant = String.fromCharCode(65 + index);
    if (!/^(solui|react-mui|html-css-js)-[a-zA-Z0-9]+$/.test(run.artifactDirectory) ||
        !run.artifactDirectory.startsWith(run.stack + "-")) throw new Error("Invalid artifact directory for " + run.id);
    const site = await previewArtifact(join(workspace, run.artifactDirectory), true);
    try {
      for (const viewport of views) {
        const context = await browser.newContext({ viewport, reducedMotion: "reduce", serviceWorkers: "block" });
        try {
          const origin = new URL(site.url).origin;
          await context.route("**/*", route =>
            new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
          const page = await context.newPage();
          page.setDefaultTimeout(2500);
          const errors = [];
          const manualChecks = new Set();
          const inputChecks = [];
          const screenshots = [];
          page.on("pageerror", error => errors.push(error.message));
          page.on("console", message => {
            if (message.text().includes("Content Security Policy")) errors.push(message.text());
          });
          await page.goto(site.url);
          const defects = await assessDirectory(page, viewport, directoryCopy.revision, manualChecks, undefined, {
            checkRenderedText: true, inputChecks, holdEditorial: site.directory.holdEditorial,
            persistentStatus: true, copyDiagnostics: true, describeState: true,
            async capture(state) {
              const filename = variant + "-" + viewport.width + "-" + state + ".png";
              await page.evaluate(() => document.fonts.ready);
              const image = await page.screenshot({ path: join(output, filename), fullPage: true, animations: "disabled" });
              screenshots.push({ state, filename, sha256: createHash("sha256").update(image).digest("hex") });
            },
          });
          if (defects.length || errors.length || screenshots.length !== states.length) {
            throw new Error("Review replay failed for " + variant + " at " + viewport.width + "px: " +
              JSON.stringify({ defects, errors, screenshots }));
          }
          evidence.push({ variant, viewport, screenshots, manualChecks: [...manualChecks], inputChecks });
        } finally { await context.close(); }
      }
    } finally {
      await new Promise(resolve => site.server.close(resolve));
      site.directory.close();
    }
  }
  await writeFile(join(output, "captures.json"), JSON.stringify({ browser: browser.version(), evidence }, null, 2) + "\n");
  const key = variants.map((run, index) => ({ variant: String.fromCharCode(65 + index), run: run.id }));
  await writeFile(join(output, "review-key.json"), JSON.stringify(key, null, 2) + "\n");
} finally { await browser.close(); }

const labels = [...new Set(evidence.map(item => item.variant))];
const review = [
  "# Arabic directory visual review", "",
  "These variants passed the same automated checks for the same model and seed. Compare visual hierarchy, Arabic legibility, " +
    "focus and form feedback, and whether someone can recognize loading, results, error and empty states. " +
    "Record the variant, state, width and visible effect for each issue. Rate the effect as minor or blocking.", "",
  "Use the review key after scoring the screenshots.",
];
for (const state of states) {
  review.push("", "## " + state[0].toUpperCase() + state.slice(1), "",
    "| Width | " + labels.join(" | ") + " |", "| --- | " + labels.map(() => "---").join(" | ") + " |");
  for (const { width } of views) {
    review.push("| " + width + " px | " + labels.map(label =>
      "[" + label + "](" + label + "-" + width + "-" + state + ".png)").join(" | ") + " |");
  }
}
await writeFile(join(output, "review.md"), review.join("\n") + "\n");
console.log(join(output, "review.md"));
