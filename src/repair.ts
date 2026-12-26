import { compile, type SourceEntry } from "./compiler.js";
import { parse, type Scalar } from "./language.js";

export function locate(sourceMap: Record<string, SourceEntry>, id: string) {
  const [base, key, ...extra] = id.split("--item--");
  if (base && Object.hasOwn(sourceMap, base)) {
    const entry = sourceMap[base]!;
    if (key === undefined || (entry.repeat && /^[\w-]{1,128}$/.test(key) && !extra.length)) return entry;
  }
  throw new Error("Unknown rendered ID " + id);
}

export function replaceProperty(source: string, id: string, key: string, expected: Scalar, replacement: Scalar) {
  const { sourceMap } = compile(source);
  const entry = locate(sourceMap, id);
  const location = entry.values[key];
  if (!location) throw new Error("No explicit property " + key + " on " + id);
  const declaration = parse(source.slice(entry.location.start, entry.location.end));
  if (!Object.is(declaration.props[key], expected)) throw new Error("Property value changed since inspection");
  if (typeof replacement !== typeof expected || (typeof replacement === "number" && !Number.isFinite(replacement))) {
    throw new Error("Replacement must have the same scalar type");
  }
  const next = source.slice(0, location.start) + JSON.stringify(replacement) + source.slice(location.end);
  compile(next);
  const affected = Object.entries(sourceMap).filter(([, node]) => node.location.start === entry.location.start).map(([target]) => target);
  return { source: next, affected };
}
