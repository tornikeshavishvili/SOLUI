import { lstat, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join, posix, relative, sep } from "node:path";
import { init, parse as moduleImports } from "es-module-lexer";
import postcss from "postcss";
import parseValue, { type Node } from "postcss-value-parser";
import { mediaType, validAssetPath } from "./assets.js";

type Report = (code: string, detail: string) => void;
type AssetKind = "asset" | "css" | "script" | "image";
const fileLimit = 16 * 1024 * 1024;
const totalLimit = 64 * 1024 * 1024;

function reference(value: string, from: string) {
  const match = /^([^?#]*)(.*)$/.exec(value.trim())!;
  let part: string;
  try { part = decodeURIComponent(match[1]!); }
  catch { return undefined; }
  if (!part || part.includes("\\") || part.startsWith("//") || /^[a-z0-9+.-]+:/i.test(part)) return undefined;
  const path = posix.normalize(part.startsWith("/") ? part.slice(1) : posix.join(posix.dirname(from), part));
  if (!validAssetPath(path)) return undefined;
  return { path, suffix: match[2]! };
}

export function importAssets(root: string, report: Report) {
  const files = new Map<string, Buffer>();
  const visited = new Set<string>();
  const failed = new Set<string>();
  let bytes = 0;

  async function load(path: string) {
    const file = join(root, path);
    try {
      const canonical = await realpath(file);
      const local = relative(root, canonical);
      if (isAbsolute(local) || local === ".." || local.startsWith(".." + sep)) {
        report("asset-boundary", path);
        return;
      }
      const entry = await lstat(file);
      if (!entry.isFile() || entry.size > fileLimit || bytes + entry.size > totalLimit || visited.size > 1000) {
        report("asset-limit", path);
        return;
      }
      const data = await readFile(canonical);
      bytes += data.length;
      return data;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      report("missing-asset", path);
    }
  }

  function resolve(value: string, from: string, kind: AssetKind) {
    const ref = reference(value, from);
    if (!ref || (kind === "css" && !/\.css$/i.test(ref.path)) ||
      (kind === "script" && !/\.(?:m?js|json)$/i.test(ref.path)) ||
      (kind === "asset" && /\.(?:m?js|json)$/i.test(ref.path)) ||
      (kind === "image" && !mediaType(ref.path)?.startsWith("image/"))) {
      report("unpackaged-reference", value);
      return;
    }
    return ref;
  }

  async function include(value: string, from = "", kind: AssetKind = "asset") {
    const ref = resolve(value, from, kind);
    if (!ref || failed.has(ref.path)) return;
    if (visited.has(ref.path)) return ref;
    visited.add(ref.path);
    if (visited.size > 1000) {
      report("asset-limit", ref.path);
      failed.add(ref.path);
      return;
    }
    const data = await load(ref.path);
    if (!data) {
      failed.add(ref.path);
      return;
    }
    if (kind === "css") files.set(ref.path, Buffer.from(await css(data.toString("utf8"), ref.path)));
    else if (kind === "script" && !ref.path.endsWith(".json")) {
      files.set(ref.path, Buffer.from(await javascript(data.toString("utf8"), ref.path)));
    } else files.set(ref.path, data);
    return ref;
  }

  function relativeURL(path: string, from: string) {
    return posix.relative(posix.dirname(from), path);
  }

  async function urlTokens(value: string, from: string, htmlAttribute = false, isImport = false) {
    const parsed = parseValue(value);
    const references: Node[] = [];
    if (isImport) {
      const first = parsed.nodes.find(node => node.type !== "space" && node.type !== "comment");
      if (first?.type === "string") references.push(first);
    }
    parsed.walk(node => {
      if (node.type === "function" && node.value.toLowerCase() === "url") {
        const address = node.nodes.find(item => item.type === "string" || item.type === "word");
        if (address) references.push(address);
        return false;
      }
    });
    for (const node of references) {
      if (node.value.startsWith("#") || /^data:image\/(?:png|gif|jpeg|webp|avif);base64,/i.test(node.value)) continue;
      const ref = await include(node.value, from, isImport || /\.css(?:[?#]|$)/i.test(node.value) ? "css" : "asset");
      if (ref) node.value = (htmlAttribute ? "assets/" + ref.path : relativeURL(ref.path, from)) + ref.suffix;
    }
    return parsed.toString();
  }

  async function css(text: string, path: string) {
    const styles = postcss.parse(text, { from: path });
    const pending: (() => Promise<void>)[] = [];
    styles.walkDecls(declaration => {
      pending.push(async () => { declaration.value = await urlTokens(declaration.value, path); });
    });
    styles.walkAtRules("import", rule => {
      pending.push(async () => { rule.params = await urlTokens(rule.params, path, false, true); });
    });
    for (const update of pending) await update();
    return styles.toString();
  }

  async function javascript(text: string, path: string) {
    await init;
    let imports;
    try { [imports] = moduleImports(text, path); }
    catch {
      report("script-syntax-needs-review", path);
      return text;
    }
    const edits: { start: number; end: number; value: string }[] = [];
    for (const item of imports) {
      if (item.type === "import-meta") continue;
      if (!item.specifier || item.type === "dynamic" && item.glob || !/^(?:\.\/|\.\.\/|\/)/.test(item.specifier)) {
        report("script-import-needs-review", item.specifier ?? path);
        continue;
      }
      const ref = await include(item.specifier, path, "script");
      if (!ref || !item.specifier.startsWith("/")) continue;
      const rebased = relativeURL(ref.path, path);
      const replacement = (rebased.startsWith("../") ? rebased : "./" + rebased) + ref.suffix;
      edits.push({ start: item.start, end: item.end, value: item.type === "dynamic" ? JSON.stringify(replacement) : replacement });
    }
    for (const { start, end, value } of edits.reverse()) text = text.slice(0, start) + value + text.slice(end);
    return text;
  }

  let generated = 0;
  async function addInline(text: string, kind: "css" | "js" | "mjs") {
    let path: string;
    do { path = "solui-imported-" + ++generated + "." + kind; }
    while (files.has(path) || await lstat(join(root, path)).then(() => true, () => false));
    visited.add(path);
    files.set(path, Buffer.from(kind === "css" ? await css(text, path) : await javascript(text, path)));
    return path;
  }

  return { files, include, addInline, inlineStyle: (style: string) => urlTokens(style, "", true) };
}
