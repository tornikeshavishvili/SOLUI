import { randomInt } from "node:crypto";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { assessBooking } from "./booking.mjs";
import { previewArtifact } from "./artifact-preview.mjs";
import { revisedBookingNotice } from "./booking-locale.mjs";
import { checkBookingFocusPaint } from "./booking-focus-paint.mjs";

const [workspace, seed] = process.argv.slice(2);
if (!workspace || !seed) throw new Error("Usage: node benchmark/review-booking.mjs <paired-workspace> <seed>");
const metadata = JSON.parse(await readFile(join(workspace, "metadata.json"), "utf8"));
const runs = JSON.parse(await readFile(join(workspace, "runs.json"), "utf8"));
if (metadata.task !== "mixed-locale-booking-generation-and-targeted-revision" || runs.length !== metadata.repeats * 3) {
  throw new Error("Use a complete mixed-language booking cohort.");
}
const variants = runs.filter(run => run.pair === seed && run.verified);
if (variants.length < 2 || new Set(variants.map(run => run.stack)).size !== variants.length) {
  throw new Error("Use a seed with at least two accepted stacks.");
}
for (let index = variants.length - 1; index > 0; index--) {
  const selected = randomInt(index + 1);
  [variants[index], variants[selected]] = [variants[selected], variants[index]];
}
await mkdir(".solui", { recursive: true });
const output = await mkdtemp(join(".solui", "booking-design-review-"));
const states = ["booking", "invalid", "receipt", "return"];
const views = [{ width: 360, height: 780 }, { width: 1200, height: 800 }];
const browser = await chromium.launch();
const evidence = [];
const submittedEmail = "avery+desk@example.test";
try {
  for (const [index, run] of variants.entries()) {
    const variant = String.fromCharCode(65 + index);
    if (!/^(solui|react-mui|html-css-js)-[a-zA-Z0-9]+$/.test(run.artifactDirectory) ||
        !run.artifactDirectory.startsWith(run.stack + "-")) throw new Error("Invalid artifact directory for " + run.id);
    const site = await previewArtifact(join(workspace, run.artifactDirectory));
    try {
      for (const viewport of views) {
        const context = await browser.newContext({ viewport, reducedMotion: "reduce", serviceWorkers: "block" });
        try {
          const origin = new URL(site.url).origin;
          await context.route("**/*", route =>
            new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
          const page = await context.newPage();
          page.setDefaultTimeout(3000);
          const errors = [];
          page.on("pageerror", error => errors.push(error.message));
          await page.addInitScript(() => {
            window.reviewBlockedAssets = [];
            document.addEventListener("securitypolicyviolation", event => window.reviewBlockedAssets.push(event.effectiveDirective));
          });
          await page.goto(site.url);
          const manualChecks = new Set();
          const focusDiagnostics = ["paired-v48", "paired-v49"].includes(run.protocol);
          const submitDiagnostics = run.protocol === "paired-v47" || focusDiagnostics;
          const routeDiagnostics = ["paired-v44", "paired-v45"].includes(run.protocol) || submitDiagnostics;
          const focusPaint = ["paired-v41", "paired-v42", "paired-v43"].includes(run.protocol) || routeDiagnostics;
          const defects = await assessBooking(page, viewport, revisedBookingNotice, manualChecks, undefined, {
            targetedRepair: true, visualChecks: true, routeFocus: true, mixedLocale: true,
            formDiagnostics: focusPaint || run.protocol === "paired-v40", focusPaint, routeDiagnostics, submitDiagnostics, focusDiagnostics,
          });
          if (defects.length) throw new Error("Replay failed for " + variant + ": " + defects.join(" "));
          const replayBlocked = await page.evaluate(() => window.reviewBlockedAssets);
          await page.goto("about:blank");
          await page.goto(site.url);
          const main = page.getByRole("main");
          const email = main.getByLabel(/^Email address\b/i);
          const date = main.getByLabel(/^Appointment date\b/i);
          const button = main.getByRole("button", { name: "Confirm appointment", exact: true });
          const capture = async state => {
            await page.evaluate(() => document.fonts.ready);
            await page.screenshot({ path: join(output, variant + "-" + viewport.width + "-" + state + ".png"),
              fullPage: true, animations: "disabled" });
          };
          await main.getByText(revisedBookingNotice, { exact: true }).waitFor();
          await capture("booking");
          const bookingFocusPaint = await checkBookingFocusPaint(page, revisedBookingNotice);
          await date.fill("2027-02-15");
          await email.fill("invalid-email");
          await button.press("Enter");
          if (await email.evaluate(node => node.validity.valid)) throw new Error("Expected rejected email on Booking.");
          await capture("invalid");
          await email.fill(submittedEmail);
          await email.press("Enter");
          await main.getByRole("status").getByText(submittedEmail, { exact: true }).waitFor();
          await capture("receipt");
          await main.getByRole("link", { name: "Back to booking", exact: true }).press("Enter");
          await main.getByText(revisedBookingNotice, { exact: true }).waitFor();
          if (await email.inputValue() !== submittedEmail || await date.inputValue() !== "2027-02-15") {
            throw new Error("Expected both booking fields to survive the return.");
          }
          await capture("return");
          const returnFocusPaint = await checkBookingFocusPaint(page, revisedBookingNotice);
          const blocked = await page.evaluate(() => [...new Set(window.reviewBlockedAssets)]);
          if (errors.length || replayBlocked.length || blocked.length) throw new Error("Unexpected browser errors or blocked assets for " + variant);
          evidence.push({ variant, width: viewport.width, height: viewport.height, run: run.id,
            bookingFocusPaint, returnFocusPaint, manualChecks: [...manualChecks] });
        } finally { await context.close(); }
      }
    } finally { await new Promise(resolve => site.server.close(resolve)); }
  }
  await writeFile(join(output, "captures.json"), JSON.stringify({ browser: browser.version(), metadata, evidence }, null, 2) + "\n");
} finally { await browser.close(); }

const names = variants.map((_, index) => String.fromCharCode(65 + index));
const report = [
  "# Mixed-language booking visual review",
  "",
  "The variants passed the same keyboard, validation and layout checks with the same model and seed. " +
    "Review visual hierarchy, spacing, legibility of English and Arabic, the invalid-field cue, and the selected route. " +
    "Rate each issue as minor or blocking and name the screenshot and its visible effect.",
];
for (const state of states) {
  report.push("", "## " + state[0].toUpperCase() + state.slice(1), "",
    "| Width | " + names.join(" | ") + " |",
    "| --- | " + names.map(() => "---").join(" | ") + " |");
  for (const { width } of views) {
    report.push("| " + width + " px | " + names.map(name =>
      "[" + name + "](" + name + "-" + width + "-" + state + ".png)").join(" | ") + " |");
  }
}
const focusOverlap = evidence.flatMap(({ variant, width, bookingFocusPaint, returnFocusPaint }) =>
  [["Booking", bookingFocusPaint], ["Return", returnFocusPaint]]
    .filter(([, measurement]) => measurement?.overlappingPixels)
    .map(([state, measurement]) =>
      "- " + variant + " at " + width + " px, " + state + ". The focus outline overlaps " +
      measurement.overlappingPixels + " Arabic text pixels."));
if (focusOverlap.length) report.push("", "## Focus outline findings", "", ...focusOverlap);
await writeFile(join(output, "review.md"), report.join("\n") + "\n");
console.log(join(output, "review.md"));
