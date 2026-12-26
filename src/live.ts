import { readFile } from "node:fs/promises";
import { setInterval } from "node:timers";
import { digest, prepareBuild, publish, type BuildOptions } from "./build.js";
import { loadProject } from "./project.js";
import { serve, type ApiHandler } from "./serve.js";
import type { RuntimeConfig } from "./runtime.js";

type Revision = {
  version: string;
  compatibility: string;
  style: string;
  labels: Record<string, string>;
  actions: RuntimeConfig["actions"];
};

function browserLive() {
  const status = document.createElement("output");
  status.hidden = true;
  status.setAttribute("role", "status");
  document.body.append(status);
  let current = JSON.parse(document.querySelector("[data-solui-dev-revision]")!.getAttribute("data-solui-dev-revision")!) as Revision;

  async function update() {
    try {
      const response = await fetch("/__solui/revision");
      if (!response.ok) return;
      const revision = await response.json() as Revision & { buildError?: boolean };
      if (revision.buildError) {
        status.textContent = "Build failed. The preview still shows the last successful build.";
        status.hidden = false;
        return;
      }
      if (revision.version === current.version) {
        status.hidden = true;
        return;
      }
      if (revision.compatibility !== current.compatibility) {
        status.textContent = "The app structure changed. Reload the preview to apply this build.";
        status.hidden = false;
        return;
      }
      const updates = new Map<HTMLElement, string>();
      for (const [id, label] of Object.entries(revision.labels)) {
        if (Object.hasOwn(current.labels, id) && current.labels[id] === label) continue;
        const node = document.querySelector<HTMLElement>('[data-solui="' + id + '"]');
        if (!node) throw new Error("The preview no longer contains the edited element");
        updates.set(node, label);
      }
      if (revision.style !== current.style) {
        const previous = document.querySelector<HTMLLinkElement>('link[href^="app.css"]')!;
        const next = previous.cloneNode(false) as HTMLLinkElement;
        next.href = "app.css?revision=" + revision.style;
        await new Promise<void>((resolve, reject) => {
          next.onload = () => resolve();
          next.onerror = reject;
          previous.after(next);
        }).catch(error => {
          next.remove();
          throw error;
        });
        previous.remove();
      }
      for (const [node, label] of updates) node.textContent = label;
      document.dispatchEvent(new CustomEvent("solui:dev-actions", { detail: revision.actions }));
      current = revision;
      status.hidden = true;
    } catch {
      status.textContent = "Could not apply the latest preview update.";
      status.hidden = false;
    } finally {
      setTimeout(update, 350);
    }
  }

  void update();
}

export async function watchApp(input: string, output: string, port: number, options: BuildOptions = {}, api?: ApiHandler) {
  let revision: Revision;
  let html: string;
  let buildError: boolean | undefined;
  let observed: string | undefined;
  let building = false;

  async function rebuild() {
    const project = await loadProject(input);
    const externalFiles = await Promise.all([options.css, options.host].map(path => path ? readFile(path) : Buffer.alloc(0)));
    const version = digest(JSON.stringify([project.fingerprint, ...externalFiles.map(file => digest(file))]));
    if (version === observed) {
      if (revision.version === version) buildError = undefined;
      return;
    }
    observed = version;
    const build = await prepareBuild(project.source, options, project.app);
    await publish(output, build);
    const { files } = build.manifest;
    html = build.app.html;
    revision = {
      version, style: files["app.css"]!, labels: build.app.hotLabels, actions: build.app.hotActions,
      compatibility: digest(JSON.stringify([build.app.compatibleHtml, build.app.runtimeShape, files["host.js"],
        Object.entries(files).filter(([name]) => name.startsWith("assets/"))])),
    };
    buildError = undefined;
  }

  await rebuild();
  const preview = await serve(output, port, api, {
    script: "(" + browserLive.toString() + ")();",
    get: () => ({ ...revision, buildError }),
    html: () => html,
  });
  const timer = setInterval(async () => {
    if (building) return;
    building = true;
    try {
      await rebuild();
    } catch {
      buildError = true;
    } finally {
      building = false;
    }
  }, 250);
  preview.server.on("close", () => clearInterval(timer));
  return preview;
}
