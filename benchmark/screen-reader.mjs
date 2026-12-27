import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, open as openLog, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, firefox } from "playwright";
import { buildFile, serve } from "../dist/index.js";
import availability from "../examples/availability.api.mjs";
import { openDirectory } from "../examples/directory-store.mjs";

const [workspace] = process.argv.slice(2);
const nvda = process.platform === "win32" && process.env.SOLUI_NVDA_VERSION;
const orca = process.platform === "linux" && process.env.DISPLAY && process.env.DBUS_SESSION_BUS_ADDRESS;
if (!workspace || (!nvda && !orca)) {
  throw new Error("Run the audit in an isolated Linux desktop with Orca or a Windows desktop with NVDA.");
}
const engine = process.env.SOLUI_SCREEN_BROWSER ?? process.env.SOLUI_ORCA_BROWSER ?? "chromium";
if (engine !== "chromium" && engine !== "firefox") throw new Error("Select chromium or firefox for the screen-reader audit.");
const log = join(workspace, "speech.log");
const audioCapture = orca && process.env.SOLUI_ORCA_CAPTURE_AUDIO === "1";
const audioChecks = new Set([
  "Grouped native date label",
  "Native localized status",
  "Arabic date label",
  "Arabic out-of-range status",
  "Arabic success status",
]);
const recordedSamples = async () => Math.floor((await stat(join(workspace, "speech.pcm"))).size / 2);
const findings = [];
const controls = [];
const references = [];
const failures = [];
const pageLoads = [];
const probes = [];
const screenReader = nvda ? "NVDA " + nvda : "Orca " + (process.env.SOLUI_ORCA_VERSION ?? "unknown version");
const firefoxProbes = orca && engine === "firefox";
const arabicStaticText = "تفتح المكتبة صباحًا.";
const logSize = () => stat(log).then(info => info.size).catch(error => {
  if (error.code === "ENOENT") return 0;
  throw error;
});
async function readTrace(before) {
  const length = await logSize() - before;
  if (length <= 0) return "";
  const handle = await openLog(log);
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, before);
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    await handle.close();
  }
}
const speech = text => [...text.matchAll(nvda ? /^\s*Speaking (\[[^\r\n]+\])/gm : /SPEECH OUTPUT: '(.+?)'\s*(?:\{|$)/gm)]
  .map(match => match[1]);

function announced(heard, expected) {
  return nvda ? heard.some(line => expected.test(line)) : expected.test(heard.join(" "));
}

async function observeSpeech(before, expected, timeout, started = performance.now()) {
  let trace;
  let heard;
  do {
    trace = await readTrace(before);
    heard = speech(trace);
    if (announced(heard, expected)) return { trace, heard, latencyMs: Math.round(performance.now() - started) };
    await delay(100);
  } while (performance.now() - started < timeout);
  return { trace, heard };
}

async function settleSpeech() {
  let previous = await logSize();
  let quiet = 0;
  for (let retry = 0; retry < 24 && quiet < 4; retry++) {
    await delay(100);
    const current = await logSize();
    quiet = current === previous ? quiet + 1 : 0;
    previous = current;
  }
}

async function listen(check, expected, act, report = findings) {
  await settleSpeech();
  let startSample;
  if (audioCapture && audioChecks.has(check)) {
    // Allow the preceding focus speech to finish before taking a sample offset.
    await delay(900);
    startSample = await recordedSamples();
  }
  const before = await logSize();
  const attemptedAt = new Date().toISOString();
  const started = performance.now();
  const browserEvidence = await act();
  const { trace, heard, latencyMs } = await observeSpeech(before, expected, orca ? 9000 : 7000, started);
  const events = latencyMs !== undefined ? [] : trace.split("\n").map(line => line.trim()).filter(line =>
    /live region|liveregion|object:text-changed:insert|object:children-changed:add|object:state-changed:focused|traceback|error:/i.test(line)
  ).slice(-24);
  let audio;
  if (startSample !== undefined) {
    // Orca logs the text before Speech Dispatcher finishes rendering it.
    await delay(4000);
    audio = { startSample, endSample: await recordedSamples() };
  }
  report.push({ check, expected: expected.source, attemptedAt, announced: latencyMs !== undefined,
    ...(latencyMs !== undefined && { latencyMs }), heard: heard.slice(-16), ...(events.length && { events }),
    ...(audio && { audio }),
    ...(typeof browserEvidence === "string" && { browserEvidence }) });
}

const browser = engine === "firefox"
  ? await firefox.launch({ headless: false })
  : await chromium.launch({ headless: false, args: ["--force-renderer-accessibility", "--disable-features=Translate"] });
const directory = openDirectory(join(workspace, "directory.sqlite"));
const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: "block" });
const page = await context.newPage();
page.setDefaultTimeout(4000);
page.setDefaultNavigationTimeout(10000);
const element = id => page.locator('[data-solui="' + id + '"]');
const windowsInputPath = fileURLToPath(new URL("./nvda-input.ps1", import.meta.url));
function windowsInput(args) {
  try {
    return execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", windowsInputPath, ...args], {
      timeout: 20000, windowsHide: true, encoding: "utf8",
    }).trim();
  } catch (error) {
    const operation = args[0] === "-Key" ? "key " + args[1] : "browser activation";
    throw new Error("Windows desktop " + operation + " failed: " + error.message, { cause: error });
  }
}
const orcaKeys = {
  ControlHome: "Control+Home", HeadingLevelOne: "1", HeadingLevelTwo: "2",
  HeadingNext: "h", HeadingPrevious: "Shift+h", ShiftTab: "Shift+Tab",
};
let auditWindow = "";
const key = nvda ? value => windowsInput(["-Key", value, "-WindowHandle", auditWindow]) :
  value => execFileSync("xdotool", ["key", "--clearmodifiers", orcaKeys[value] ?? value], { timeout: 5000 });
