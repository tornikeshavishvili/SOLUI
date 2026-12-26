import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { compile, type SourceEntry } from "./compiler.js";
import { parse, SourceError, type Location } from "./language.js";
import { fail, properties, string } from "./values.js";

type Document = { filename: string; requested: string; source: string; name: string; lines: number[] };
type Segment = { document: Document; offset: number; start: number; end: number };

function sourceLocation(document: Document, start: number, end: number): Location {
  let low = 0;
  let high = document.lines.length;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (document.lines[middle]! <= start) low = middle;
    else high = middle;
  }
  return { start, end, line: low + 1, column: start - document.lines[low]! + 1 };
}

export async function loadProject(input: string, changes: ReadonlyMap<string, string> = new Map()) {
  const entry = await realpath(input);
  const root = dirname(entry);
  const documents = new Map<string, Document>();
  const used = new Set<string>();
  const segments: Segment[] = [];
  const chunks: string[] = [];
  let length = 0;

  function add(document: Document, start: number, end: number) {
    if (end <= start) return;
    segments.push({ document, offset: start, start: length, end: length + end - start });
    chunks.push(document.source.slice(start, end));
    length += end - start;
    if (length > 4_000_000) throw new Error("Combined SOLUI source exceeds four million characters");
  }

  async function visit(filename: string, stack: string[], requested: string) {
    if (stack.includes(filename)) throw new Error("SOLUI include cycle at " + relative(root, filename));
    if (stack.length > 24 || used.size >= 1000) throw new Error("SOLUI project exceeds its include limit");
    if (used.has(filename)) throw new Error("Duplicate SOLUI include " + relative(root, filename));
    used.add(filename);
    const name = relative(root, filename).split(sep).join("/");
    const overridden = changes.get(name);
    if (overridden === undefined && (await stat(filename)).size > 16_000_000) throw new Error("Source file is too large: " + name);
    const source = overridden ?? await readFile(filename, "utf8");
    const document: Document = {
      filename, requested, name, source, lines: [0, ...[...source.matchAll(/\r\n|\n|\r/g)].map(match => match.index + match[0].length)],
    };
    documents.set(name, document);
    try {
      const tree = parse(source);
      let start = 0;
      let end = source.length;
      if (stack.length) {
        if (tree.kind !== "module") fail(tree, "Included files must declare a module");
        properties(tree, "version", "version");
        if (tree.props.version !== 1) fail(tree, "Supported module version is 1");
        start = tree.children[0]?.location.start ?? 0;
        end = tree.children.at(-1)?.location.end ?? 0;
      }
      for (const child of tree.children) {
        if (child.kind !== "include") continue;
        properties(child, "file", "file");
        const path = string(child, "file");
        if (child.children.length || !/^[^\\:\u0000]+\.solui$/i.test(path) || isAbsolute(path)) fail(child, "Expected a relative SOLUI include path");
        const checkPath = (target: string) => {
          const boundary = relative(root, target);
          if (!boundary || isAbsolute(boundary) || boundary === ".." || boundary.startsWith(".." + sep)) fail(child, "Include leaves the project directory");
        };
        const requested = resolve(dirname(filename), path);
        checkPath(requested);
        const destination = await realpath(requested).catch(() => fail(child, "Cannot read include " + path));
        checkPath(destination);
        add(document, start, child.location.start);
        chunks.push("\n");
        length++;
        await visit(destination, [...stack, filename], requested);
        chunks.push("\n");
        length++;
        start = child.location.end;
      }
      add(document, start, end);
    } catch (error) {
      if (error instanceof SourceError && !error.file) error.file = name;
      throw error;
    }
  }

  await visit(entry, [], resolve(input));
  const source = chunks.join("");
  function origin(location: Location) {
    let offset = 0;
    let high = segments.length;
    while (offset < high) {
      const middle = Math.floor((offset + high) / 2);
      if (segments[middle]!.end <= location.start) offset = middle + 1;
      else high = middle;
    }
    const segment = segments[offset];
    if (!segment || segment.start > location.start || segment.end < location.end) return;
    const shift = segment.offset - segment.start;
    return { file: segment.document.name, location: sourceLocation(segment.document, location.start + shift, location.end + shift) };
  }

  function materialize(mapped: SourceEntry): SourceEntry {
    const base = origin(mapped.location);
    return {
      ...mapped, location: base?.location ?? mapped.location, file: base?.file,
      instance: mapped.instance && (origin(mapped.instance)?.location ?? mapped.instance),
      instanceFile: mapped.instance && origin(mapped.instance)?.file,
      values: Object.fromEntries(Object.entries(mapped.values).map(([key, location]) => [key, origin(location)?.location ?? location])),
      writes: mapped.writes?.map(write => ({ ...write, ...origin(write.location) })),
    };
  }

  const app = (() => {
    try {
      return compile(source);
    } catch (error) {
      if (error instanceof SourceError) {
        const base = origin(error.location);
        if (base) throw new SourceError(error.message, base.location, base.file, error.detail && {
          hint: error.detail.hint,
          related: error.detail.related.map(item => origin(item.location) ?? item),
        });
      }
      throw error;
    }
  })();
  return {
    source, documents, app: { ...app, sourceMap: Object.fromEntries(Object.entries(app.sourceMap).map(([id, node]) => [id, materialize(node)])) },
    map: app.sourceMap, materialize, origin, entry: relative(root, entry).split(sep).join("/"),
    fingerprint: JSON.stringify([...documents].map(([filename, document]) => [filename, document.source])),
  };
}
