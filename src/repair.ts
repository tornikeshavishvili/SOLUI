import { compile, type SourceEntry } from "./compiler.js";
import { parse, SourceError, type DiagnosticEdit, type Scalar } from "./language.js";

export function applyDiagnosticEdit(source: string, edit: DiagnosticEdit, choice: string) {
  if (!edit || !edit.location || typeof edit.expected !== "string" || !edit.expected ||
      typeof choice !== "string" || !choice || !Array.isArray(edit.choices) || !edit.choices.includes(choice)) {
    throw new Error("Choose one of the options in the compiler edit");
  }
  const { start, end } = edit.location;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
      start < 0 || end <= start || end > source.length || source.slice(start, end) !== edit.expected) {
    throw new Error("Diagnostic location changed since compilation");
  }
  let text: string;
  if (edit.kind === "value" && (edit.prefix === undefined || edit.prefix === "$form." || edit.prefix === "$state.")) {
    text = JSON.stringify((edit.prefix ?? "") + choice);
  } else if ((edit.kind === "identifier" && /^[a-zA-Z_][\w-]*$/.test(choice)) ||
             (edit.kind === "property" && /^@?[a-zA-Z_][\w-]*$/.test(choice))) {
    text = choice;
  } else {
    throw new Error("Invalid compiler edit spelling");
  }
  if (text === edit.expected) throw new Error("Diagnostic edit must change the source");
  return { source: source.slice(0, start) + text + source.slice(end), location: edit.location };
}

export function removeRedundantAssignment(source: string) {
  try {
    parse(source);
  } catch (error) {
    const candidate = error instanceof SourceError ? error.detail?.redundantAssignment : undefined;
    if (!candidate) throw error;
    const { start, end } = candidate.location;
    return { source: source.slice(0, start) + source.slice(end), removed: { ...candidate, expected: source.slice(start, end) } };
  }
  return undefined;
}

export function locate(sourceMap: Record<string, SourceEntry>, id: string) {
  const [base, key, ...extra] = id.split("--item--");
  if (base && Object.hasOwn(sourceMap, base)) {
    const entry = sourceMap[base]!;
    if (key === undefined || (entry.repeat && /^[\w-]{1,128}$/.test(key) && !extra.length)) return entry;
  }
  throw new Error("Unknown rendered ID " + id);
}

export function sourceEntry(source: string, id: string, sourceMap = compile(source).sourceMap): SourceEntry {
  if (id.startsWith("app/")) {
    const root = parse(source);
    if (root.kind !== "app" || id !== "app/" + root.id) throw new Error("Unknown app " + id);
    return { kind: root.kind, location: root.location, values: root.values };
  }
  if (id.startsWith("style/")) {
    const match = /^style\/([A-Za-z_][\w-]*)(?:\/(compact|medium|expanded))?$/.exec(id);
    if (!match) throw new Error("Invalid style address " + id);
    const style = parse(source).children.find(node => node.kind === "style" && node.id === match[1]);
    const node = match[2] ? style?.children.find(variant => variant.id === match[2]) : style;
    if (!node) throw new Error("Unknown style " + id);
    return { kind: node.kind, location: node.location, values: node.values, style: style!.id };
  }
  if (!id.startsWith("action/")) return locate(sourceMap, id);
  const match = /^action\/([A-Za-z_][\w-]*)\/(0|[1-9]\d*)$/.exec(id);
  if (!match) throw new Error("Invalid action step address " + id);
  const action = parse(source).children.find(node => node.kind === "action" && node.id === match[1]);
  const step = action?.children[Number(match[2])];
  if (!step) throw new Error("Unknown action step " + id);
  return { kind: step.kind, location: step.location, values: step.values, binding: step.id };
}

export function replaceDeclaration(source: string, id: string, expected: string, replacement: string | null) {
  const { sourceMap } = compile(source);
  const entry = sourceEntry(source, id, sourceMap);
  const { start, end } = entry.location;
  const original = source.slice(start, end);
  if (original !== expected) throw new Error("Declaration changed since inspection");
  if (replacement !== null && parse(replacement).id !== parse(original).id) throw new Error("Declaration replacement must preserve its ID");
  const next = source.slice(0, start) + (replacement ?? "") + source.slice(end);
  compile(next);
  const affected = Object.entries(sourceMap).filter(([, node]) => node.location.start >= start && node.location.end <= end).map(([target]) => target);
  if (id.startsWith("action/")) affected.unshift(id);
  if (id.startsWith("style/")) {
    for (const [target, node] of Object.entries(sourceMap)) if (node.style === entry.style) affected.push(target);
  }
  return { source: next, affected, edit: { start, end, text: replacement ?? "" } };
}

export function replaceProperty(source: string, id: string, key: string, expected: Scalar | null, replacement: Scalar | null) {
  const { sourceMap } = compile(source);
  const entry = sourceEntry(source, id, sourceMap);
  const location = entry.values[key];
  const declaration = parse(source.slice(entry.location.start, entry.location.end));
  if (!/^@?[a-zA-Z_][\w-]*$/.test(key)) throw new Error("Invalid property name");
  if (!Object.is(declaration.props[key] ?? null, expected)) throw new Error("Property value changed since inspection");
  if (replacement === null && expected === null) throw new Error("Patch cannot remove an absent property");
  if (typeof replacement === "number" && !Number.isFinite(replacement)) throw new Error("Expected a finite number");
  let start: number;
  let end: number;
  let text: string;
  if (replacement === null) {
    const assignment = declaration.assignments[key]!;
    start = entry.location.start + assignment.start;
    end = entry.location.start + assignment.end;
    text = "";
  } else if (location) {
    start = location.start;
    end = location.end;
    text = JSON.stringify(replacement);
  } else {
    const headerEnd = Math.max(declaration.identifier.end, ...Object.values(declaration.values).map(value => value.end));
    start = end = entry.location.start + headerEnd;
    text = " " + key + "=" + JSON.stringify(replacement);
  }
  const next = source.slice(0, start) + text + source.slice(end);
  compile(next);
  const affected = Object.entries(sourceMap).filter(([, node]) =>
    entry.kind === "app" || node.location.start === entry.location.start || node.writes?.some(write => write.id === id) ||
    id.startsWith("style/") && node.style === entry.style).map(([target]) => target);
  if (id.startsWith("action/")) affected.unshift(id);
  return { source: next, affected, edit: { start, end, text } };
}