let origin;
await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());

async function openPage(output, api, checks) {
  const { server, url } = await serve(output, 0, api);
  try {
    origin = new URL(url).origin;
    const before = orca ? await logSize() : 0;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.bringToFront();
    if (nvda) {
      const title = await page.title();
      const marker = "SOLUI screen-reader audit " + randomUUID();
      await page.evaluate(name => { document.title = name; }, marker);
      try {
        auditWindow = windowsInput(["-Title", marker]);
      } finally {
        await page.evaluate(name => { document.title = name; }, title);
      }
    }
    else execFileSync("xdotool", ["search", "--onlyvisible", "--class", engine === "firefox" ? "firefox" : "chrom",
      "windowactivate", "--sync", "%1"], { timeout: 5000 });
    await page.waitForFunction(() => document.hasFocus());
    await page.locator("main:visible h1").waitFor();
    if (orca) {
      const title = await page.title();
      // Page announcements can lag behind DOM readiness and can erase focus speech.
      const { heard, latencyMs } = await observeSpeech(before, new RegExp("finished loading " + RegExp.escape(title), "i"), 9000);
      pageLoads.push({ title, finishedAnnounced: latencyMs !== undefined, heard: heard.slice(-12) });
    }
    await checks();
  } finally {
    auditWindow = "";
    await page.goto("about:blank", { waitUntil: "commit" }).catch(() => {});
    await new Promise(resolve => server.close(resolve));
  }
}

async function open(app, options, api, checks) {
  const output = join(workspace, app);
  try {
    await buildFile("examples/" + app + ".solui", output, options);
    await openPage(output, api, checks);
  } catch (error) {
    failures.push({ app, message: error.message });
  }
}

async function readArabicHeading(check, heading) {
  assert.equal(await heading.evaluate(node => node.closest("[lang]")?.lang), "ar");
  key("ControlHome");
  await listen(check, /تفتح\s+المكتبة\s+صباح/u, async () => {
    key("HeadingLevelTwo");
    return heading.ariaSnapshot();
  }, probes);
}

async function compiledLocaleProbe() {
  const input = join(workspace, "locale-probe.solui");
  const output = join(workspace, "locale-probe");
  await writeFile(input, 'app probe "Compiled language reference" version=1 lang=en { ' +
    'page home "Compiled language reference" { heading title "Compiled language reference"; ' +
    'heading arabic ' + JSON.stringify(arabicStaticText) + ' level=2 lang=ar dir=rtl; } }');
  await buildFile(input, output);
  await openPage(output, undefined, () => readArabicHeading("Compiled Arabic heading in browse mode", element("arabic")));
}

