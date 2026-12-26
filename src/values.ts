import { SourceError, type Element, type Scalar } from "./language.js";

export function fail(node: Element, message: string): never {
  throw new SourceError(message, node.location);
}

export const escape = (value: Scalar) => String(value).replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export function properties(node: Element, allowed: string, required = "") {
  const names = allowed.split(" ");
  for (const key of Object.keys(node.props)) {
    if (!names.includes(key)) fail(node, "Unknown property " + key + " on " + node.kind);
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
