import { mkdir, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import { buildFile } from "./build.js";
import { readConfig } from "./config.js";
import { serve } from "./serve.js";
import { parseSuite, stepThrough } from "./verify.js";

type Box = {
  tag: string;
  rect: number[];
  visible: boolean;
  text: string;
  colors: string[];
  image?: { resource: string; width: number; height: number };
} | { private: true };

async function measure(page: Page, ids: string[]): Promise<Record<string, Box>> {
  return page.evaluate(async addresses => {
    await document.fonts.ready;
    const result: Record<string, Box> = {};
    for (const id of addresses) {
      const element = document.querySelector('[data-solui="' + id + '"]');
      if (!element) continue;
      if (element.closest("[data-private]")) {
        result[id] = { private: true };
        continue;
      }
      const { x, y, width, height } = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const image = element instanceof HTMLImageElement && element.currentSrc ? new URL(element.currentSrc) : undefined;
      result[id] = {
        tag: element.tagName.toLowerCase(),
        rect: [x, y, width, height].map(value => Math.round(value * 100) / 100),
        visible: width > 0 && height > 0 && style.visibility === "visible" && Number(style.opacity) > 0,
        text: [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE)
          .map(node => node.textContent).join("").trim().slice(0, 120),
        colors: [style.color, style.backgroundColor, style.fontSize],
        ...(image && element instanceof HTMLImageElement && { image: {
          resource: image.origin === location.origin ? image.pathname : "external",
          width: element.naturalWidth,
          height: element.naturalHeight,
        } }),
      };
    }
    return result;
  }, ids);
}

export async function compareImport(input: string, suitePath?: string) {
  const root = resolve(input);
  const metadata = await readConfig(join(root, "import-report.toon")) as {
    elements: { id: string }[];
    trustedScripts: string[];
  };
  if (!Array.isArray(metadata?.elements) || !Array.isArray(metadata.trustedScripts) ||
    !metadata.elements.every(element => typeof element?.id === "string" && /^[A-Za-z_][\w-]*$/.test(element.id))) {
    throw new Error("Expected a generated SOLUI import report.");
  }
  const ids = metadata.elements.map(({ id }) => id);
  const suite = parseSuite(await readConfig(suitePath ?? join(root, "scenarios.toon")));
  await mkdir(join(root, ".solui"), { recursive: true });
  const work = await mkdtemp(join(root, ".solui", "compare-"));
  const built = join(work, "app");
  const reference = join(root, ".solui", "reference");
  await buildFile(join(root, "app.solui"), built, {
    css: join(root, "imported.css"), assets: join(root, "assets"),
    ...(metadata.trustedScripts.length && { host: join(root, "host.js") }),
  });
  const app = await serve(built, 0);
  try {
    const original = await serve(reference, 0);
    try {
      const results = [];
      const browsers = { chromium, firefox, webkit };
      for (const view of suite.views) {
        const browser = await browsers[view.engine ?? "chromium"].launch();
        try {
          for (const scenario of [undefined, ...suite.scenarios]) {
            const first = await browser.newPage({ viewport: { width: view.width, height: view.height },
              colorScheme: view.scheme, forcedColors: view.forcedColors, locale: view.locale });
            const second = await browser.newPage({ viewport: { width: view.width, height: view.height },
              colorScheme: view.scheme, forcedColors: view.forcedColors, locale: view.locale });
            const errors: { side: string; message: string }[] = [];
            const pages = [{ page: first, url: original.url, side: "reference" }, { page: second, url: app.url, side: "solui" }];
            try {
              for (const { page, url, side } of pages) {
                page.on("pageerror", error => errors.push({ side, message: error.message.slice(0, 240) }));
                page.on("response", response => {
                  if (response.status() >= 400) {
                    errors.push({ side, message: response.status() + " " + new URL(response.url()).pathname });
                  }
                });
                await page.route("**/*", route => new URL(route.request().url()).origin === new URL(url).origin ?
                  route.continue() : route.abort("blockedbyclient"));
                await page.goto(url);
                if (metadata.trustedScripts.length) {
                  await page.waitForFunction(() => document.documentElement.hasAttribute("data-solui-import-ready"),
                    undefined, { timeout: 5000 }).catch(() => errors.push({ side, message: "The imported host did not finish loading." }));
                }
                if (view.textScale !== undefined) await page.evaluate(scale => {
                  document.documentElement.style.fontSize = (scale * 100) + "%";
                }, view.textScale);
              }
              for (const step of scenario?.steps ?? []) {
                if (step.op === "preserve") continue;
                for (const { page, side } of pages) {
                  try { await stepThrough(page, step); }
                  catch (error) {
                    errors.push({ side, message: error instanceof Error ? error.message.slice(0, 240) : String(error) });
                    break;
                  }
                }
                if (errors.length) break;
              }
              const [before, after] = await Promise.all([measure(first, ids), measure(second, ids)]);
              const differences = ids.flatMap(id => {
                const a = before[id];
                const b = after[id];
                if (a && "private" in a || b && "private" in b) return [];
                return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ id, reference: a, solui: b }];
              });
              results.push({ view, scenario: scenario?.name ?? "initial render", compared: ids.length,
                differences, errors });
            } finally {
              await Promise.all([first.close(), second.close()]);
            }
          }
        } finally { await browser.close(); }
      }
      return {
        passed: results.every(result => !result.errors.length && !result.differences.length),
        scope: "Packaged reference and SOLUI, local resources only",
        unverified: ["subjective visual quality", "unrecorded interactions", "external resources", "manual accessibility", "private elements"],
        results,
      };
    } finally { await new Promise<void>(done => original.server.close(() => done())); }
  } finally { await new Promise<void>(done => app.server.close(() => done())); }
}