async function nativeControls() {
  const output = join(workspace, "native-controls");
  await mkdir(output);
  await writeFile(join(output, "index.html"), [
    '<!doctype html><html lang="en"><head><title>Native accessibility reference</title></head>',
    '<body><main><h1>Native accessibility reference</h1>',
    ...(nvda ? ['<h2 lang="ar" dir="rtl">' + arabicStaticText + '</h2>'] : []),
    '<button type="button" data-target="implicit">Update implicit status</button>',
    '<p id="implicit" role="status" aria-atomic="true"></p>',
    '<button type="button" data-target="explicit">Update explicit status</button>',
    '<p id="explicit" role="status" aria-live="polite" aria-atomic="true"></p>',
    '<div lang="ar" dir="rtl"><label for="date">تاريخ الزيارة</label><input type="date" id="date" required></div>',
    '<fieldset lang="ar" dir="rtl"><legend id="date-legend">تاريخ الموعد</legend>',
    '<input type="date" id="grouped-date" aria-labelledby="date-legend" required></fieldset>',
    '<button type="button" data-target="inline">Update inline polite child inside status</button>',
    '<p role="status" aria-live="off"><span id="inline" aria-live="polite" aria-atomic="true"></span></p>',
    '<button type="button" data-target="localized">Update Arabic status</button>',
    '<p role="status" lang="ar" dir="rtl" aria-live="off"><span id="localized" lang="ar" aria-live="polite" aria-atomic="true" data-message="تتوفر ثلاثة مواعيد."></span></p>',
    ...(firefoxProbes ? [
      '<button type="button" data-target="polite">Update polite paragraph</button>',
      '<p id="polite" aria-live="polite" aria-atomic="true"></p>',
      '<button type="button" data-target="child">Update status text child</button>',
      '<p role="status" aria-live="polite" aria-atomic="true"><span id="child"></span></p>',
      '<button type="button" data-target="isolated">Update polite child inside status</button>',
      '<div role="status" aria-live="off"><p id="isolated" aria-live="polite" aria-atomic="true"></p></div>',
    ] : []),
    '</main><script type="module" src="/app.js"></script></body></html>',
  ].join("\n"));
  await writeFile(join(output, "app.js"), [
    'for (const button of document.querySelectorAll("button[data-target]")) {',
    '  button.addEventListener("click", () => {',
    '    const id = button.dataset.target;',
    '    const status = document.getElementById(id);',
    '    status.textContent = status.dataset.message ?? id + " control updated.";',
    '  });',
    '}',
  ].join("\n"));
  await openPage(output, undefined, async () => {
    if (nvda) await readArabicHeading("Native Arabic heading in browse mode", page.getByRole("heading", { level: 2 }));
    const checkStatus = async (target, report, text = target + " control updated.") => {
      const button = page.locator('button[data-target="' + target + '"]');
      const status = page.locator("#" + target);
      await button.focus();
      await listen("Native " + target + " status", new RegExp(RegExp.escape(text.slice(0, -1)), "i"), async () => {
        key("Return");
        await status.getByText(text, { exact: true }).waitFor();
        assert.ok(await button.evaluate(node => document.activeElement === node));
        return status.ariaSnapshot();
      }, report);
    };
    const checkDate = async (id, check, expected, report) => {
      const date = page.locator("#" + id);
      await listen(check, expected, async () => {
        await date.focus();
        await page.waitForFunction(id => document.activeElement.id === id, id);
        return date.ariaSnapshot();
      }, report);
    };
    await checkDate("grouped-date", "Grouped native date label", /تاريخ الموعد/u, controls);
    await checkStatus("inline", controls);
    for (const target of ["implicit", "explicit"]) await checkStatus(target, references);
    await checkDate("date", "Native Arabic date label", /تاريخ الزيارة/u, references);
    await checkStatus("localized", probes, "تتوفر ثلاثة مواعيد.");
    if (firefoxProbes) for (const target of ["polite", "child", "isolated"]) await checkStatus(target, probes);
  });
}

