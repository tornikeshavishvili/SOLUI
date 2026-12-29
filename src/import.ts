import { readFile, mkdir, realpath, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";
import { stringifySrcset } from "srcset";
import { importAssets } from "./import-assets.js";
import { compile } from "./compiler.js";
import { readConfig, writeConfig } from "./config.js";
import { languageGuide } from "./guide.js";
import { allowedMarkupAttribute, allowedMarkupTag, imageCandidates, voidMarkup } from "./markup.js";
import { escape } from "./values.js";

type Attributes = Record<string, string>;
type ElementNode = { tag: string; attrs?: Attributes; children?: NativeNode[] };
type NativeNode = ElementNode | { text: string };
type Script = { src?: string; text?: string; module?: boolean };
type Stylesheet = { href?: string; text?: string; media?: string };
type DocumentInput = {
  title: string;
  lang?: string;
  dir?: string;
  htmlAttributes?: Attributes;
  bodyAttributes?: Attributes;
  styles: Stylesheet[];
  scripts: Script[];
  nodes: NativeNode[];
};
type NamedNode = { id: string; tag: string; attrs: Attributes; children: NamedChild[]; action?: string };
type NamedChild = NamedNode | { id: string; text: string };

const sourceLimit = 4 * 1024 * 1024;
const resourceAttributes = new Set(["src", "poster", "background"]);
const formatNotice = "Source styles and scripts can depend on browser, network and application state. Check the import report and replay representative user flows.";

function htmlElement(node: Tree.Node | undefined): node is Tree.Element {
  return !!node && "tagName" in node;
}

function attributes(node: Tree.Element): Attributes {
  return Object.fromEntries(node.attrs.map(attr => [attr.prefix ? attr.prefix + ":" + attr.name : attr.name, attr.value]));
}

function textContent(node: Tree.Element) {
  return node.childNodes.filter(child => "value" in child).map(child => (child as Tree.TextNode).value).join("");
}

function readHtml(source: string, name: string, report: (code: string, detail: string) => void): DocumentInput {
  const parsed = parse(source, { scriptingEnabled: true });
  const html = parsed.childNodes.find(htmlElement)!;
  const head = html.childNodes.find(child => htmlElement(child) && child.tagName === "head") as Tree.Element;
  const body = html.childNodes.find(child => htmlElement(child) && child.tagName === "body") as Tree.Element;
  const rootAttrs = attributes(html);
  const { lang, dir, ...htmlAttributes } = rootAttrs;
  const result: DocumentInput = { title: name, lang, dir, htmlAttributes,
    bodyAttributes: attributes(body), styles: [], scripts: [], nodes: [] };
  function visit(node: Tree.ChildNode, atHead = false, depth = 0): NativeNode | undefined {
    if (depth > 48) throw new Error("Imported document exceeds 48 levels.");
    if ("value" in node) return atHead ? undefined : { text: node.value };
    if (!htmlElement(node)) return undefined;
    const props = attributes(node);
    const tag = node.tagName;
    if (tag === "title" && atHead) {
      result.title = textContent(node).trim() || name;
      return;
    }
    if (tag === "meta" && atHead) {
      if (!(props.charset || props.name === "viewport")) report("head-metadata", props.name ?? props.property ?? "meta");
      return;
    }
    if (tag === "base") {
      if (props.href) report("original-base", props.href);
      return;
    }
    if (tag === "style" || tag === "link" && props.rel?.toLowerCase() === "stylesheet") {
      if (Object.hasOwn(props, "disabled")) report("disabled-stylesheet", props.href ?? "style");
      else result.styles.push({ ...(tag === "link" ? { href: props.href } : { text: textContent(node) }), media: props.media });
      return;
    }
    if (tag === "script") {
      if (props.type && !["module", "text/javascript", "application/javascript"].includes(props.type.toLowerCase())) {
        report("script-type", props.type);
      } else {
        result.scripts.push({ ...(props.src ? { src: props.src } : { text: textContent(node) }), module: props.type === "module" });
        if (Object.hasOwn(props, "async") || !atHead && !props.src) report("script-timing", props.src ?? "inline");
      }
      return;
    }
    if (atHead) { report("head-element", tag); return; }
    if (!allowedMarkupTag(tag)) {
      report("unsupported-element", tag);
      return;
    }
    return { tag, attrs: props, children: node.childNodes.flatMap(child => visit(child, false, depth + 1) ?? []) };
  }
  for (const node of head.childNodes) visit(node, true);
  result.nodes = body.childNodes.flatMap(node => visit(node) ?? []);
  return result;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function designAttributes(value: unknown): Attributes | undefined {
  if (value === undefined) return;
  if (!object(value) || Object.values(value).some(item => typeof item !== "string")) {
    throw new Error("Design attributes must be an object of strings.");
  }
  return value as Attributes;
}

function readDesign(value: unknown): DocumentInput {
  if (!object(value) || value.version !== 1 || typeof value.title !== "string" || !Array.isArray(value.nodes)) {
    throw new Error("Design input requires version: 1, a title, and a nodes array.");
  }
  const { title, lang, dir, nodes, styles = [], scripts = [], htmlAttributes, bodyAttributes } = value;
  if (lang !== undefined && typeof lang !== "string" || dir !== undefined && typeof dir !== "string" ||
    !Array.isArray(styles) || !Array.isArray(scripts)) throw new Error("Invalid design document metadata.");
  function node(item: unknown, depth = 0): NativeNode {
    if (depth > 48 || !object(item)) throw new Error("Expected a design node within 48 levels.");
    if (typeof item.text === "string" && Object.keys(item).length === 1) return { text: item.text };
    if (typeof item.tag !== "string" || !allowedMarkupTag(item.tag) ||
      item.children !== undefined && !Array.isArray(item.children) ||
      Object.keys(item).some(key => !["tag", "attrs", "children"].includes(key))) {
      throw new Error("Expected a design tag with optional attrs and children.");
    }
    return { tag: item.tag, attrs: designAttributes(item.attrs),
      children: (item.children ?? []).map((child: unknown) => node(child, depth + 1)) };
  }
  return { title, lang, dir, htmlAttributes: designAttributes(htmlAttributes), bodyAttributes: designAttributes(bodyAttributes),
    styles: styles.map(item => {
      if (typeof item !== "string") throw new Error("Design styles must name local CSS files.");
      return { href: item };
    }),
    scripts: scripts.map(item => {
      if (typeof item !== "string") throw new Error("Design scripts must name local JavaScript modules.");
      return { src: item, module: true };
    }),
    nodes: nodes.map(item => node(item)) };
}

export async function importProject(input: string, output: string, options: { trustedScripts?: boolean } = {}) {
  const entry = await realpath(input);
  if ((await stat(entry)).size > sourceLimit) throw new Error("Import input exceeds 4 MiB.");
  const extension = extname(entry).toLowerCase();
  if (![".html", ".htm", ".svg", ".json", ".toon"].includes(extension)) {
    throw new Error("Import accepts a local HTML, SVG, TOON or JSON document.");
  }
  const warnings = new Map<string, { code: string; detail: string; occurrences: number }>();
  function report(code: string, detail: string) {
    const safeDetail = detail.slice(0, 180);
    const key = code + "\0" + safeDetail;
    const previous = warnings.get(key);
    if (previous) previous.occurrences++;
    else if (warnings.size < 100) warnings.set(key, { code, detail: safeDetail, occurrences: 1 });
  }
  const exchange = extension === ".toon" || extension === ".json";
  const source = exchange ? readDesign(await readConfig(entry)) :
    readHtml(await readFile(entry, "utf8"), basename(entry, extension), report);
  const root = dirname(entry);
  const store = importAssets(root, report);
  const target = resolve(output);
  const ids = new Set(["document"]);
  let sequence = 0;
  const fileLinks: string[] = [];
  const checks: { id: string; tag: string; selector: string }[] = [];
  const namedElements: NamedNode[] = [];

  function identity(hint = "") {
    if (/^[A-Za-z_][\w-]{0,59}$/.test(hint) && !hint.includes("--item--") && !ids.has(hint)) {
      ids.add(hint);
      return hint;
    }
    let id: string;
    do { id = "ref" + ++sequence; } while (ids.has(id));
    ids.add(id);
    return id;
  }

  async function safeAttributes(props: Attributes, label: string) {
    const result: Attributes = Object.create(null);
    for (const [key, raw] of Object.entries(props)) {
      if (key.toLowerCase() === "srcset") {
        const candidates = (label === "img" || label === "source") && imageCandidates(raw);
        if (!candidates) { report("unsupported-source-set", label); continue; }
        const local = [];
        for (const candidate of candidates) {
          const asset = await store.include(candidate.url, "", "image");
          if (asset) local.push({ ...candidate, url: "assets/" + asset.path + asset.suffix });
        }
        if (local.length) result[key] = stringifySrcset(local, { strict: true });
        continue;
      }
      if (!allowedMarkupAttribute(key, raw)) { report("unsupported-attribute", label + "." + key); continue; }
      if (resourceAttributes.has(key) || label === "image" && ["href", "xlink:href"].includes(key)) {
        const asset = await store.include(raw);
        if (!asset) continue;
        result[key] = "assets/" + asset.path + asset.suffix;
      } else if (key === "style") result[key] = await store.inlineStyle(raw);
      else result[key] = raw;
    }
    return result;
  }

  async function nameNodes(nodes: NativeNode[], parent = "body", depth = 0): Promise<NamedChild[]> {
    if (depth > 48) throw new Error("Imported document exceeds 48 levels.");
    const named: NamedChild[] = [];
    let tagIndex = 0;
    for (const item of nodes) {
      if (ids.size > 9500) throw new Error("Imported document exceeds 9,500 declarations.");
      if ("text" in item) {
        if (item.text) named.push({ id: identity(), text: item.text });
        continue;
      }
      const props = await safeAttributes(item.attrs ?? {}, item.tag);
      const id = identity(props.id);
      const selector = parent + " > :nth-child(" + ++tagIndex + ")";
      if (checks.length < 120) checks.push({ id, tag: item.tag, selector });
      if (item.tag === "form") report("verify-form-submission", props.action ?? id);
      const children = await nameNodes(item.children ?? [], selector, depth + 1);
      const namedNode = { id, tag: item.tag, attrs: props, children };
      named.push(namedNode);
      namedElements.push(namedNode);
    }
    return named;
  }

  for (const style of source.styles) {
    const path = style.href ? (await store.include(style.href, "", "css"))?.path :
      style.text === undefined ? undefined : await store.addInline(style.text, "css");
    if (!path) continue;
    const media = style.media && !/[;{}]/.test(style.media) ? " " + style.media : "";
    fileLinks.push('@import url("assets/' + path + '")' + media + ";");
  }
  const scriptFiles: { path: string; module: boolean }[] = [];
  if (options.trustedScripts) {
    for (const script of source.scripts) {
      const path = script.src ? (await store.include(script.src, "", "script"))?.path :
        script.text ? await store.addInline(script.text, script.module ? "mjs" : "js") : undefined;
      if (path) scriptFiles.push({ path, module: !!script.module });
    }
  } else if (source.scripts.length) report("scripts-require-trust", String(source.scripts.length));

  const htmlAttrs = await safeAttributes(source.htmlAttributes ?? {}, "html");
  const bodyAttrs = await safeAttributes(source.bodyAttributes ?? {}, "body");
  const nodes = await nameNodes(source.nodes);
  const actions: string[] = [];
  if (!source.scripts.length) {
    const dialogs = new Map<string, string>();
    for (const node of namedElements) if (node.tag === "dialog" && node.attrs.id) dialogs.set(node.attrs.id, node.id);
    for (const node of namedElements) {
      const { command, commandfor, value, type } = node.attrs;
      const target = commandfor && dialogs.get(commandfor);
      const behavior = command === "show-modal" ? "open" : command === "close" && value === undefined ? "close" : undefined;
      if (node.tag !== "button" || !target || !behavior || (type && type !== "button")) continue;
      node.action = identity("command-" + node.id);
      actions.push("  action " + node.action + " { " + behavior + " " + target + "; }\n");
    }
  }
  let lang = source.lang || "en";
  try { new Intl.Locale(lang); }
  catch { report("invalid-document-language", lang); lang = "en"; }
  const dir = source.dir && ["ltr", "rtl", "auto"].includes(source.dir) ? source.dir : "ltr";
  const attrJson = (attrs: Attributes) => Object.keys(attrs).length ? " attrs=" + JSON.stringify(JSON.stringify(attrs)) : "";
  const literal = (key: string, attrs: Attributes) => attrs[key] === undefined ? "" : " " + key + "=" + JSON.stringify(attrs[key]);
  function declaration(node: NamedChild, level: number): string {
    const space = "  ".repeat(level);
    if ("text" in node) return space + "literal " + node.id + " " + JSON.stringify(node.text) + ";\n";
    const { lang: _lang, dir: _dir, ...attrs } = node.attrs;
    const element = space + "element " + node.id + " tag=" + JSON.stringify(node.tag) + attrJson(attrs) +
      (node.action ? " action=" + node.action : "") +
      literal("lang", node.attrs) + literal("dir", node.attrs);
    if (!node.children.length) return element + ";\n";
    return element + " {\n" + node.children.map(child => declaration(child, level + 1)).join("") + space + "}\n";
  }
  const { lang: _bodyLang, dir: _bodyDir, ...bodyProps } = bodyAttrs;
  const app = "app imported " + JSON.stringify(source.title) + " version=1 document=true lang=" + JSON.stringify(lang) +
    " dir=" + JSON.stringify(dir) + attrJson(htmlAttrs) + " {\n" + actions.join("") + "  page document " + JSON.stringify(source.title) +
    attrJson(bodyProps) + literal("lang", bodyAttrs) + literal("dir", bodyAttrs) + " {\n" +
    nodes.map(node => declaration(node, 2)).join("") + "  }\n}\n";
  compile(app);

  const style = fileLinks.join("\n") + "\n";
  const host = scriptFiles.map(({ path, module }) => module ? "await import(" + JSON.stringify("./assets/" + path) + ");" :
    "await new Promise((resolve, reject) => {\n" +
    "  const script = document.createElement('script');\n" +
    "  script.src = " + JSON.stringify("./assets/" + path) + ";\n" +
    "  script.onload = resolve;\n  script.onerror = reject;\n  document.head.append(script);\n});").join("\n") +
    '\ndocument.documentElement.setAttribute("data-solui-import-ready", "");\n';

  const htmlAttributes = (attrs: Attributes) => Object.entries(attrs).map(([key, value]) =>
    " " + key + '="' + escape(value) + '"').join("");
  function referenceNode(node: NamedChild): string {
    if ("text" in node) return escape(node.text);
    const open = "<" + node.tag + ' data-solui="' + node.id + '"' + htmlAttributes(node.attrs) + ">";
    if (voidMarkup.has(node.tag)) return open;
    const children = node.children.map(referenceNode).join("");
    const leadingNewline = (node.tag === "pre" || node.tag === "textarea") && children.startsWith("\n") ? "\n" : "";
    return open + leadingNewline + children + "</" + node.tag + ">";
  }
  const reference = '<!doctype html><html lang="' + escape(lang) + '" dir="' + escape(dir) + '" data-solui-document' + htmlAttributes(htmlAttrs) +
    '><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escape(source.title) +
    '</title><link rel="stylesheet" href="app.css">' + (scriptFiles.length ? '<script type="module" src="host.js"></script>' : "") +
    '</head><body data-solui="document" data-page="document"' + htmlAttributes(bodyAttrs) + ">" + nodes.map(referenceNode).join("") + "</body></html>\n";
  const reportData = { version: 1, input: basename(entry), format: extension.slice(1), declarations: ids.size - 1,
    assets: [...store.files.keys()], trustedScripts: scriptFiles.map(item => item.path), convertedActions: actions.length,
    review: [...warnings.values()], notes: formatNotice, elements: checks };
  const buildFlags = "--css imported.css --assets assets" + (scriptFiles.length ? " --host host.js" : "");
  const scripts = {
    build: "solui build app.solui .solui/site " + buildFlags,
    dev: "solui dev app.solui .solui/site " + buildFlags,
    verify: "npm run build && solui verify .solui/site scenarios.toon --summary",
    "compare:import": "solui compare-import .",
  };
  const guide = await languageGuide("onboarding");
  if (!("text" in guide)) throw new Error("Missing packaged SOLUI onboarding.");
  await mkdir(target);
  const write = (path: string, text: string) => writeFile(join(target, path), text, { flag: "wx" });
  await mkdir(join(target, "assets"));
  await mkdir(join(target, ".solui", "reference", "assets"), { recursive: true });
  for (const [path, contents] of store.files) {
    for (const directory of ["assets", ".solui/reference/assets"]) {
      const file = join(target, directory, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, contents, { flag: "wx" });
    }
  }
  await write("app.solui", app);
  await write("imported.css", style);
  await write(".solui/reference/index.html", reference);
  await write(".solui/reference/app.css", style);
  await write(".solui/reference/solui-assets.json", JSON.stringify(reportData.assets) + "\n");
  if (scriptFiles.length) {
    await write("host.js", host);
    await write(".solui/reference/host.js", host);
  }
  await write("package.json", JSON.stringify({ name: "solui-imported-app", private: true, engines: { node: ">=24" }, scripts }, null, 2) + "\n");
  await write(".gitignore", ".solui/site/\n.solui/compare-*/\n.env\nnode_modules/\n");
  await write("ONBOARDING.md", "# SOLUI onboarding\n\n" + guide.text + "\n");
  await write("AGENTS.md", "# Working on this import\n\nBefore editing, read ONBOARDING.md, README.md, app.solui, and import-report.toon. " +
    "Review imported CSS, assets and the trusted host when applicable. Run npm run verify and npm run compare:import for behavior and reference checks.\n");
  await write("README.md", "# Imported SOLUI app\n\nRun npm run dev with the SOLUI CLI installed. Edit app.solui and imported.css. " +
    "Review import-report.toon for the source mapping and unsupported features. Run npm run verify and npm run compare:import. " +
    "Add scenarios for custom behavior. Keep the reference document and linked assets for comparisons.\n");
  await writeConfig(join(target, "import-report.toon"), reportData);
  await writeConfig(join(target, "scenarios.toon"), {
    views: [{ width: 360, height: 780 }, { width: 1200, height: 800 }], scenarios: [],
  });
  return { directory: target, ...reportData, report: "import-report.toon" };
}
