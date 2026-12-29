import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { digest, readPublishedFiles } from "./build.js";
import { chromium, firefox, webkit, type Browser, type Page } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
import type { SourceEntry } from "./compiler.js";
import { serve, type ApiHandler } from "./serve.js";
import { locate } from "./repair.js";
import { describeUnboundLabel, findDateLabelOverlaps, findUnboundLabels } from "./input-layout.js";

export type View = {
  width: number;
  height: number;
  scheme?: "light" | "dark";
  engine?: "chromium" | "firefox" | "webkit";
  textScale?: number;
  locale?: string;
  forcedColors?: "active" | "none";
};
export type Step =
  | { op: "fill" | "press"; id: string; value: string }
  | { op: "tab"; id: string; value?: "next" | "previous" }
  | { op: "click"; id: string }
  | { op: "checkpoint"; id: string; value: string }
  | { op: "css"; id: string; property: string; value: string }
  | { op: "size"; id: string; width?: number; height?: number; tolerance: number }
  | { op: "preserve"; id: string; properties: string[] }
  | { op: "select"; id: string; value: string }
  | { op: "check" | "checked" | "disabled"; id: string; value: boolean }
  | { op: "noOverlap"; id: string; value: string }
  | { op: "echo"; id: string; value: string }
  | { op: "accessible"; id: string; role: string; name?: string; lang?: string }
  | { op: "visible" | "rendered" | "valid" | "focused"; id: string; value: boolean }
  | { op: "text" | "value"; id: string; value: string };
export type Scenario = { name: string; steps: Step[]; requirement?: string };
export type Exception = { id: string; code: string; reason: string; page?: string; maxWidth?: number };
export type InspectOptions = { id?: string; route?: string; offset?: number; limit?: number; scenario?: Scenario; accessibility?: boolean };
type Interaction = { event: string; id?: string; submitter?: string; target?: string; pointer?: [number, number]; detail?: number; prevented?: boolean };
type ScenarioWindow = Window & { __soluiScenarioInteractions?: Interaction[] };
type Diagnostic = { code: string; id?: string; message: string; page?: string; checkpoint?: string; requirement?: string; step?: number;
  formField?: { name: string; action?: string }; interactions?: Interaction[] };
type Measurement = Record<string, string | number | boolean>;
export type Preservation = { mode: "capture" | "compare"; readings: Map<string, Measurement> };
class EchoMismatch extends Error {
  constructor(readonly field: { name: string; action?: string }) {
    super("Rendered text differs from the referenced form field.");
  }
}

class PreservationMismatch extends Error {
  constructor(properties: string[]) {
    super("Previously rendered properties changed: " + properties.join(", "));
  }
}

const idPattern = /^[a-zA-Z_][\w~-]*$/;
const preserveProperty = /^(width|height|visible|text|value|lang|style:-?[a-z][a-z-]*)$/;

export const defaultViews: View[] = [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 844, height: 390, scheme: "dark" }];

type Verification = Awaited<ReturnType<typeof verify>>;

export function summarizeVerification(report: Verification) {
  function group<T extends object>(entries: (result: Verification["results"][number]) => T[]) {
    const groups = new Map<string, T & { views: number[] }>();
    for (const [index, result] of report.results.entries()) {
      for (const entry of entries(result)) {
        const key = JSON.stringify(entry);
        const finding = groups.get(key);
        if (!finding) groups.set(key, { ...entry, views: [index] });
        else if (finding.views.at(-1) !== index) finding.views.push(index);
      }
    }
    return [...groups.values()];
  }
  return {
    passed: report.passed,
    build: report.build,
    views: report.results.map(result => result.view),
    scenarios: group(result => result.scenarios.map((scenario, index) => ({ index, ...scenario }))),
    diagnostics: group(result => result.diagnostics.map(({ interactions: _interactions, ...diagnostic }) => diagnostic)),
    accessibilityReview: group(result => [
      ...(result.accessibilityReview ?? []),
      ...(result.manualAccessibility ?? []).filter(rule => !result.accessibilityReview?.some(finding => finding.rule === rule))
        .map(rule => ({ rule })),
    ]),
    unverified: report.unverified,
  };
}

