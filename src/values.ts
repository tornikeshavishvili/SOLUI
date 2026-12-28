import { SourceError, type Element, type Scalar } from "./language.js";

export function fail(node: Element, message: string): never {
  throw new SourceError(message, node.location);
}

export const escape = (value: Scalar) => String(value).replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export function properties(node: Element, allowed: string, required = "", hints?: ReadonlyMap<string, string>,
  unavailableChoice?: string) {
  const names = allowed.split(" ");
  for (const key of Object.keys(node.props)) {
    if (names.includes(key)) continue;
    const assignment = node.assignments[key];
    const value = node.values[key];
    const writtenKey = assignment && value && assignment.start + key.length <= value.start;
    const location = writtenKey
      ? { ...assignment, end: assignment.start + key.length }
      : assignment ?? node.location;
    const choices = allowed ? names.slice(0, 12) : [];
    const remaining = allowed ? names.length - choices.length : 0;
    const hint = hints?.get(key) ?? (choices.length
      ? "Recognized properties include " + choices.join(", ") + (remaining ? " and " + remaining + " more." : ".")
      : "This declaration accepts no properties.");
    const available = names.filter(name => name && name !== unavailableChoice && !Object.hasOwn(node.props, name));
    throw new SourceError("Unknown property " + key + " on " + node.kind, location, undefined, {
      hint, related: [{ location: node.identifier }],
      property: { name: key, choices, remaining },
      ...(writtenKey && available.length && { edit: { location, expected: key, kind: "property", choices: available } }),
    });
  }
  for (const key of required.split(" ").filter(Boolean)) {
    if (!Object.hasOwn(node.props, key)) fail(node, "Missing property " + key + " on " + node.kind);
  }
}

export function string(node: Element, key: string, fallback = "") {
  const value = node.props[key] ?? fallback;
  if (typeof value !== "string") fail(node, key + " must be text or an ID");
  return value;
}

export function flag(node: Element, key: string) {
  const value = node.props[key] ?? false;
  if (typeof value !== "boolean") fail(node, key + " must be true or false");
  return value;
}
