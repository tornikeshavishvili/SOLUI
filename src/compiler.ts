import { parse, SourceError, type Element, type Location, type Scalar } from "./language.js";
import { browserRuntime } from "./runtime.js";

export type SourceEntry = {
  kind: string;
  location: Location;
  values: Record<string, Location>;
  instance?: Location;
};
type Config = {
  initial: Record<string, Scalar>;
  actions: Record<string, Pick<Element, "kind" | "id" | "props">[]>;
  pages: string[];
};

function fail(node: Element, message: string): never {
  throw new SourceError(message, node.location);
}

const escape = (value: Scalar) => String(value).replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

function properties(node: Element, allowed: string, required = "") {
  const names = allowed.split(" ");
  for (const key of Object.keys(node.props)) {
    if (!names.includes(key)) fail(node, "Unknown property " + key + " on " + node.kind);
  }
  for (const key of required.split(" ").filter(Boolean)) {
    if (!Object.hasOwn(node.props, key)) fail(node, "Missing property " + key + " on " + node.kind);
  }
}

function string(node: Element, key: string, fallback = "") {
  const value = node.props[key] ?? fallback;
  if (typeof value !== "string") fail(node, key + " must be text or an ID");
  return value;
}

function flag(node: Element, key: string) {
  const value = node.props[key] ?? false;
  if (typeof value !== "boolean") fail(node, key + " must be true or false");
  return value;
}

const definitions = new Set(["state", "action", "component"]);
const visual = new Set(["page", "nav", "stack", "row", "card", "form", "heading", "text", "input", "button", "link", "use", "when"]);
const containers = new Set(["page", "nav", "stack", "row", "card", "form", "when"]);
const layout = new Set(["stack", "row", "card", "form", "text"]);

