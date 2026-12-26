import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import type { SourceEntry } from "./compiler.js";
import { serve, type ApiHandler } from "./serve.js";
import { locate } from "./repair.js";

export type View = { width: number; height: number; scheme?: "light" | "dark" };
export type Step =
  | { op: "fill" | "press"; id: string; value: string }
  | { op: "click"; id: string }
  | { op: "select"; id: string; value: string }
  | { op: "check" | "checked" | "disabled"; id: string; value: boolean }
  | { op: "noOverlap"; id: string; value: string }
  | { op: "visible" | "valid" | "focused"; id: string; value: boolean }
  | { op: "text" | "value"; id: string; value: string };
export type Scenario = { name: string; steps: Step[] };
type Diagnostic = { code: string; id?: string; message: string };

const idPattern = /^[a-zA-Z_][\w-]*$/;

export function parseScenarios(input: unknown): Scenario[] {
  if (!Array.isArray(input)) throw new Error("Scenario file must contain an array");
  return input.map((scenario: unknown) => {
    if (!scenario || typeof scenario !== "object" || !("name" in scenario) || typeof scenario.name !== "string" ||
      !("steps" in scenario) || !Array.isArray(scenario.steps) || !scenario.steps.length) {
      throw new Error("Each scenario requires a name and at least one step");
    }
    const steps = scenario.steps.map((step: unknown): Step => {
      if (!step || typeof step !== "object" || !("id" in step) || typeof step.id !== "string" ||
        !idPattern.test(step.id) || !("op" in step)) throw new Error("Each step requires a valid ID and operation");
      const { id, op } = step;
      if (op === "click") return { id, op };
      const value = "value" in step ? step.value : undefined;
      if ((op === "fill" || op === "press" || op === "text" || op === "value" || op === "select") && typeof value === "string") return { id, op, value };
      if ((op === "check" || op === "checked" || op === "disabled") && typeof value === "boolean") return { id, op, value };
      if (op === "noOverlap" && typeof value === "string" && idPattern.test(value) && id !== value) return { id, op, value };
      if ((op === "visible" || op === "valid" || op === "focused") && typeof value === "boolean") return { id, op, value };
      throw new Error("Unknown operation or invalid value in scenario " + scenario.name);
    });
    return { name: scenario.name, steps };
  });
}

export async function readMap(dir: string): Promise<Record<string, SourceEntry>> {
  return JSON.parse(await readFile(join(dir, "solui-map.json"), "utf8")) as Record<string, SourceEntry>;
}

function target(page: Page, id: string) {
  if (!idPattern.test(id)) throw new Error("Invalid rendered ID");
  return page.locator('[data-solui="' + id + '"]');
}

async function inspectPage(page: Page, id?: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const transitions = document.getAnimations().filter(animation => {
      const duration = animation.effect?.getComputedTiming().endTime;
      return animation.playState === "running" && typeof duration === "number" && duration <= 1000;
    });
    if (transitions.length) await Promise.race([
      Promise.allSettled(transitions.map(animation => animation.finished)),
      new Promise(resolve => setTimeout(resolve, 1000)),
    ]);
  });
  const locator = id ? target(page, id).locator("xpath=. | .//*[@data-solui]") : page.locator("[data-solui]");
  return locator.evaluateAll((elements) => {
    const visible = elements.filter((node): node is HTMLElement =>
      node instanceof HTMLElement && node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible");
    const checks = visible.flatMap((node) => {
      const id = node.dataset.solui;
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      const results: { code: string; id?: string; message: string }[] = [];
      if (box.width > 0 && (box.left < -1 || box.right > document.documentElement.clientWidth + 1)) {
        results.push({ code: "viewport-overflow", id, message: "Element extends outside the horizontal viewport" });
      }
      if (["hidden", "clip"].includes(style.overflowX) && node.scrollWidth > node.clientWidth + 1) {
        results.push({ code: "horizontal-clipping", id, message: "Content needs " + node.scrollWidth + "px; the box provides " + node.clientWidth + "px" });
      }
      if (["hidden", "clip"].includes(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
        results.push({ code: "vertical-clipping", id, message: "Content needs " + node.scrollHeight + "px; the box provides " + node.clientHeight + "px" });
      }
      return results;
    });
    const snapshot = visible.slice(0, 60).map((node) => {
      const box = node.getBoundingClientRect();
      const text = node instanceof HTMLInputElement ? node.labels?.[0]?.textContent :
        [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent).join("");
      const style = getComputedStyle(node);
      return {
        id: node.dataset.solui,
        parent: node.parentElement?.closest<HTMLElement>("[data-solui]")?.dataset.solui,
        tag: node.localName,
        role: node.getAttribute("role") ?? undefined,
        label: (node.getAttribute("aria-label") ?? text ?? "").trim().slice(0, 100) || undefined,
        box: [box.x, box.y, box.width, box.height].map(Math.round),
        ...(node instanceof HTMLInputElement && { valid: node.validity.valid, required: node.required }),
        ...(node === document.activeElement && { focused: true }),
        ...(elements.length === 1 && { style: { display: style.display, color: style.color, background: style.backgroundColor, overflow: style.overflow } }),
      };
    });
    return { snapshot, total: visible.length, checks };
  });
}

async function stepThrough(page: Page, step: Step) {
  const element = target(page, step.id);
  if (step.op === "click") return element.click();
  if (step.op === "fill") return element.fill(step.value);
  if (step.op === "press") return element.press(step.value);
  if (step.op === "select") return element.selectOption(step.value);
  if (step.op === "check") return element.setChecked(step.value);
  if (step.op === "noOverlap") {
    const [first, second] = await Promise.all([element.boundingBox(), target(page, step.value).boundingBox()]);
    if (!first || !second) throw new Error("Both elements must be visible to check overlap");
    const horizontal = Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x);
    const vertical = Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y);
    if (horizontal > 1 && vertical > 1) throw new Error("Rendered box overlaps " + step.value);
    return;
  }
  // Navigation and focus may settle after the interaction's event handler returns.
  if (step.op === "visible") await element.waitFor({ state: step.value ? "visible" : "hidden" });
  let actual: string | boolean;
  switch (step.op) {
    case "visible": actual = await element.isVisible(); break;
    case "text": actual = (await element.textContent())?.trim() ?? ""; break;
    case "value": actual = await element.inputValue(); break;
    case "checked": actual = await element.isChecked(); break;
    case "disabled": actual = await element.isDisabled(); break;
    case "valid": actual = await element.evaluate((node) => {
      if (!node.matches("input,select,textarea,form")) throw new Error("Validity requires a form control or form");
      return node.matches(":valid");
    }); break;
    case "focused": actual = await element.evaluate((node) => node === document.activeElement); break;
  }
  if (actual !== step.value) throw new Error("Expected " + step.op + "=" + JSON.stringify(step.value) + ", got " + JSON.stringify(actual));
}

