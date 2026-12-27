import { readFile, realpath } from "node:fs/promises";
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
  regions: Record<string, { children: string; form?: boolean }>;
  actions: RuntimeConfig["actions"];
  initial: RuntimeConfig["initial"];
};

function browserLive() {
  const status = document.createElement("output");
  status.hidden = true;
  status.setAttribute("role", "status");
  document.body.append(status);
  let current = JSON.parse(document.querySelector("[data-solui-dev-revision]")!.getAttribute("data-solui-dev-revision")!) as Revision;

  function key(node: ChildNode) {
    if (!(node instanceof HTMLElement)) return;
    const direct = node.dataset.solui;
    if (direct) return direct;
    if (node.matches("label.field, fieldset.date-field")) {
      const field = node.querySelector<HTMLElement>("[data-solui]")?.dataset.solui;
      if (field) return field + "@label";
    }
    if (node instanceof HTMLOptionElement) return node.value + "@option";
  }

  function reconcile(parent: ParentNode, template: ParentNode) {
    const childNodes = Object.getOwnPropertyDescriptor(Node.prototype, "childNodes")!.get!;
    const existing = [...childNodes.call(parent) as NodeListOf<ChildNode>];
    const keyed = new Map<string, ChildNode>();
    const spare: ChildNode[] = [];
    for (const node of existing) {
      const id = key(node);
      if (id) keyed.set(id, node);
      else spare.push(node);
    }
    let before: ChildNode | null = existing[0] ?? null;
    for (const source of template.childNodes) {
      const id = key(source);
      const old = id ? keyed.get(id) : spare.shift();
      let next: ChildNode;
      if (old && old.nodeType === source.nodeType && old.nodeName === source.nodeName) {
        next = old;
        if (old instanceof HTMLElement && source instanceof HTMLElement) {
          const savedSelection = old instanceof HTMLSelectElement ? old.value : undefined;
          for (const attribute of [...old.attributes]) {
            if (!source.hasAttribute(attribute.name)) old.removeAttribute(attribute.name);
          }
          for (const attribute of [...source.attributes]) {
            if (old.getAttribute(attribute.name) !== attribute.value) old.setAttribute(attribute.name, attribute.value);
          }
          if (!(old instanceof HTMLTextAreaElement && old.value !== old.defaultValue)) reconcile(old, source);
          if (old instanceof HTMLSelectElement && savedSelection !== undefined &&
            [...old.options].some(option => option.value === savedSelection)) old.value = savedSelection;
        } else if (old.nodeValue !== source.nodeValue) old.nodeValue = source.nodeValue;
      } else next = source.cloneNode(true) as ChildNode;
      if (next !== before) Node.prototype.insertBefore.call(parent, next, before);
      before = next.nextSibling;
    }
    while (before) {
      const following = before.nextSibling;
      before.remove();
      before = following;
    }
  }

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
      const regions = new Map<HTMLElement, { children: DocumentFragment; form?: boolean }>();
      for (const [id, label] of Object.entries(revision.labels)) {
        if (Object.hasOwn(current.labels, id) && current.labels[id] === label) continue;
        const node = document.querySelector<HTMLElement>('[data-solui="' + id + '"]');
        if (!node) throw new Error("The preview no longer contains the edited element");
        updates.set(node, label);
      }
      for (const [id, region] of Object.entries(revision.regions)) {
        if (current.regions[id]?.children === region.children) continue;
        const element = document.querySelector<HTMLElement>('[data-solui="' + id + '"]');
        if (!element) throw new Error("The preview no longer contains the edited region");
        const template = document.createElement("template");
        template.innerHTML = region.children;
        regions.set(element, { children: template.content, form: region.form });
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
      const focused = document.activeElement;
      for (const [node, label] of updates) {
        const liveText = node.firstElementChild;
        const content = liveText?.hasAttribute("data-solui-status-text") ? liveText : node;
        content.textContent = label;
      }
      for (const [element, region] of regions) {
        if (region.form) reconcile(element, region.children);
        else element.replaceChildren(region.children);
      }
      document.dispatchEvent(new CustomEvent("solui:dev-update", { detail: { actions: revision.actions, initial: revision.initial } }));
      if (focused instanceof HTMLElement && focused.isConnected && focused !== document.activeElement) focused.focus({ preventScroll: true });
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
  let documents: { filename: string; requested: string; source: string }[] = [];
  let attachmentHashes: string[] = [];
  let building = false;

  async function rebuild() {
    const externalFiles = await Promise.all([options.css, options.host].map(path => path ? readFile(path) : Buffer.alloc(0)));
    const currentHashes = externalFiles.map(file => digest(file));
    if (!buildError && documents.length && currentHashes.every((value, index) => value === attachmentHashes[index])) {
      const same = await Promise.all(documents.map(async document =>
        await realpath(document.requested) === document.filename && await readFile(document.filename, "utf8") === document.source));
      if (same.every(Boolean)) return;
    }
    const project = await loadProject(input);
    const version = digest(JSON.stringify([project.fingerprint, ...currentHashes]));
    if (version === observed) {
      if (revision.version === version) buildError = undefined;
      return;
    }
    observed = version;
    const build = await prepareBuild(project.source, options, project.app);
    await publish(output, build);
    documents = [...project.documents.values()];
    attachmentHashes = currentHashes;
    const { files } = build.manifest;
    html = build.app.html;
    revision = {
      version, style: files["app.css"]!, labels: build.app.hotLabels, actions: build.app.hotActions,
      regions: build.app.hotRegions, initial: build.app.hotState,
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