export function compile(source: string) {
  const root = parse(source);
  if (root.kind !== "app") fail(root, "Root must be an app");
  properties(root, "version title lang dir theme accent", "version title");
  if (root.props.version !== 1) fail(root, "Supported language version is 1");
  const direction = string(root, "dir", "ltr");
  const theme = string(root, "theme", "light");
  const accent = string(root, "accent", "#6750a4");
  const lang = string(root, "lang", "en");
  if (!["ltr", "rtl", "auto"].includes(direction)) fail(root, "Invalid text direction");
  if (!["light", "dark", "auto"].includes(theme)) fail(root, "Invalid theme");
  if (!/^#[0-9a-f]{6}$/i.test(accent)) fail(root, "Accent must be a six-digit hex color");
  if (!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(lang)) fail(root, "Invalid language tag");
  const config: Config = { initial: Object.create(null), actions: Object.create(null), pages: [] };
  const components = new Map<string, Element>();
  const sourceMap: Record<string, SourceEntry> = Object.create(null);
  const cssOverrides: string[] = [];
  const formInputs = new Map<string, Set<string>>();
  const globalIds = new Set([root.id]);
  for (const node of root.children) {
    if (globalIds.has(node.id)) fail(node, "Duplicate top-level ID " + node.id);
    globalIds.add(node.id);
    if (node.kind === "state") {
      properties(node, "value", "value");
      if (node.children.length) fail(node, "State cannot contain children");
      config.initial[node.id] = node.props.value!;
    } else if (node.kind === "component") {
      properties(node, "");
      if (node.children.length !== 1 || node.children[0]?.kind === "page") fail(node, "Component requires one visual root");
      components.set(node.id, node);
    } else if (node.kind === "action") {
      properties(node, "");
      if (!node.children.length) fail(node, "Action requires at least one step");
      config.actions[node.id] = node.children;
    } else if (node.kind === "page") {
      config.pages.push(node.id);
    } else if (node.kind !== "nav") {
      fail(node, "App children must be pages, navigation, state, actions or components");
    }
  }
  if (!config.pages.length) fail(root, "App requires at least one page");
  const stateExists = (node: Element, target: string) => {
    if (!Object.hasOwn(config.initial, target)) fail(node, "Unknown state " + target);
  };
  for (const action of root.children.filter((node) => node.kind === "action")) {
    for (const step of action.children) {
      if (step.children.length) fail(step, "Action step cannot contain children");
      switch (step.kind) {
        case "set":
          properties(step, "value from");
          stateExists(step, step.id);
          if (Object.hasOwn(step.props, "value") === Object.hasOwn(step.props, "from")) fail(step, "Set requires exactly one of value or from");
          if (step.props.from !== undefined) string(step, "from");
          break;
        case "go":
          properties(step, "");
          if (!config.pages.includes(step.id)) fail(step, "Unknown page " + step.id);
          break;
        case "emit":
          properties(step, "");
          break;
        default:
          fail(step, "Unknown action step " + step.kind);
          break;
      }
    }
    config.actions[action.id] = action.children.map(({ kind, id, props }) => ({ kind, id, props }));
  }

  let renderedCount = 0;
  function render(node: Element, id: string, path: string[], instance?: Location, parent?: string, formId?: string): string {
    if (++renderedCount > 10000) fail(node, "Maximum expanded element count is 10000");
    if (!visual.has(node.kind)) fail(node, "Unknown visual element " + node.kind);
    if (node.kind === "page" && parent) fail(node, "Pages must be top-level");
    if (node.kind === "form" && formId) fail(node, "Forms cannot be nested");
    if (Object.hasOwn(sourceMap, id) || (parent && globalIds.has(id))) fail(node, "Duplicate rendered ID " + id);
    sourceMap[id] = { kind: node.kind, location: node.location, values: node.values, ...(instance && { instance }) };
    if (node.kind === "use") {
      properties(node, "component", "component");
      if (node.children.length) fail(node, "Component instances cannot contain children");
      const name = string(node, "component");
      const component = components.get(name);
      if (!component) fail(node, "Unknown component " + name);
      if (path.includes(name) || path.length >= 16) fail(node, "Recursive or excessively nested component " + name);
      const child = component.children[0]!;
      return '<div data-solui="' + id + '">' + render(child, id + "--" + child.id, [...path, name], instance ?? node.location, "use", formId) + "</div>";
    }
    if (!containers.has(node.kind) && node.children.length) fail(node, node.kind + " cannot contain children");
    const attrs = ' data-solui="' + id + '"';
    const action = () => {
      const name = string(node, "action");
      if (!Object.hasOwn(config.actions, name)) fail(node, "Unknown action " + name);
      for (const step of config.actions[name]!) {
        if (step.kind === "set" && typeof step.props.from === "string" &&
          !formInputs.get(id)?.has(step.props.from)) fail(node, "Action " + name + " requires form input " + step.props.from);
      }
      return ' data-action="' + name + '"';
    };
    const page = () => {
      const name = string(node, "to");
      if (!config.pages.includes(name)) fail(node, "Unknown page " + name);
      return name;
    };
    const inner = () => node.children.map((child) =>
      render(child, path.length ? id + "--" + child.id : child.id, path, instance, node.kind, node.kind === "form" ? id : formId)).join("\n");
    const label = () => escape(string(node, "label"));
    const layoutProps = layout.has(node.kind) ? " gap maxWidth clip" : "";
    if (layoutProps) {
      const rules: string[] = [];
      for (const [prop, css] of [["gap", "gap"], ["maxWidth", "max-inline-size"]] as const) {
        const value = node.props[prop];
        if (value === undefined) continue;
        if (typeof value !== "number" || value < 0 || value > 4096) fail(node, prop + " must be a number from 0 to 4096");
        rules.push(css + ":" + value + "px");
      }
      if (flag(node, "clip")) rules.push("white-space:nowrap", "overflow:hidden");
      if (rules.length) cssOverrides.push('[data-solui="' + id + '"]{' + rules.join(";") + "}");
    }
    switch (node.kind) {
      case "page":
        properties(node, "title", "title");
        return "<main" + attrs + ' data-page="' + id + '" tabindex="-1"' + (id === config.pages[0] ? "" : " hidden") + ' aria-label="' + escape(string(node, "title")) + '">' + inner() + "</main>";
      case "nav":
        properties(node, "label", "label");
        return "<nav" + attrs + ' aria-label="' + label() + '">' + inner() + "</nav>";
      case "stack":
      case "row":
      case "card":
        properties(node, "variant" + layoutProps);
        if (!["default", "outlined"].includes(string(node, "variant", "default"))) fail(node, "Unknown variant");
        return '<div class="' + node.kind + " " + string(node, "variant", "default") + '"' + attrs + ">" + inner() + "</div>";
      case "form": {
        properties(node, "action" + layoutProps, "action");
        formInputs.set(id, new Set());
        const children = inner();
        return '<form class="stack"' + attrs + action() + ">" + children + "</form>";
      }
      case "when": {
        properties(node, "state equals", "state equals");
        const state = string(node, "state");
        stateExists(node, state);
        const expected = node.props.equals!;
        return '<div class="stack"' + attrs + ' data-when="' + state + '" data-equals="' +
          escape(JSON.stringify(expected)) + '"' + (config.initial[state] === expected ? "" : " hidden") + ">" + inner() + "</div>";
      }
      case "heading": {
        properties(node, "label level", "label");
        const level = node.props.level ?? 1;
        if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > 6) fail(node, "Heading level must be 1–6");
        return "<h" + level + attrs + ">" + label() + "</h" + level + ">";
      }
      case "text": {
        properties(node, "label bind live" + layoutProps);
        const bind = string(node, "bind");
        if (node.props.bind !== undefined) stateExists(node, bind);
        return "<p" + attrs + (bind ? ' data-bind="' + bind + '"' : "") + (flag(node, "live") ? ' role="status"' : "") + ">" +
          (bind ? escape(config.initial[bind]!) : label()) + "</p>";
      }
      case "input": {
        properties(node, "label type required name", "label");
        const type = string(node, "type", "text");
        if (!["text", "email", "tel", "date", "number", "search"].includes(type)) fail(node, "Unsupported input type " + type);
        const name = string(node, "name", id);
        const form = formId && formInputs.get(formId);
        if (form) {
          if (form.has(name)) fail(node, "Duplicate form field name " + name);
          form.add(name);
        }
        return '<label class="field">' + label() + '<input' + attrs + ' name="' + escape(name) + '" type="' + type + '"' + (flag(node, "required") ? " required" : "") + "></label>";
      }
      case "button": {
        properties(node, "label action submit", "label");
        const submit = flag(node, "submit");
        if (submit && (!formId || node.props.action !== undefined)) fail(node, "Submit buttons use their containing form action");
        return '<button' + attrs + ' type="' + (submit ? "submit" : "button") + '"' + (submit ? "" : action()) + ">" + label() + "</button>";
      }
      case "link":
        properties(node, "label to", "label to");
        return "<a" + attrs + ' href="#' + page() + '">' + label() + "</a>";
      default:
        return fail(node, "Unsupported element " + node.kind);
    }
  }
  const body = root.children.filter((node) => !definitions.has(node.kind)).map((node) => render(node, node.id, [])).join("\n");
  const title = escape(string(root, "title"));
  const html = '<!doctype html>\n<html lang="' + lang + '" dir="' + direction + '" data-theme="' + theme + '">\n' +
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + title + '</title><link rel="stylesheet" href="app.css"><script type="module" src="app.js"></script>\n' +
    '<body><header><div class="brand">' + title + "</div></header>" + body + "</body>\n</html>\n";
  const js = "(" + browserRuntime.toString() + ")(JSON.parse(" + JSON.stringify(JSON.stringify(config)) + "));\n";
  return { html, js, sourceMap, cssOverrides: [":root{--primary:" + accent + "}", ...cssOverrides].join("\n") };
}