export async function verify(dir: string, views: View[], scenarios: Scenario[] = [], inspect?: { id?: string; route?: string }, api?: ApiHandler) {
  const source = await readMap(dir);
  if (inspect?.id) locate(source, inspect.id);
  for (const scenario of scenarios) {
    for (const step of scenario.steps) {
      locate(source, step.id);
      if (step.op === "noOverlap") locate(source, step.value);
    }
  }
  if (inspect?.route && (!Object.hasOwn(source, inspect.route) || source[inspect.route]?.kind !== "page")) throw new Error("Unknown route " + inspect.route);
  const { server, url } = await serve(dir, 0, api);
  try {
    const browser = await chromium.launch();
    try {
      const results = [];
      for (const view of views) {
        const context = await browser.newContext({
          viewport: { width: view.width, height: view.height },
          colorScheme: view.scheme ?? "light",
          bypassCSP: true,
        });
        const page = await context.newPage();
        page.setDefaultTimeout(2500);
        const diagnostics: Diagnostic[] = [];
        await page.exposeFunction("__reportSoluiError", (detail: { id?: string; message: string }) => {
          diagnostics.push({ code: "action-error", id: detail.id, message: detail.message });
        });
        await page.addInitScript(() => {
          document.addEventListener("solui:error", event => {
            const api = window as unknown as { __reportSoluiError: (detail: unknown) => void };
            api.__reportSoluiError((event as CustomEvent).detail);
          });
        });
        const manualAccessibility = new Set<string>();
        page.on("pageerror", (error) => diagnostics.push({ code: "runtime-error", message: error.message }));
        const capture = async () => {
          const result = await inspectPage(page, inspect?.id);
          diagnostics.push(...result.checks);
          if (!inspect) {
            const axe = await new AxeBuilder({ page }).analyze();
            for (const rule of axe.incomplete) manualAccessibility.add(rule.id);
            for (const rule of axe.violations) {
              for (const node of rule.nodes) {
                const selector = node.target[0];
                const id = typeof selector === "string"
                  ? await page.locator(selector).first().evaluate((target) => target.closest<HTMLElement>("[data-solui]")?.dataset.solui ?? target.querySelector<HTMLElement>("[data-solui]")?.dataset.solui).catch(() => undefined)
                  : undefined;
                diagnostics.push({ code: "axe:" + rule.id, id, message: rule.help });
              }
            }
          }
          return result;
        };
        const entryUrl = url + (inspect?.route ? "#" + inspect.route : "");
        await page.goto(entryUrl);
        const initial = await capture();
        const scenariosRun = [];
        for (const scenario of scenarios) {
          await page.goto("about:blank");
          await page.goto(entryUrl);
          let passed = true;
          const visited = new Set<string>([page.url()]);
          for (const step of scenario.steps) {
            try {
              await stepThrough(page, step);
            } catch (error) {
              const message = error instanceof Error ? error.message.split("\n")[0]! : String(error);
              diagnostics.push({ code: "scenario", id: step.id, message: scenario.name + " / " + step.op + ": " + message });
              passed = false;
              break;
            }
            if (!visited.has(page.url())) {
              visited.add(page.url());
              await capture();
            }
          }
          if (passed) await capture();
          scenariosRun.push({ name: scenario.name, passed });
        }
        await context.close();
        const unique = [...new Map(diagnostics.map((entry) => [JSON.stringify(entry), entry])).values()];
        results.push({
          view,
          ...(inspect ? { elements: initial.snapshot.map((node) => ({ ...node, source: node.id ? source[node.id]?.location : undefined })), total: initial.total } : {}),
          ...(!inspect && { manualAccessibility: [...manualAccessibility] }),
          scenarios: scenariosRun,
          diagnostics: unique.map((entry) => ({ ...entry, source: entry.id ? source[entry.id]?.location : undefined })),
        });
      }
      return {
        passed: results.every((result) => result.diagnostics.length === 0),
        results,
        unverified: inspect
          ? ["accessibility audit", "interaction scenarios", "visual intent"]
          : ["subjective visual quality", "intent behind clipping or overflow", "manual accessibility", "interaction paths and browser states outside the supplied scenarios"],
      };
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
  }
}