try {
  await nativeControls().catch(error => failures.push({ app: "native-controls", message: error.message }));
  if (nvda) await compiledLocaleProbe().catch(error => failures.push({ app: "locale-probe", message: error.message }));
  await open("appointment", {}, undefined, async () => {
    await listen("Booking email label", /email address/i, () => element("email").focus());
    await element("receiptLink").focus();
    await listen("Booking route focus", nvda ? /confirmation/i : /main content confirmation/i, async () => {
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
      if (nvda) await element("dismiss").focus();
      key(nvda ? "Return" : "Escape");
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
    // Begin inside the document, as on a route change. The native launch can
    // leave NVDA in browser chrome until it receives the first document focus.
    const main = page.getByRole("main");
    await main.focus();
    assert.ok(await main.evaluate(node => document.activeElement === node));
    await page.evaluate(() => {
      document.addEventListener("keydown", event => {
        if (event.key !== "Tab") return;
        window.soluiAuditTab = { shift: event.shiftKey, trusted: event.isTrusted,
          id: event.target instanceof Element ? event.target.getAttribute("data-solui") : null };
      }, true);
    });
    const controlsInOrder = [
      { id: "query", name: /name or team/i },
      { id: "submit", name: /\bsearch\b/i },
      { id: "contactName", name: /full name/i },
      { id: "contactTeam", name: /\bteam\b/i },
      { id: "add", name: /add teammate/i },
    ];
    const backwards = controlsInOrder.slice(0, -1).reverse().map(control => ({ ...control, reverse: true }));
    for (const { id, name, reverse } of [...controlsInOrder, ...backwards]) {
      const direction = reverse ? "Shift+Tab" : "Tab";
      await listen("Directory " + direction + " to " + id, name, async () => {
        await page.evaluate(() => { window.soluiAuditTab = null; });
        key(reverse ? "ShiftTab" : "Tab");
        try {
          await page.waitForFunction(id => document.activeElement?.getAttribute("data-solui") === id, id);
        } catch (error) {
          const focus = await page.evaluate(() => ({
            documentHasFocus: document.hasFocus(),
            tag: document.activeElement?.tagName,
            id: document.activeElement?.getAttribute("data-solui"),
            lastTab: window.soluiAuditTab,
          }));
          throw new Error("Directory " + direction + " expected " + id + " but observed " + JSON.stringify(focus), { cause: error });
        }
        return element(id).ariaSnapshot();
      });
    }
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
    await main.focus();
    key("ControlHome");
    for (const { movement, text, level, gesture } of [
      { movement: "first", text: "Find a teammate", level: 1, gesture: "HeadingLevelOne" },
      { movement: "next", text: "Add a teammate", level: 2, gesture: "HeadingNext" },
      { movement: "previous", text: "Find a teammate", level: 1, gesture: "HeadingPrevious" },
    ]) {
      const heading = main.getByRole("heading", { name: text, level, exact: true });
      await listen("Directory " + movement + " heading", new RegExp(RegExp.escape(text), "i"), async () => {
        key(gesture);
        return heading.ariaSnapshot();
      });
    }
  });
} finally {
  const distribution = orca
    ? (await readFile("/etc/os-release", "utf8")).match(/^PRETTY_NAME="?([^"\n]+)"?$/m)?.[1]
    : undefined;
  const result = { platform: process.platform, distribution, engine, browser: browser.version(), screenReader,
    ...(orca && { pageLoads }), ...(probes.length && { probes }), controls, references, findings, failures };
  await writeFile(join(workspace, "findings.json"), JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify({
    engine, screenReader, evidence: join(workspace, "findings.json"),
    announced: [...controls, ...findings].filter(item => item.announced).length,
    attempted: controls.length + findings.length,
    failures
  }));
  await browser.close();
  directory.close();
}
assert.deepEqual([...failures.map(item => item.app), ...[...controls, ...findings].filter(item => !item.announced).map(item => item.check)], [],
  "The screen reader must announce the native controls and every audited release label, focus transition and status.");
