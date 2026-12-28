import { mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, firefox } from "playwright";
import { buildFile } from "../dist/index.js";
import { measureContrastPaint } from "./input-contrast-paint.mjs";
import { previewArtifact } from "./artifact-preview.mjs";

const [output] = process.argv.slice(2);
if (!output) throw new Error("Usage: node benchmark/review-native-date.mjs <report.json>");
const root = await mkdtemp(join(".solui", "native-date-comparison-"));
await buildFile("examples/appointment.solui", root);
const preview = await previewArtifact(root);
const evidence = [];
const schemes = [{ scheme: "light" }, { scheme: "dark" }];
const firefoxStyles = [
  { scheme: "light", override: "appearance", style: "input[type=date]{appearance:none}" },
  { scheme: "light", override: "selection", style: "input[type=date]::selection{background:#302060;color:white}" },
  { scheme: "light", override: "accent", style: "input[type=date]{accent-color:#302060}" },
];
try {
  for (const engine of [chromium, firefox]) {
    const browser = await engine.launch();
    try {
      const decoder = await browser.newPage();
      const profiles = engine === firefox ? [...schemes, ...firefoxStyles] : schemes;
      const views = [360, 1200].flatMap(width => profiles.map(profile => ({ ...profile, width })));
      for (const { width, scheme, override, style } of views) {
        for (const variant of ["native HTML", "SOLUI Appointment"]) {
          const page = await browser.newPage({ viewport: { width, height: 780 }, colorScheme: scheme });
          try {
            if (variant === "native HTML") {
              await page.setContent('<meta name="color-scheme" content="light dark"><label for="date">Appointment date</label><input id="date" type="date">');
            } else {
              await page.goto(preview.url);
            }
            if (style) await page.addStyleTag({ content: style });
            const field = page.getByLabel("Appointment date", { exact: true });
            await field.fill("2027-02-15");
            const selector = await field.evaluate(node => "#" + CSS.escape(node.id));
            const screenshot = { animations: "disabled", caret: "hide", scale: "css" };
            const shown = await field.screenshot(screenshot);
            const hidden = await field.screenshot({ ...screenshot, style:
              selector + "{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}" });
            const paint = await decoder.evaluate(measureContrastPaint, {
              images: [shown.toString("base64"), hidden.toString("base64")], ink: null, separateBackgrounds: true,
            });
            if (!paint?.changed) throw new Error("Could not measure native date text in " + variant);
            evidence.push({ browser: engine.name(), version: browser.version(), width, variant, scheme, override,
              groups: paint.backgroundGroups });
          } finally {
            await page.context().close();
          }
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise(resolve => preview.server.close(resolve));
}
await writeFile(output, JSON.stringify({ method: "Fill a date and measure observed ink separately for each painted background.",
  date: "2027-02-15", evidence }, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ output, observations: evidence.length }));
