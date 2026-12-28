import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { argbFromHex, Hct, hexFromArgb, SchemeTonalSpot } from "@material/material-color-utilities";
import { type Element, type Scalar } from "./language.js";
import { fail, string } from "./values.js";

export const theme = "@layer solui-defaults {\n" + readFileSync(new URL("../styles/material.css", import.meta.url), "utf8") + "\n}";
const roles = [
  "primary", "onPrimary", "primaryContainer", "onPrimaryContainer",
  "secondary", "onSecondary", "secondaryContainer", "onSecondaryContainer",
  "tertiary", "onTertiary", "tertiaryContainer", "onTertiaryContainer",
  "surface", "onSurface", "onSurfaceVariant", "surfaceContainerLowest", "surfaceContainerLow",
  "surfaceContainer", "surfaceContainerHigh", "surfaceContainerHighest",
  "outline", "outlineVariant", "error", "onError", "errorContainer", "onErrorContainer",
  "inverseSurface", "inverseOnSurface",
] as const;
const colorNames = new Set<string>(roles);
const kebab = (key: string) => key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
const hexColor = /^#[\da-f]{6}$/i;
const cachedPalettes = new Map<string, string>();

export function palette(source: string, overrides: Element[]) {
  const seed = Hct.fromInt(argbFromHex(source));
  const key = source + JSON.stringify(overrides.map(({ id, props }) => [id, props]));
  const cached = cachedPalettes.get(key);
  if (cached) return cached;
  for (const node of overrides) {
    if (node.children.length || !colorNames.has(node.id) || !Object.keys(node.props).length) fail(node, "Expected a Material color role");
    for (const [mode, color] of Object.entries(node.props)) {
      if (!["light", "dark"].includes(mode) || typeof color !== "string" || !hexColor.test(color)) {
        fail(node, "Color overrides use light or dark and six-digit hex colors");
      }
    }
  }
  function scheme(mode: "light" | "dark") {
    const colors = new SchemeTonalSpot(seed, mode === "dark", 0);
    const tokens = roles.map(role => {
      const override = overrides.find(node => node.id === role)?.props[mode];
      return "--" + kebab(role) + ":" + (override ?? hexFromArgb(colors[role]));
    });
    return "color-scheme:" + mode + ";" + tokens.join(";");
  }
  const dark = scheme("dark");
  const css = [
    ":root{" + scheme("light") + "}",
    ':root[data-theme="dark"]{' + dark + "}",
    '@media(prefers-color-scheme:dark){:root[data-theme="auto"]{' + dark + "}}",
  ].join("\n");
  if (cachedPalettes.size >= 64) cachedPalettes.clear();
  cachedPalettes.set(key, css);
  return css;
}

const dimension = new Map(Object.entries({
  gap: "gap", padding: "padding", inlinePadding: "padding-inline", blockPadding: "padding-block",
  margin: "margin", radius: "border-radius", width: "inline-size", height: "block-size",
  minWidth: "min-inline-size", minHeight: "min-block-size", maxWidth: "max-inline-size", maxHeight: "max-block-size",
  size: "font-size", lineHeight: "line-height", spacing: "letter-spacing", basis: "flex-basis",
  x: "inset-inline-start", y: "inset-block-start",
}));
const numericLength = /^\d{1,4}(?:\.\d+)?(?:px|em|rem|vw|vh|%)$/;
const intrinsicLength = /^(?:auto|fit-content|max-content|min-content)$/;
const lengthToken = (value: Scalar) => typeof value === "number" ? value + "px" : String(value);

export function appMaxWidth(node: Element) {
  const value = node.props.maxWidth;
  if (value === undefined) return;
  const token = lengthToken(value);
  if (!numericLength.test(token)) fail({ ...node, location: node.values.maxWidth ?? node.location }, "Invalid length for app maxWidth");
  return token;
}

const colorProps = new Map(Object.entries({ bg: "background-color", color: "color", border: "border-color" }));
const enumerations = new Map<string, [string, string[]]>([
  ["align", ["align-items", ["start", "center", "end", "stretch", "baseline"]]],
  ["justify", ["justify-content", ["start", "center", "end", "space-between", "space-around", "space-evenly"]]],
  ["textAlign", ["text-align", ["start", "center", "end", "justify"]]],
  ["wrap", ["flex-wrap", ["wrap", "nowrap", "wrap-reverse"]]],
  ["direction", ["flex-direction", ["row", "column", "row-reverse", "column-reverse"]]],
  ["fit", ["object-fit", ["cover", "contain", "fill", "scale-down"]]],
  ["display", ["display", ["block", "inline", "flex", "grid", "inline-flex", "none"]]],
  ["overflow", ["overflow", ["auto", "hidden", "clip", "visible", "scroll"]]],
  ["position", ["position", ["static", "relative", "absolute"]]],
]);