export function parseSuite(input: unknown) {
  if (Array.isArray(input)) return { scenarios: parseScenarios(input), views: defaultViews, exceptions: [] as Exception[] };
  if (!input || typeof input !== "object") throw new Error("Expected a verification suite");
  const suite = input as Record<string, unknown>;
  if (suite.views !== undefined && (!Array.isArray(suite.views) || suite.views.some(view =>
    !view || typeof view !== "object" || (view.scheme !== undefined && view.scheme !== "light" && view.scheme !== "dark") ||
    (view.forcedColors !== undefined && view.forcedColors !== "active" && view.forcedColors !== "none")))) {
    throw new Error("Expected valid view entries");
  }
  if (suite.exceptions !== undefined && (!Array.isArray(suite.exceptions) || suite.exceptions.some(entry =>
    !entry || typeof entry !== "object" || typeof entry.id !== "string" || typeof entry.code !== "string" ||
    typeof entry.reason !== "string" || (entry.page !== undefined && typeof entry.page !== "string")))) {
    throw new Error("Expected valid geometry exception entries");
  }
  return {
    scenarios: parseScenarios(suite.scenarios ?? []),
    views: (suite.views ?? defaultViews) as View[],
    exceptions: (suite.exceptions ?? []) as Exception[],
  };
}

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
      if (op === "tab" && (value === undefined || value === "next" || value === "previous")) return { id, op, value };
      if (op === "css" && typeof value === "string" && "property" in step &&
        typeof step.property === "string" && /^-?[a-z][a-z-]*$/.test(step.property)) return { id, op, property: step.property, value };
      if (op === "preserve" && "properties" in step && Array.isArray(step.properties)) {
        const { properties } = step;
        if (properties.length && properties.length <= 16 && new Set(properties).size === properties.length &&
          properties.every(property => typeof property === "string" && preserveProperty.test(property))) return { id, op, properties };
        throw new Error("Preserve requires 1–16 distinct supported properties");
      }
      if (op === "size") {
        const size = step as Record<string, unknown>;
        const width = typeof size.width === "number" && Number.isFinite(size.width) && size.width >= 0 ? size.width : undefined;
        const height = typeof size.height === "number" && Number.isFinite(size.height) && size.height >= 0 ? size.height : undefined;
        const tolerance = size.tolerance ?? 1;
        if ((width === undefined && height === undefined) || typeof tolerance !== "number" || !Number.isFinite(tolerance) || tolerance < 0) {
          throw new Error("Size requires a width or height and a nonnegative tolerance");
        }
        return { id, op, width, height, tolerance };
      }
      if ((op === "fill" || op === "press" || op === "text" || op === "value" || op === "select" || op === "checkpoint") && typeof value === "string") return { id, op, value };
      if ((op === "check" || op === "checked" || op === "disabled") && typeof value === "boolean") return { id, op, value };
      if ((op === "noOverlap" || op === "echo") && typeof value === "string" && idPattern.test(value) && id !== value) return { id, op, value };
      if (op === "accessible" && "role" in step && typeof step.role === "string" && /^[a-z][a-z-]*$/.test(step.role) &&
        (!("name" in step) || typeof step.name === "string")) {
        const lang = "lang" in step ? step.lang : undefined;
        if (lang !== undefined && typeof lang !== "string") throw new Error("Accessible language must be a valid language tag");
        if (lang !== undefined) {
          try {
            new Intl.Locale(lang);
          } catch {
            throw new Error("Accessible language must be a valid language tag");
          }
        }
        return { id, op, role: step.role, ...("name" in step && typeof step.name === "string" && { name: step.name }),
          ...(lang !== undefined && { lang }) };
      }
      if ((op === "visible" || op === "rendered" || op === "valid" || op === "focused") && typeof value === "boolean") return { id, op, value };
      throw new Error("Unknown operation or invalid value in scenario " + scenario.name);
    });
    const requirement = "requirement" in scenario ? scenario.requirement : undefined;
    if (requirement !== undefined && (typeof requirement !== "string" || !requirement.trim())) throw new Error("Requirement must be text");
    return { name: scenario.name, steps, requirement };
  });
}

export async function readMap(dir: string): Promise<Record<string, SourceEntry>> {
  return JSON.parse(await readFile(join(dir, "solui-map.json"), "utf8")) as Record<string, SourceEntry>;
}

function target(page: Page, id: string) {
  if (!idPattern.test(id)) throw new Error("Invalid rendered ID");
  return page.locator('[data-solui="' + id + '"]');
}

