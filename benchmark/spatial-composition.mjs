import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { compile, formatLayoutRows, predictLayout, prepareBuild, publish, replaceProperty } from "../dist/index.js";
import { previewArtifact } from "./artifact-preview.mjs";

const briefs = [
  ["Equipment return", "Return window", "Confirm", "After inspection", "#135e51", 30, 16, false, "center", true],
  ["Workspace access", "Request details", "Request", "Needs approval", "#6c3b84", 22, 24, true, "end", false],
  ["Transfer review", "Payment summary", "Send", "Fees included", "#13538a", 34, 18, true, "center", false],
  ["Delivery options", "Choose a slot", "Reserve", "Limited slots", "#843b45", 26, 28, false, "end", true],
  ["Course checkout", "Your enrollment", "Enroll", "Seats available", "#4f5088", 28, 17, false, "center", false],
  ["Release approval", "Build summary", "Approve", "Two checks left", "#644b17", 21, 25, true, "end", true],
];
const view = { width: 844, height: 540 };
const dark = "#20212a";
const light = "#f8f7fb";

function fixture(seed, brief) {
  const [title, summary, action, notice, fill, titleFont, summaryFont, swapped, alignment, overlap] = brief;
  const infoX = swapped ? 208 : 16;
  const actionX = swapped ? 16 : 208;
  const panelY = 94 + (seed % 3) * 6;
  const buttonY = 20;
  const changedY = overlap ? 68 : 29;
  const changedFont = titleFont > summaryFont ? summaryFont - 4 : summaryFont + 4;
  const source = [
    'app review version=1 brand=false{',
    'state submitted=false',
    'action complete { set submitted value=true; }',
    'page home "Review"{',
    'stack frame @position=relative @width=392 @height=250 @bg="' + light + '"{',
    'heading title ' + JSON.stringify(title) + ' @position=absolute @x=16 @y=14 @width=360 @height=42 @size=' + titleFont + ' @color="' + dark + '"',
    'text summary ' + JSON.stringify(summary) + ' @position=absolute @x=16 @y=58 @width=360 @height=34 @size=' + summaryFont + ' @color="' + dark + '"',
    'stack metrics @position=absolute @x=' + infoX + ' @y=' + panelY + ' @width=168 @height=120 @bg="#e6ebef" @radius=12{',
    'text detail "Details" @position=absolute @x=16 @y=18 @width=136 @height=26 @size=16 @color="' + dark + '"',
    '}',
    'stack actions @position=absolute @x=' + actionX + ' @y=' + panelY + ' @width=168 @height=120 @bg="#ebedf7" @radius=12{',
    'button proceed ' + JSON.stringify(action) + ' action=complete @position=absolute @x=16 @y=' + buttonY + ' @width=136 @height=40 @radius=10 @size=15 @bg="' + fill + '" @color="#ffffff"',
    'text notice ' + JSON.stringify(notice) + ' @position=absolute @x=16 @y=78 @width=136 @height=26 @size=14 @textAlign=' + alignment + ' @color="' + dark + '"',
    '}',
    '}',
    '}',
    '}',
  ].join("\n");
  const editedTitle = replaceProperty(source, "title", "@size", titleFont, changedFont);
  const edited = replaceProperty(editedTitle.source, "proceed", "@y", buttonY, changedY).source;
  const svgText = (id, value, x, y, size, { anchor = "start", color = dark, weight = 400 } = {}) =>
    '<text id="' + id + '" x="' + x + '" y="' + y + '" font-size="' + size + '" font-weight="' + weight +
    '" text-anchor="' + anchor + '" fill="' + color + '">' + value + "</text>";
  const rect = (id, x, y, width, height, radius, color) =>
    '<rect id="' + id + '" x="' + x + '" y="' + y + '" width="' + width + '" height="' + height +
    '" rx="' + radius + '" fill="' + color + '"/>';
  const svg = (headingFont, actionY) => [
    '<svg xmlns="http://www.w3.org/2000/svg" width="392" height="250" font-family="Roboto,sans-serif">',
    rect("frame", 0, 0, 392, 250, 0, light),
    svgText("title", title, 16, 16 + headingFont, headingFont, { weight: 510 }),
    svgText("summary", summary, 16, 60 + summaryFont, summaryFont),
    '<g transform="translate(' + infoX + ' ' + panelY + ')">',
    rect("metrics", 0, 0, 168, 120, 12, "#e6ebef"),
    svgText("detail", "Details", 16, 36, 16),
    '</g>',
    '<g transform="translate(' + actionX + ' ' + panelY + ')">',
    rect("actions", 0, 0, 168, 120, 12, "#ebedf7"),
    rect("proceed", 16, actionY, 136, 40, 10, fill),
    svgText("actionLabel", action, 84, actionY + 25, 15, { anchor: "middle", color: "#ffffff", weight: 550 }),
    svgText("notice", notice, alignment === "center" ? 84 : 152, 94, 14, { anchor: alignment === "center" ? "middle" : "end" }),
    '</g>',
    '</svg>',
  ].join("\n");
  return { seed, source, edited, svg: svg(titleFont, buttonY), editedSvg: svg(changedFont, changedY), questions: [
    "What exact text appears first at the top, title or summary copy?",
    "Which element uses larger type, title or summary?",
    "What is the six-digit hex background of proceed?",
    "Which panel is on the right, metrics or actions?",
    "Is notice text centered in its panel or aligned to the right? Answer center or end.",
    "If the title font becomes " + changedFont + "px, which element then uses larger type, title or summary?",
    "If the top of proceed moves to " + changedY + "px from the top of its own panel, would its box intersect the notice text?",
  ], expected: [title, titleFont > summaryFont ? "title" : "summary", fill, swapped ? "metrics" : "actions",
    alignment, changedFont > summaryFont ? "title" : "summary", overlap] };
}