export function styleProperty(node: Element, name: string, value: Scalar): string {
  if (dimension.has(name)) {
    const token = lengthToken(value);
    const offset = name === "x" || name === "y";
    if (!numericLength.test(offset && token.startsWith("-") ? token.slice(1) : token) &&
      !(offset ? token === "auto" : intrinsicLength.test(token))) {
      fail(node, "Invalid length for " + name);
    }
    return dimension.get(name) + ":" + token;
  }
  if (colorProps.has(name)) {
    if (typeof value !== "string" || !(colorNames.has(value) || hexColor.test(value) || value === "transparent")) {
      fail(node, "Expected a color role or six-digit hex color for " + name);
    }
    const color = colorNames.has(value) ? "var(--" + kebab(value) + ")" : value;
    return name === "border" ? "border:1px solid " + color : colorProps.get(name) + ":" + color;
  }
  const choices = enumerations.get(name);
  if (choices && typeof value === "string" && choices[1].includes(value)) return choices[0] + ":" + value;
  if (name === "font" && typeof value === "string" && /^[\w -]{1,80}$/.test(value)) return 'font-family:"' + value + '",sans-serif';
  if (name === "weight" && typeof value === "number" && value >= 1 && value <= 1000) return "font-weight:" + value;
  if (name === "opacity" && typeof value === "number" && value >= 0 && value <= 1) return "opacity:" + value;
  if (name === "grow" && typeof value === "number" && value >= 0 && value <= 100) return "flex-grow:" + value;
  if (name === "columns" && typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 24) {
    return "grid-template-columns:repeat(" + value + ",minmax(0,1fr))";
  }
  if (name === "layer" && typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= 10000) return "z-index:" + value;
  if (name === "elevation" && Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 3) return "box-shadow:var(--elevation-" + value + ")";
  return fail(node, "Unknown style property or invalid value for " + name);
}

const media = new Map([["compact", "(max-width:599px)"], ["medium", "(min-width:600px) and (max-width:839px)"], ["expanded", "(min-width:840px)"]]);

export function styleValues(node: Element | undefined, width: number, inline: Record<string, Scalar>) {
  const mode = width < 600 ? "compact" : width < 840 ? "medium" : "expanded";
  const values: Record<string, Scalar> = Object.create(null);
  for (const layer of [node?.props, node?.children.find(variant => variant.id === mode)?.props, inline]) {
    if (!layer) continue;
    for (const [key, value] of Object.entries(layer)) {
      if (key === "padding" || key === "inlinePadding" || key === "blockPadding") {
        if (typeof value !== "number" && !/(?:px|rem|em|vw|vh|%)$/.test(String(value))) continue;
        if (key !== "blockPadding") values.inlinePadding = value;
        if (key !== "inlinePadding") values.blockPadding = value;
      } else {
        values[key] = value;
      }
    }
  }
  return values;
}

export function styleDeclaration(node: Element) {
  const selector = '[data-style="' + node.id + '"]';
  function rules(block: Element) {
    const declarations = Object.entries(block.props).map(([key, value]) => styleProperty(block, key, value));
    return selector + "{" + declarations.join(";") + "}";
  }
  const used = new Set<string>();
  const variants = node.children.map(variant => {
    if (variant.kind !== "at" || !media.has(variant.id) || used.has(variant.id) || variant.children.length) {
      fail(variant, "Expected a unique at compact, at medium or at expanded override");
    }
    used.add(variant.id);
    return "@media" + media.get(variant.id) + "{" + rules(variant) + "}";
  });
  return [rules(node), ...variants].join("\n");
}

const icons = new Map<string, string>();
export function icon(node: Element, key = "icon") {
  const name = string(node, key);
  if (!name) return "";
  const cached = icons.get(name);
  if (cached) return cached;
  if (!/^[a-z0-9_]{1,64}$/.test(name)) fail(node, "Invalid Material icon name");
  let svg: string;
  try {
    const path = fileURLToPath(import.meta.resolve("@material-design-icons/svg/round/" + name + ".svg"));
    svg = readFileSync(path, "utf8").trim();
  } catch {
    return fail(node, "Unknown Material icon " + name);
  }
  const html = svg.replace("<svg ", '<svg class="icon" aria-hidden="true" focusable="false" fill="currentColor" ');
  icons.set(name, html);
  return html;
}