async function inspectPage(page: Page, inspect?: InspectOptions) {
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
  const scope = inspect?.id;
  const locator = scope ? target(page, scope).locator("xpath=. | .//*[@data-solui]") : page.locator("[data-solui]");
  return locator.evaluateAll((elements, options) => {
    const root = document.documentElement;
    const viewportWidth = root.clientWidth;
    const visible = elements.filter((node): node is HTMLElement =>
      node instanceof HTMLElement && node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible");
    const checks = visible.flatMap((node) => {
      const id = node.dataset.solui;
      const box = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      const results: { code: string; id?: string; message: string }[] = [];
      if (box.width > 0 && (box.left < -1 || box.right > viewportWidth + 1)) {
        let ancestor = node.parentElement;
        while (ancestor && ancestor !== document.body) {
          const container = ancestor.getBoundingClientRect();
          if (["auto", "scroll"].includes(getComputedStyle(ancestor).overflowX) &&
            container.left >= -1 && container.right <= viewportWidth + 1) break;
          ancestor = ancestor.parentElement;
        }
        if (!ancestor || ancestor === document.body) {
          results.push({ code: "viewport-overflow", id, message: "Element extends outside the horizontal viewport" });
        }
      }
      // Text entry controls use an internal scrolling area for long values.
      const nativeEditor = node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement;
      if (!nativeEditor && ["hidden", "clip"].includes(style.overflowX) && node.scrollWidth > node.clientWidth + 1) {
        results.push({ code: "horizontal-clipping", id, message: "Content needs " + node.scrollWidth + "px; the box provides " + node.clientWidth + "px" });
      }
      if (!nativeEditor && ["hidden", "clip"].includes(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
        results.push({ code: "vertical-clipping", id, message: "Content needs " + node.scrollHeight + "px; the box provides " + node.clientHeight + "px" });
      }
      if (node instanceof HTMLImageElement && node.complete && !node.naturalWidth) {
        results.push({ code: "image-load", id, message: "Image could not be loaded" });
      }
      return results;
    });
    if (!options.scope && root.scrollWidth > viewportWidth + 1 && !checks.some(entry => entry.code === "viewport-overflow")) {
      checks.push({
        code: "document-overflow",
        message: "Document content is " + root.scrollWidth + "px wide in a " + viewportWidth + "px viewport",
      });
    }
    const visibleNodes = new Set(visible);
    const candidates = new Map<Element, { id: string; box: DOMRect }[]>();
    for (const node of visible) {
      const parent = node.parentElement;
      if (!parent || !visibleNodes.has(parent) || !node.matches("button,a,input,select,textarea,.card,[data-solui] > [data-solui].row")) continue;
      const box = node.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      const siblings = candidates.get(parent) ?? [];
      siblings.push({ id: node.dataset.solui!, box });
      candidates.set(parent, siblings);
    }
    for (const siblings of candidates.values()) {
      siblings.sort((a, b) => a.box.top - b.box.top);
      let active: typeof siblings = [];
      for (const item of siblings) {
        active = active.filter(other => other.box.bottom > item.box.top + 1);
        const neighbor = active.find(other =>
          Math.min(other.box.right, item.box.right) - Math.max(other.box.left, item.box.left) > 1 &&
          Math.min(other.box.bottom, item.box.bottom) - Math.max(other.box.top, item.box.top) > 1);
        if (neighbor) checks.push({ code: "sibling-overlap", id: item.id, message: "Rendered bounds intersect " + neighbor.id });
        active.push(item);
      }
    }
    const snapshot = options.enabled ? visible.slice(options.offset, options.offset + options.limit).map((node) => {
      const box = node.getBoundingClientRect();
      const control = node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement;
      const liveText = node.firstElementChild;
      const textNode = liveText?.hasAttribute("data-solui-status-text") ? liveText : node;
      const text = control ? node.labels?.[0]?.textContent :
        [...textNode.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent).join("");
      const style = getComputedStyle(node);
      return {
        id: node.dataset.solui,
        parent: node.parentElement?.closest<HTMLElement>("[data-solui]")?.dataset.solui,
        tag: node.localName,
        role: node.getAttribute("role") ?? undefined,
        label: node.closest("[data-private]") ? undefined : (node.getAttribute("aria-label") ?? node.getAttribute("alt") ?? text ?? "").trim().slice(0, 100) || undefined,
        box: [box.x, box.y, box.width, box.height].map(Math.round),
        ...(control && { valid: node.validity.valid, required: node.required, disabled: node.matches(":disabled") }),
        ...(node instanceof HTMLInputElement && node.type === "checkbox" && { checked: node.checked }),
        ...(node instanceof HTMLDialogElement && { open: node.open }),
        ...(node === document.activeElement && { focused: true }),
        ...((elements.length === 1 || node.dataset.solui === options.scope) && { style: {
          display: style.display, color: style.color, background: style.backgroundColor,
          overflow: style.overflow, gap: style.gap, padding: style.padding, fontSize: style.fontSize,
          lang: node.closest("[lang]")?.getAttribute("lang") ?? undefined, direction: style.direction, position: style.position,
        } }),
      };
    }) : [];
    const main = document.querySelector<HTMLElement>("[data-page]:not([hidden])");
    return { snapshot, total: visible.length, checks, page: main?.dataset.page };
  }, { enabled: Boolean(inspect), offset: inspect?.offset ?? 0, limit: inspect?.limit ?? 60, scope });
}

async function preserve(page: Page, step: Extract<Step, { op: "preserve" }>) {
  return target(page, step.id).evaluate((node, properties) => {
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const control = node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement;
    const observed: Measurement = {};
    for (const property of properties) {
      switch (property) {
        case "width": observed.width = Math.round(box.width); break;
        case "height": observed.height = Math.round(box.height); break;
        case "visible": observed.visible = Boolean(node.getClientRects().length && style.visibility === "visible"); break;
        case "text": observed.text = node.textContent?.trim() ?? ""; break;
        case "lang": observed.lang = node.closest("[lang]")?.getAttribute("lang")?.toLowerCase() ?? ""; break;
        case "value":
          if (!control) throw new Error("Preserving a value requires a form control");
          observed.value = node instanceof HTMLInputElement && node.type === "checkbox" ? node.checked : node.value;
          break;
        default: {
          const value = style.getPropertyValue(property.slice(6)).trim();
          if (!value) throw new Error("No computed value for " + property);
          observed[property] = value;
          break;
        }
      }
    }
    return observed;
  }, step.properties);
}

export async function stepThrough(page: Page, step: Exclude<Step, { op: "preserve" }>) {
  const element = target(page, step.id);
  if (step.op === "click") {
    // Keep down and up apart so a browser processes the press before the release.
    return element.click({ delay: 32 });
  }
  if (step.op === "checkpoint") return element.waitFor({ state: "visible" });
  if (step.op === "fill") return element.fill(step.value);
  if (step.op === "press") return element.press(step.value);
  if (step.op === "tab") {
    const key = step.value === "previous" ? "Shift+Tab" : "Tab";
    await page.keyboard.press(key);
    try {
      await page.waitForFunction(id => document.activeElement?.getAttribute("data-solui") === id, step.id);
    } catch (error) {
      if (!(error instanceof Error) || error.name !== "TimeoutError") throw error;
      const focused = await page.evaluate(() => {
        const active = document.activeElement;
        if (active?.closest("[data-private]")) return "a private control";
        return active?.getAttribute("data-solui") ?? active?.localName ?? "none";
      });
      throw new Error(key + " moved focus to " + focused + ". Expected " + step.id + ".");
    }
    return;
  }
  if (step.op === "select") return element.selectOption(step.value);
  if (step.op === "check") return element.setChecked(step.value);
  if (step.op === "accessible") {
    const role = step.role as Parameters<Page["getByRole"]>[0];
    const matching = page.getByRole(role, step.name === undefined ? {} : { name: step.name, exact: true });
    try {
      await element.and(matching).waitFor({ state: "attached" });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        const name = step.name === undefined ? "" : " with name " + JSON.stringify(step.name);
        throw new Error("Expected accessible role " + role + name);
      }
      throw error;
    }
    if (step.lang !== undefined) {
      const declared = await element.evaluate(node => node.closest("[lang]")?.getAttribute("lang") ?? "");
      if (declared.toLowerCase() !== step.lang.toLowerCase()) {
        throw new Error("Expected language " + JSON.stringify(step.lang) + ", got " + JSON.stringify(declared));
      }
    }
    return;
  }
  if (step.op === "echo") {
    const input = target(page, step.value);
    const field = await input.evaluate(node => {
      if (!node.matches("input,textarea,select")) throw new Error("Echo requires a form control");
      const control = node as HTMLInputElement;
      return { name: control.name, action: control.form?.getAttribute("data-action") ?? undefined,
        value: control.value, private: Boolean(control.closest("[data-private]")) };
    });
    if ((await element.textContent()) !== field.value || !await element.isVisible()) {
      if (field.private) throw new Error("Rendered text differs from a private form field.");
      throw new EchoMismatch({ name: field.name, action: field.action });
    }
    return;
  }
  if (step.op === "css") {
    const actual = await element.evaluate((node, property) => getComputedStyle(node).getPropertyValue(property).trim(), step.property);
    if (actual !== step.value) throw new Error("Expected " + step.property + " " + step.value + ", got " + actual);
    return;
  }
  if (step.op === "size") {
    const box = await element.boundingBox();
    if (!box || (step.width !== undefined && Math.abs(box.width - step.width) > step.tolerance) ||
      (step.height !== undefined && Math.abs(box.height - step.height) > step.tolerance)) {
      throw new Error("Rendered size differs from the recorded width or height");
    }
    return;
  }
  if (step.op === "noOverlap") {
    const [first, second] = await Promise.all([element.boundingBox(), target(page, step.value).boundingBox()]);
    if (!first || !second) throw new Error("Both elements must be visible to check overlap");
    const horizontal = Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x);
    const vertical = Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y);
    if (horizontal > 1 && vertical > 1) throw new Error("Rendered box overlaps " + step.value);
    return;
  }
  if (step.op === "rendered") {
    try {
      await page.waitForFunction(({ id, expected }) => {
        const node = document.querySelector('[data-solui="' + CSS.escape(id) + '"]');
        let rendered = Boolean(node && getComputedStyle(node).visibility === "visible");
        if (node && rendered) {
          const bounds = node.getBoundingClientRect();
          let { left, right, top, bottom } = bounds;
          for (let ancestor: Element | null = node; ancestor; ancestor = ancestor.parentElement) {
            const style = getComputedStyle(ancestor);
            const clipped = (style.position === "absolute" || style.position === "fixed") &&
              style.clip === "rect(0px, 0px, 0px, 0px)";
            if (Number(style.opacity) === 0 || style.contentVisibility === "hidden" || clipped) {
              rendered = false;
              break;
            }
            if (ancestor === node || ancestor === document.body || ancestor === document.documentElement) continue;
            const box = ancestor.getBoundingClientRect();
            if (["hidden", "clip"].includes(style.overflowX)) {
              left = Math.max(left, box.left);
              right = Math.min(right, box.right);
            }
            if (["hidden", "clip"].includes(style.overflowY)) {
              top = Math.max(top, box.top);
              bottom = Math.min(bottom, box.bottom);
            }
          }
          rendered = rendered && right > left && bottom > top;
        }
        return rendered === expected;
      }, { id: step.id, expected: step.value });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") throw new Error("Expected rendered=" + step.value);
      throw error;
    }
    return;
  }
  // Navigation and focus may settle after the interaction's event handler returns.
  if (step.op === "visible") await element.waitFor({ state: step.value ? "visible" : "hidden" });
  if (step.op === "text") {
    try {
      await page.waitForFunction(({ id, value }) => {
        const node = document.querySelector('[data-solui="' + CSS.escape(id) + '"]');
        return node?.textContent?.trim() === value;
      }, { id: step.id, value: step.value });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        const actual = await element.evaluateAll(nodes => nodes[0]?.textContent?.trim());
        throw new Error("Expected text=" + JSON.stringify(step.value) + ", got " + (JSON.stringify(actual) ?? "no element"));
      }
      throw error;
    }
    return;
  }
  let actual: string | boolean;
  switch (step.op) {
    case "visible": actual = await element.isVisible(); break;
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

export async function verify(dir: string, views: View[], scenarios: Scenario[] = [], inspect?: InspectOptions, api?: ApiHandler, exceptions: Exception[] = [], preservation?: Preservation) {
  const manifestPath = join(dir, "solui-build.json");
  const manifest = await readFile(manifestPath).catch(error => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  const build = manifest && digest(manifest);
  const snapshot = manifest && await readPublishedFiles(dir, manifest, true);
  const source = snapshot
    ? JSON.parse(snapshot.files.get("solui-map.json")!.toString("utf8")) as Record<string, SourceEntry>
    : await readMap(dir);
  if (!views.length || views.some(view => !Number.isSafeInteger(view.width) || view.width < 1 ||
    !Number.isSafeInteger(view.height) || view.height < 1 || (view.engine && !["chromium", "firefox", "webkit"].includes(view.engine)) ||
    (view.textScale !== undefined && (!Number.isFinite(view.textScale) || view.textScale < 1 || view.textScale > 4)) ||
    (view.forcedColors !== undefined && view.forcedColors !== "active" && view.forcedColors !== "none"))) {
    throw new Error("Invalid view configuration");
  }
  for (const view of views) {
    if (view.locale === undefined) continue;
    try {
      if (typeof view.locale !== "string") throw new Error("Invalid locale");
      new Intl.Locale(view.locale);
    } catch {
      throw new Error("Invalid view locale");
    }
  }
  if (inspect?.scenario) scenarios = [...scenarios, inspect.scenario];
  if (inspect && ((inspect.offset !== undefined && (!Number.isSafeInteger(inspect.offset) || inspect.offset < 0)) ||
    (inspect.limit !== undefined && (!Number.isSafeInteger(inspect.limit) || inspect.limit < 1 || inspect.limit > 200)))) {
    throw new Error("Invalid inspection range");
  }
  if (inspect?.id) locate(source, inspect.id);
  const scenarioSteps = scenarios.map(({ steps }) => preservation?.mode === "capture"
    ? steps.slice(0, steps.findLastIndex(step => step.op === "preserve") + 1) : steps);
  for (const steps of scenarioSteps) {
    for (const step of steps) {
      locate(source, step.id);
      if (step.op === "noOverlap" || step.op === "echo") locate(source, step.value);
      if (step.op === "preserve" && !preservation) throw new Error("Preserve steps require guarded repair");
    }
  }
  if (inspect?.route && (!Object.hasOwn(source, inspect.route) || source[inspect.route]?.kind !== "page")) throw new Error("Unknown route " + inspect.route);
  for (const exception of exceptions) {
    locate(source, exception.id);
    if (!["horizontal-clipping", "vertical-clipping", "viewport-overflow", "sibling-overlap", "control-label-overlap"].includes(exception.code) ||
      typeof exception.reason !== "string" || !exception.reason.trim() ||
      (exception.page && locate(source, exception.page).kind !== "page") ||
      (exception.maxWidth !== undefined && (!Number.isSafeInteger(exception.maxWidth) || exception.maxWidth < 1))) {
      throw new Error("Invalid geometry exception");
    }
  }
  const { server, url } = await serve(dir, 0, api, undefined, snapshot);
  const browsers = new Map<string, Browser>();
  try {
      const results = [];
      for (const [viewIndex, view] of views.entries()) {
        const engine = view.engine ?? "chromium";
        const browser = browsers.get(engine) ?? await { chromium, firefox, webkit }[engine].launch();
        browsers.set(engine, browser);
        const context = await browser.newContext({
          viewport: { width: view.width, height: view.height },
          colorScheme: view.scheme ?? "light",
          forcedColors: view.forcedColors,
          locale: view.locale,
          serviceWorkers: "block",
        });
        const origin = new URL(url).origin;
        await context.route("**/*", route => {
          const destination = new URL(route.request().url());
          return destination.origin === origin ? route.continue() : route.abort();
        });
        const page = await context.newPage();
        if (view.textScale && view.textScale > 1) {
          await page.addInitScript(scale => {
            document.addEventListener("DOMContentLoaded", () => {
              document.documentElement.style.fontSize = scale * 100 + "%";
            });
          }, view.textScale);
        }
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
        if (scenarios.length) await page.addInitScript(() => {
          const interactions: Interaction[] = [];
          Object.defineProperty(window, "__soluiScenarioInteractions", { value: interactions });
          const id = (node: Element | null) => {
            const value = node?.closest<HTMLElement>("[data-solui]")?.dataset.solui;
            return value && value.length > 256 ? value.slice(0, 253) + "..." : value;
          };
          const record = (event: Event) => {
            const node = event.target;
            const button = event instanceof SubmitEvent ? event.submitter : null;
            if (!(node instanceof Element) || node.closest("[data-private]") || button?.closest("[data-private]")) return;
            const name = id(node);
            const mouse = event instanceof MouseEvent && event.type !== "click";
            if (!name && !mouse) return;
            interactions.push({ event: event.type, id: name, submitter: id(button),
              ...(mouse ? { pointer: [Math.round(event.clientX), Math.round(event.clientY)] as [number, number],
                ...(!name && { target: node.localName }) } : { prevented: event.defaultPrevented,
                ...(event instanceof MouseEvent && { detail: event.detail }) }) });
            if (interactions.length > 10) interactions.shift();
          };
          window.addEventListener("click", record);
          window.addEventListener("submit", record);
          window.addEventListener("invalid", record, true);
          window.addEventListener("pointerdown", record, true);
          window.addEventListener("pointerup", record, true);
          window.addEventListener("mousedown", record, true);
          window.addEventListener("mouseup", record, true);
        });
        const manualAccessibility = new Set<string>();
        const accessibilityReview = new Map<string, { rule: string; selector?: string; checkpoint?: string; page?: string; reason: string }>();
        page.on("pageerror", (error) => diagnostics.push({ code: "runtime-error", message: error.message }));
        const capture = async (checkpoint?: string) => {
          const result = await inspectPage(page, inspect);
          diagnostics.push(...result.checks.map(entry => ({ ...entry, page: result.page, checkpoint })));
          for (const finding of await page.evaluate(findUnboundLabels, inspect?.id)) {
            diagnostics.push({
              code: "unbound-label", id: finding.id, page: result.page, checkpoint, message: describeUnboundLabel(finding),
            });
          }
          for (const finding of await page.evaluate(findDateLabelOverlaps, inspect?.id)) {
            diagnostics.push({
              code: "control-label-overlap", id: finding.id, page: result.page, checkpoint,
              message: "The field label intersects the native date or time editor.",
            });
          }
          if (!inspect) {
            const axe = await new AxeBuilder({ page }).analyze();
            for (const rule of axe.incomplete) {
              manualAccessibility.add(rule.id);
              for (const node of rule.nodes) {
                const finding = {
                  rule: rule.id,
                  selector: typeof node.target[0] === "string" ? node.target[0] : undefined,
                  checkpoint, page: result.page,
                  reason: [...node.any, ...node.all, ...node.none].map(check => check.message).join(" ") || rule.help,
                };
                accessibilityReview.set(JSON.stringify(finding), finding);
              }
            }
            for (const rule of axe.violations) {
              for (const node of rule.nodes) {
                const selector = node.target[0];
                const id = typeof selector === "string"
                  ? await page.locator(selector).first().evaluate((target) => target.closest<HTMLElement>("[data-solui]")?.dataset.solui ?? target.querySelector<HTMLElement>("[data-solui]")?.dataset.solui).catch(() => undefined)
                  : undefined;
                diagnostics.push({ code: "axe:" + rule.id, id, message: rule.help, page: result.page, checkpoint });
              }
            }
          }
          return result;
        };
        const entryUrl = url + (inspect?.route ? "#" + inspect.route : "");
        await page.goto(entryUrl);
        let state = await capture();
        if (!inspect) {
          const pages = Object.entries(source).filter(([, entry]) => entry.kind === "page").map(([id]) => id);
          for (const id of pages.slice(1)) {
            await page.goto(url + "#" + id);
            await target(page, id).waitFor({ state: "visible" });
            await capture();
          }
        }
        const scenariosRun = [];
        let preserved = 0;
        for (const [scenarioIndex, scenario] of scenarios.entries()) {
          const steps = scenarioSteps[scenarioIndex]!;
          if (!steps.length) continue;
          await page.goto("about:blank");
          await page.goto(entryUrl);
          let passed = true;
          const visited = new Set<string>([page.url()]);
          for (const [stepIndex, step] of steps.entries()) {
            try {
              if (step.op === "preserve" && preservation) {
                const key = [viewIndex, scenarioIndex, stepIndex].join("/");
                const reading = await preserve(page, step);
                if (preservation.mode === "capture") preservation.readings.set(key, reading);
                else {
                  const original = preservation.readings.get(key);
                  if (!original) throw new Error("The original inspection did not reach this step");
                  const changed = step.properties.filter(property => reading[property] !== original[property]);
                  if (changed.length) throw new PreservationMismatch(changed);
                }
                preserved++;
              } else if (step.op !== "preserve") await stepThrough(page, step);
            } catch (error) {
              const message = error instanceof Error ? error.message.split("\n")[0]! : String(error);
              const node = await target(page, step.id).and(page.locator("[data-private], [data-private] *")).count() > 0;
              const interactions = node ? undefined : await page.evaluate(() =>
                (window as ScenarioWindow).__soluiScenarioInteractions).catch(() => undefined);
              diagnostics.push({ code: error instanceof PreservationMismatch ? "regression" : "scenario",
                id: step.id, requirement: scenario.requirement, step: stepIndex + 1,
                message: scenario.name + " / " + step.op + ": " + (node ? "Assertion failed for private content" : message),
                ...(!node && error instanceof EchoMismatch && { formField: error.field }),
                ...(interactions?.length && { interactions }) });
              passed = false;
              break;
            }
            if (!visited.has(page.url())) {
              visited.add(page.url());
              await capture();
            }
            if (step.op === "checkpoint") await capture(step.value);
          }
          if (passed) state = await capture();
          scenariosRun.push({ name: scenario.name, requirement: scenario.requirement, passed });
        }
        let accessibility: { tree?: string; truncated?: boolean; withheld?: string } | undefined;
        if (inspect?.accessibility) {
          const scope = inspect.id ? target(page, inspect.id) : page.locator("body");
          const present = await scope.count();
          if (!present || !await scope.isVisible()) accessibility = { withheld: "The inspection target is hidden or absent." };
          else if (await scope.evaluate(node => Boolean(node.closest("[data-private]") || node.querySelector("[data-private]")))) {
            accessibility = { withheld: "The inspection scope contains private content." };
          } else {
            const tree = await scope.ariaSnapshot();
            const lines = tree.split("\n");
            accessibility = { tree: lines.slice(0, inspect.limit ?? 60).join("\n").slice(0, 8000),
              truncated: lines.length > (inspect.limit ?? 60) || tree.length > 8000 };
          }
        }
        await context.close();
        const unique = [...new Map(diagnostics.map((entry) => [JSON.stringify(entry), entry])).values()];
        const details = (id?: string) => id ? source[id.split("--item--")[0]!] : undefined;
        const findings = unique.map(entry => {
          const sourceEntry = details(entry.id);
          const exception = exceptions.find(rule => rule.id === entry.id && rule.code === entry.code &&
            (!rule.page || rule.page === entry.page) && (rule.maxWidth === undefined || view.width <= rule.maxWidth));
          const clipped = !exception && entry.code === "horizontal-clipping" && sourceEntry?.kind === "text" && sourceEntry.explicitClip && entry.id
            ? { id: entry.id, property: "clip", expected: true, value: false,
              reason: "clip=true prevents wrapping and hides overflow. Setting it to false lets text wrap." }
            : undefined;
          const field = entry.formField;
          const writer = sourceEntry?.writes?.length === 1 ? sourceEntry.writes[0] : undefined;
          let echo;
          if (field?.action && field.name && writer?.id.startsWith("action/" + field.action + "/")) {
            if (writer.formField !== undefined && writer.formField !== field.name) {
              echo = { id: writer.id, property: "from", expected: writer.formField, value: field.name };
            } else if (writer.emptyAssignment) {
              echo = { id: writer.id, op: "declaration", expected: writer.emptyAssignment,
                value: "set " + writer.state + " from=" + JSON.stringify(field.name) + ";" };
            }
          }
          return { ...entry, source: sourceEntry?.location, file: sourceEntry?.file, requirement: entry.requirement ?? sourceEntry?.requirement,
            writes: entry.code === "scenario" ? sourceEntry?.writes : undefined,
            suggestion: clipped ?? echo,
            severity: exception ? "intentional" : entry.code === "sibling-overlap" ? "warning" : "error",
            ...(exception && { reason: exception.reason }) };
        });
        results.push({
          view,
          ...(inspect ? { elements: state.snapshot.map((node) => ({ ...node, source: details(node.id)?.location, file: details(node.id)?.file })),
            total: state.total, offset: inspect.offset ?? 0, page: state.page, accessibility } : {}),
          ...(!inspect && { manualAccessibility: [...manualAccessibility], accessibilityReview: [...accessibilityReview.values()] }),
          ...(preservation && { preserved }),
          scenarios: scenariosRun,
          diagnostics: findings,
        });
      }
      if (manifest) {
        if (!(await readFile(manifestPath)).equals(manifest)) throw new Error("The build changed during browser verification");
        await readPublishedFiles(dir, manifest, true);
      }
      return {
        passed: results.every(result => result.diagnostics.every(entry => entry.severity !== "error")),
        ...(build && !inspect && { build }),
        results,
        unverified: inspect
          ? ["accessibility audit", "interaction scenarios", "visual intent"]
          : ["subjective visual quality", "intent behind clipping or overflow", "manual accessibility", "interaction paths and browser states outside the supplied scenarios"],
      };
  } finally {
    await Promise.all([...browsers.values()].map(browser => browser.close()));
    server.close();
  }
}