async function buildFixture(root, name, source) {
  const folder = join(root, name);
  const app = compile(source, { spatial: true });
  await publish(folder, await prepareBuild(source, {}, app));
  return { folder, app };
}

async function observe(page, local, edited) {
  return page.evaluate(({ local, edited }) => {
    const get = id => document.querySelector(local ? '[data-solui="' + id + '"]' : "#" + id);
    const rect = id => get(id).getBoundingClientRect();
    const font = id => parseFloat(getComputedStyle(get(id)).fontSize);
    const larger = font("title") > font("summary") ? "title" : "summary";
    const range = document.createRange();
    range.selectNodeContents(get("notice"));
    const text = local ? range.getBoundingClientRect() : rect("notice");
    if (!text.width || !text.height) throw new Error("Notice text has no visible bounds");
    if (edited) {
      const button = rect("proceed");
      const intersects = Math.min(button.right, text.right) > Math.max(button.left, text.left) &&
        Math.min(button.bottom, text.bottom) > Math.max(button.top, text.top);
      return [larger, intersects];
    }
    const fill = getComputedStyle(get("proceed"))[local ? "backgroundColor" : "fill"];
    const components = fill.match(/\d+/g);
    if (components?.length !== 3) throw new Error("Expected a solid color for proceed");
    const color = "#" + components.map(value => Number(value).toString(16).padStart(2, "0")).join("");
    const panel = rect("actions");
    const nearCenter = Math.abs((text.left + text.right) / 2 - (panel.left + panel.right) / 2) < panel.width / 20;
    return [get(rect("title").top < rect("summary").top ? "title" : "summary").textContent,
      larger, color, rect("metrics").left > rect("actions").left ? "metrics" : "actions", nearCenter ? "center" : "end"];
  }, { local, edited });
}

export async function compositionCases() {
  const root = await mkdtemp(join(".solui", "spatial-composition-"));
  const cases = [];
  for (const [seed, brief] of briefs.entries()) {
    const item = fixture(seed, brief);
    const initial = await buildFixture(root, seed + "-initial", item.source);
    const changed = await buildFixture(root, seed + "-edited", item.edited);
    const rows = formatLayoutRows(predictLayout(initial.app, { views: [view], id: "frame", origin: "frame", includeText: true }));
    cases.push({ item, initial, changed, rows });
  }
  const browserProof = [];
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: view });
      for (const { item, initial, changed } of cases) {
        const results = { solui: [], svg: [] };
        for (const [edited, state] of [initial, changed].entries()) {
          const preview = await previewArtifact(state.folder);
          try {
            await page.goto(preview.url);
            await page.evaluate(() => document.fonts.ready.then(() => undefined));
            results.solui.push(...await observe(page, true, edited));
            await page.locator('[data-solui="proceed"]').press("Enter");
            if (await page.evaluate(() => window.solui.get("submitted")) !== true) {
              throw new Error("Composition fixture did not preserve the button action");
            }
          } finally {
            await new Promise((resolve, reject) => preview.server.close(error => error ? reject(error) : resolve()));
          }
          await page.goto("about:blank");
          await page.setContent(edited ? item.editedSvg : item.svg);
          results.svg.push(...await observe(page, false, edited));
        }
        browserProof.push({ engine: engine.name(), version: browser.version(), seed: item.seed, ...results,
          agrees: Object.values(results).every(answers => JSON.stringify(answers) === JSON.stringify(item.expected)) });
      }
    } finally {
      await browser.close();
    }
  }
  return { fixtures: cases.map(({ item, rows }) => ({ seed: item.seed, questions: item.questions, expected: item.expected,
    bodies: { svg: item.svg, "solui-source": item.source, "solui-rows": rows } })), evidence: { view, browserProof } };
}
