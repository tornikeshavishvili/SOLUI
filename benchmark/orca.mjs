import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, firefox } from "playwright";
import { buildFile, serve } from "../dist/index.js";
import availability from "../examples/availability.api.mjs";
import { openDirectory } from "../examples/directory-store.mjs";

const [workspace] = process.argv.slice(2);
if (!workspace || process.platform !== "linux" || !process.env.DISPLAY || !process.env.DBUS_SESSION_BUS_ADDRESS) {
  throw new Error("Run the Orca audit in an isolated Linux desktop session.");
}
const engine = process.env.SOLUI_ORCA_BROWSER ?? "chromium";
if (engine !== "chromium" && engine !== "firefox") throw new Error("Select chromium or firefox for the Orca audit.");
const log = join(workspace, "speech.log");
const findings = [];
const synth = execFileSync("orca", ["--version"], { encoding: "utf8" }).trim();
const readLog = () => readFile(log, "utf8").catch(error => {
  if (error.code === "ENOENT") return "";
  throw error;
});
const speech = text => [...text.matchAll(/SPEECH OUTPUT: '(.+?)'\s*(?:\{|$)/gm)].map(match => match[1]);

async function settleSpeech() {
  let previous = (await readLog()).length;
  let quiet = 0;
  for (let retry = 0; retry < 24 && quiet < 4; retry++) {
    await delay(100);
    const current = (await readLog()).length;
    quiet = current === previous ? quiet + 1 : 0;
    previous = current;
  }
}

async function listen(check, expected, act) {
  await settleSpeech();
  const before = (await readLog()).length;
  const browserEvidence = await act();
  let heard = [];
  let trace = "";
  for (let retry = 0; retry < 35; retry++) {
    trace = (await readLog()).slice(before);
    heard = speech(trace);
    if (heard.some(line => expected.test(line))) break;
    await delay(100);
  }
  const announced = heard.some(line => expected.test(line));
  const events = announced ? [] : trace.split("\n").map(line => line.trim()).filter(line =>
    /live region|liveregion|object:text-changed:insert|object:children-changed:add|object:state-changed:focused|flushing/i.test(line)
  ).slice(-24);
  findings.push({ check, expected: expected.source, announced, heard: heard.slice(-12), ...(events.length && { events }),
    ...(typeof browserEvidence === "string" && { browserEvidence }) });
}

const browser = engine === "firefox"
  ? await firefox.launch({ headless: false })
  : await chromium.launch({ headless: false, args: ["--force-renderer-accessibility", "--disable-translate-trigger"] });
const directory = openDirectory(join(workspace, "directory.sqlite"));
const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: "block" });
const page = await context.newPage();
page.setDefaultTimeout(4000);
const element = id => page.locator('[data-solui="' + id + '"]');
const key = value => execFileSync("xdotool", ["key", "--clearmodifiers", value], { timeout: 5000 });
let origin;
await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());

async function open(app, options, api, checks) {
  const output = join(workspace, app);
  await buildFile("examples/" + app + ".solui", output, options);
  const { server, url } = await serve(output, 0, api);
  try {
    origin = new URL(url).origin;
    await page.goto(url);
    await page.bringToFront();
    execFileSync("xdotool", ["search", "--onlyvisible", "--class", engine === "firefox" ? "firefox" : "chrom",
      "windowactivate", "--sync", "%1"], { timeout: 5000 });
    await page.locator("main:visible h1").waitFor();
    await checks();
  } finally {
    await page.goto("about:blank").catch(() => {});
    await new Promise(resolve => server.close(resolve));
  }
}

try {
  await open("appointment", {}, undefined, async () => {
    await listen("Booking email label", /email address/i, () => element("email").focus());
    await element("receiptLink").focus();
    await listen("Booking route focus", /main content confirmation/i, async () => {
      key("Return");
      await element("receipt").waitFor();
      assert.ok(await element("receipt").evaluate(node => node === document.activeElement));
    });
  });
  await open("workboard", { css: "examples/workboard.brand.css" }, undefined, async () => {
    await element("create").focus();
    await listen("Workboard dialog opening", /new project|project name/i, async () => {
      key("Return");
      await element("composer").waitFor();
    });
    await listen("Workboard restored trigger focus", /add project/i, async () => {
      key("Escape");
      await element("composer").waitFor({ state: "hidden" });
      assert.ok(await element("create").evaluate(node => node === document.activeElement));
    });
    key("Return");
    await element("composer").waitFor();
    await element("name").fill("Accessibility fixture");
    await element("owner").fill("Sample owner");
    await element("submitProject").focus();
    await listen("Workboard save status", /project added/i, async () => {
      key("Return");
      await element("composer").waitFor({ state: "hidden" });
      await element("update").getByText("Project added").waitFor();
      return element("update").ariaSnapshot();
    });
  });
  await open("availability", { host: "examples/availability.host.js" }, availability, async () => {
    assert.equal(await page.locator("html").getAttribute("lang"), "ar");
    await listen("Arabic date label", /تاريخ الاستشارة/u, async () => {
      await element("requested").focus();
      return element("requested").ariaSnapshot();
    });
    await element("requested").fill("2026-01-15");
    await element("lookupButton").focus();
    await listen("Arabic out-of-range status", /التاريخ خارج نطاق الحجز/u, async () => {
      key("Return");
      await element("result").getByText("التاريخ خارج نطاق الحجز. اختر يومًا آخر.").waitFor();
      return element("result").ariaSnapshot();
    });
    await element("requested").fill("2030-01-15");
    await element("lookupButton").focus();
    await listen("Arabic success status", /يتوفر موعد واحد/u, async () => {
      key("Return");
      await element("result").getByText("يتوفر موعد واحد.").waitFor();
      return element("result").ariaSnapshot();
    });
  });
  await open("directory", { host: "examples/directory.host.js" }, directory.handler, async () => {
    await listen("Directory search label", /name or team/i, () => element("query").focus());
    await element("query").fill("a");
    await element("submit").focus();
    await listen("Directory invalid search status", /enter at least two letters/i, async () => {
      key("Return");
      await element("searchStatus").getByText("Enter at least two letters and try again.").waitFor();
      return element("searchStatus").ariaSnapshot();
    });
    await element("query").fill("Unmatched programme");
    await element("submit").focus();
    await listen("Directory empty search status", /no teammates found/i, async () => {
      key("Return");
      await element("searchStatus").getByText("No teammates found.").waitFor();
      return element("searchStatus").ariaSnapshot();
    });
  });
} finally {
  const result = { platform: process.platform, engine, browser: browser.version(), screenReader: synth, findings };
  await writeFile(join(workspace, "findings.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  directory.close();
}
assert.deepEqual(findings.filter(item => !item.announced).map(item => item.check), [], "Orca must announce every audited label, focus transition and status.");
