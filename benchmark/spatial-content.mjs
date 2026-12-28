import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { compile, formatLayoutRows, predictLayout, prepareBuild, publish } from "../dist/index.js";
import { previewArtifact } from "./artifact-preview.mjs";

const source = `app roster version=1 brand=false{
collection entries{
item first name="Enrollment"
item second name="Registration"
}
style list width="100%" maxWidth=480 gap=8
page home "Course schedule"{
stack frame style=list{
heading title "Course schedule"
repeat cards=entries{
text label field=name
}
text footer "End of schedule"
}
}
}`;
const longCopy = "Enrollment appointments are available after your registration documents and schedule preferences have been reviewed.";
const states = {
  short: ["Enrollment", "Registration"],
  long: [longCopy, "Registration"],
  expanded: [longCopy, "Registration", "Orientation"],
};
const ids = ["first", "second", "third"];
const rowId = key => "cards--label--item--" + key;
const snapshots = Object.fromEntries(Object.entries(states).map(([name, values]) => [name,
  values.map((name, index) => ({ key: ids[index], fields: { name } }))]));
const boxIds = ["frame", "footer", ...ids.map(rowId)];
const questions = [
  "How many schedule rows are visible in the short state?",
  "Does the first row get taller from short to long in portrait?",
  "Does the footer move down from short to long in portrait?",
  "Does the third row appear below the second row in expanded landscape?",
  "Does the footer move down from long to expanded in landscape?",
  "Which state has three rows?",
];
const expected = [2, true, true, true, true, "expanded"];

function evaluate(boxes) {
  const height = ([, , , h]) => h;
  const top = ([, y]) => y;
  const bottom = box => top(box) + height(box);
  const count = view => ids.filter(key => view[rowId(key)]).length;
  const short = boxes.short[0];
  const long = boxes.long[0];
  const expanded = boxes.expanded[1];
  return [
    count(short),
    height(long[rowId("first")]) > height(short[rowId("first")]),
    top(long.footer) > top(short.footer),
    Boolean(expanded[rowId("third")]) && top(expanded[rowId("third")]) >= bottom(expanded[rowId("second")]),
    top(expanded.footer) > top(boxes.long[1].footer),
    Object.keys(boxes).find(state => count(boxes[state][1]) === 3) ?? null,
  ];
}

export async function contentCase(views) {
  const app = compile(source, { spatial: true });
  const plans = Object.fromEntries(Object.entries(snapshots).map(([state, entries]) => [state,
    predictLayout(app, { views, id: "frame", origin: "frame", collections: { entries } })]));
  const predicted = Object.fromEntries(Object.entries(plans).map(([state, report]) => [state, report.results.map(view =>
    Object.fromEntries(view.elements.map(([id, , , box]) => [id, box])))]));
  const out = await mkdtemp(join(".solui", "spatial-content-"));
  await publish(out, await prepareBuild(source, {}, app));
  const preview = await previewArtifact(out);
  const browserProof = [];
  try {
    for (const browserType of [chromium, firefox, webkit]) {
      const browser = await browserType.launch();
      try {
        const page = await browser.newPage({ viewport: views[0] });
        await page.goto(preview.url);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const boxes = {};
        for (const [state, rows] of Object.entries(snapshots)) {
          boxes[state] = [];
          for (const view of views) {
            await page.setViewportSize(view);
            boxes[state].push(await page.evaluate(({ rows, boxIds }) => {
              window.solui.replace("entries", rows);
              const frame = document.querySelector('[data-solui="frame"]').getBoundingClientRect();
              return Object.fromEntries(boxIds.flatMap(id => {
                const element = document.querySelector('[data-solui="' + id + '"]');
                if (!element) return [];
                const { x, y, width, height } = element.getBoundingClientRect();
                return [[id, [x - frame.x, y - frame.y, width, height]]];
              }));
            }, { rows, boxIds }));
          }
        }
        const answers = evaluate(boxes);
        browserProof.push({ engine: browserType.name(), version: browser.version(), boxes, answers,
          agrees: JSON.stringify(answers) === JSON.stringify(expected) });
      } finally {
        await browser.close();
      }
    }
  } finally {
    await new Promise((resolve, reject) => preview.server.close(error => error ? reject(error) : resolve()));
  }
  const details = "Portrait is 390x844 and landscape is 844x390. Replace entries with the named collection contents in each scenario.";
  const evidence = { views, expected, predicted: evaluate(predicted), browserProof };
  return { fixture: { seed: 0, questions, expected, bodies: {
    "solui-source": source + "\n" + details + "\n" + Object.entries(states).map(([name, values]) => name + " " + JSON.stringify(values)).join("\n"),
    "solui-rows": details + "\n" + Object.entries(plans).map(([name, report]) => name + "\n" + formatLayoutRows(report)).join("\n"),
  } }, evidence };
}
