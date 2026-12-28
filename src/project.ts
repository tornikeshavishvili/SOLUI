import { open, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { compile, type SourceEntry } from "./compiler.js";
import { parse, SourceError, type Location } from "./language.js";
import { fail, properties, string } from "./values.js";

type Document = { filename: string; requested: string; source: string; name: string; lines: number[] };
type Segment = { document: Document; offset: number; start: number; end: number };

const maxFileBytes = 16_000_000;
const maxProjectBytes = 32_000_000;

function linesOf(source: string) {
  const lines = [0];
  const breaks = /\r\n|\n|\r/g;
  for (let line = breaks.exec(source); line; line = breaks.exec(source)) lines.push(breaks.lastIndex);
  return lines;
}

function checkSourceSize(size: number, remaining: number, name: string) {
  if (size > maxFileBytes) throw new Error("Source file is too large: " + name);
  if (size > remaining) throw new Error("SOLUI project exceeds 32 million source bytes while reading " + name);
}

async function readSource(filename: string, remaining: number, name: string) {
  if (!(await stat(filename)).isFile()) throw new Error("Expected a regular SOLUI source file: " + name);
  const file = await open(filename, "r");
  try {
    const info = await file.stat();
    if (!info.isFile()) throw new Error("Expected a regular SOLUI source file: " + name);
    checkSourceSize(info.size, remaining, name);
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of file.createReadStream({ autoClose: false, end: Math.min(maxFileBytes, remaining) })) {
      size += chunk.length;
      checkSourceSize(size, remaining, name);
      chunks.push(chunk);
    }
    return { source: Buffer.concat(chunks, size).toString("utf8"), size };
  } finally {
    await file.close();
  }
}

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

export async function loadProject(input: string, changes: ReadonlyMap<string, string> = new Map(), options?: Parameters<typeof compile>[1]) {
  const entry = await realpath(input);
  const root = dirname(entry);
  const documents = new Map<string, Document>();
  const used = new Set<string>();
  const segments: Segment[] = [];
  const chunks: string[] = [];
  let length = 0;
  let sourceBytes = 0;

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
    const remaining = maxProjectBytes - sourceBytes;
    const { source, size } = overridden === undefined ? await readSource(filename, remaining, name) :
      { source: overridden, size: Buffer.byteLength(overridden, "utf8") };
    if (overridden !== undefined) checkSourceSize(size, remaining, name);
    sourceBytes += size;
    try {
      const tree = parse(source);
      const document: Document = { filename, requested, name, source, lines: linesOf(source) };
      documents.set(name, document);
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
    // Property insertions follow their preceding token, including at a module's end.
    const insertion = location.start === location.end;
    while (offset < high) {
      const middle = Math.floor((offset + high) / 2);
      const end = segments[middle]!.end;
      if (end < location.start || end === location.start && !insertion) offset = middle + 1;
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
      return compile(source, options);
    } catch (error) {
      if (error instanceof SourceError) {
        const base = origin(error.location);
        if (base) throw new SourceError(error.message, base.location, base.file, error.detail && {
          ...error.detail,
          related: error.detail.related.map(item => origin(item.location) ?? item),
          ...(error.detail.edit && { edit: { ...error.detail.edit, location: base.location } }),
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
