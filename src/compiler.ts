import { parse, SourceError, type Element, type Location, type Scalar } from "./language.js";
import { browserRuntime, type RuntimeConfig } from "./runtime.js";
import { collectionRenderer, copyCollectionRows, selectCollectionRows } from "./collections.js";
import { escape, fail, flag, properties, string } from "./values.js";
import { appMaxWidth, icon, palette, styleDeclaration, styleProperty } from "./theme.js";
import { renderMedia } from "./assets.js";
import { installExtensions } from "./extensions.js";
import { temporalInputFallback } from "./temporal-input.js";
import { allowedMarkupTag, markupAttributes, voidMarkup } from "./markup.js";

export type SourceEntry = {
  kind: string;
  location: Location;
  values: Record<string, Location>;
  instance?: Location;
  file?: string;
  instanceFile?: string;
  repeat?: string;
  parent?: string;
  requirement?: string;
  style?: string;
  binding?: string;
  writes?: { id: string; location: Location; file?: string; formField?: string; emptyAssignment?: string; state: string }[];
  explicitClip?: true;
};

type SpatialNode = {
  props: Record<string, Scalar>;
  style: string;
  visual: Record<string, Scalar>;
  dir?: string;
  private: boolean;
  label?: string;
};

const containers = new Set(["page", "nav", "stack", "row", "card", "grid", "form", "when", "repeat", "select", "table", "menu", "dialog", "slot", "element"]);
const visual = new Set([...containers, "heading", "text", "input", "textarea", "button", "link", "use", "badge", "image", "video", "audio", "divider", "progress", "literal"]);
const layout = new Set(["stack", "row", "card", "grid", "form", "text", "repeat"]);
const staticLayout = new Set(["stack", "row", "card", "grid"]);
const staticContent = new Set([...staticLayout, "heading", "text", "badge", "divider"]);
const editableControls = new Set([...staticContent, "form", "input", "textarea", "select", "option", "button", "when"]);
const textPropertyHints = new Map([
  ["value", 'Use bind=stateId to display state or label="literal text" to display fixed text.'],
]);
const serviceOutcomes = ["onSuccess", "onEmpty", "onError", "onTimeout"] as const;

function matchesReferenceToken(spelling: string, value: string) {
  return spelling === value || (spelling.startsWith('"') && JSON.parse(spelling) === value);
}

function nestedId(parent: string, child: string): string {
  const joined = parent + "--" + child;
  // A normal source ID such as "item" can form a reserved row separator when nested.
  return joined.includes("--item--") ? parent + "~" + child : joined;
}

function isStaticTree(node: Element): boolean {
  return staticContent.has(node.kind) &&
    !["bind", "field", "live", "role", "private"].some(key => Object.hasOwn(node.props, key)) &&
    node.children.every(isStaticTree);
}

function isEditableForm(node: Element): boolean {
  return editableControls.has(node.kind) && !Object.hasOwn(node.props, "private") && node.children.every(isEditableForm);
}

function language(node: Element, fallback?: string): string {
  const tag = string(node, "lang", fallback);
  try {
    new Intl.Locale(tag);
    return tag;
  } catch {
    throw new SourceError("Invalid language tag", node.values.lang ?? node.location);
  }
}

function directionOf(node: Element, fallback?: string): string {
  const value = string(node, "dir", fallback);
  if (!["ltr", "rtl", "auto"].includes(value)) {
    throw new SourceError("Invalid text direction", node.values.dir ?? node.location);
  }
  return value;
}

function localization(node: Element, parameters: readonly Element[] = []) {
  const lang = node.props.lang !== undefined && !parameters.some(parameter => parameter.id === "lang") ? language(node) : undefined;
  const dir = node.props.dir !== undefined && !parameters.some(parameter => parameter.id === "dir") ? directionOf(node) : undefined;
  return { lang, attrs: (lang ? ' lang="' + escape(lang) + '"' : "") + (dir ? ' dir="' + dir + '"' : "") };
}

type RenderContext = {
  path?: string[];
  instance?: Location;
  parent?: string;
  formId?: string;
  repeatId?: string;
  params?: ReadonlyMap<string, Scalar>;
  locale?: string;
};

export function compile(source: string, options: { spatial?: boolean } = {}) {
  const root = parse(source);
  if (root.kind !== "app") fail(root, "Root must be an app");
  properties(root, "version title lang dir theme accent icon brand maxWidth document attrs", "version");
  if (root.props.version !== 1) fail(root, "Supported language version is 1");
  const documentMode = flag(root, "document");
  if (root.props.attrs !== undefined && !documentMode) fail(root, "App attrs requires document=true");
  const direction = directionOf(root, "ltr");
  const theme = string(root, "theme", "light");
  const accent = string(root, "accent", "#6750a4");
  const lang = language(root, "en");
  if (!["light", "dark", "auto"].includes(theme)) fail(root, "Invalid theme");
  if (!/^#[0-9a-f]{6}$/i.test(accent)) fail(root, "Accent must be a six-digit hex color");
  const config: RuntimeConfig = {
    initial: Object.create(null), collections: Object.create(null), actions: Object.create(null),
    services: Object.create(null), pages: [], ...(documentMode && { document: true }),
  };
  const components = new Map<string, Element>();
  const messages = new Map<string, Map<string, { tag: string; value: string }>>();
  const sourceMap: Record<string, SourceEntry> = Object.create(null);
  const maxWidth = appMaxWidth(root);
  const cssOverrides = maxWidth === undefined ? [] : [":root{--max-content:" + maxWidth + "}"];
  const hotLabels: Record<string, string> = Object.create(null);
  const hotRegions = new Map<string, { markup: string; children: string; form?: boolean }>();
  const insideHotRegion = new Set<string>();
  const privateNodes = new Set<string>();
  const styles = new Map<string, Element>();
  const spatialNodes = options.spatial ? new Map<string, SpatialNode>() : undefined;
  const assets = new Set<string>();
  const formInputs = new Map<string, Set<string>>();
  const handlers = new Map<string, { node: Element; form?: string; repeat?: string }[]>();
  const collectionViews = new Map<string, { node: Element; name: string; fields: Set<string> }>();
  const nativeDialogs = new Set<string>();
  const globalIds = new Map<string, Element>();
  for (const node of root.children) {
    const original = globalIds.get(node.id);
    if (original) {
      throw new SourceError("Duplicate top-level ID " + node.id, node.identifier, undefined, {
        hint: "Give separate top-level declarations distinct IDs. If both declare the same thing, keep one declaration.",
        related: [{ location: original.identifier }],
      });
    }
    globalIds.set(node.id, node);
    if (node.kind === "style") {
      styles.set(node.id, node);
      cssOverrides.push(styleDeclaration(node));
    } else if (node.kind === "color") {
      continue;
    } else if (node.kind === "state") {
      properties(node, "value", "value");
      if (node.children.length) fail(node, "State cannot contain children");
      config.initial[node.id] = node.props.value!;
    } else if (node.kind === "collection") {
      properties(node, "");
      if (node.children.length > 10000) fail(node, "Collection exceeds 10000 items");
      const keys = new Set<string>();
      config.collections[node.id] = node.children.map((item) => {
        if (item.kind !== "item" || item.children.length) fail(item, "Collection expects item declarations");
        if (item.id.includes("--item--")) fail(item, "Reserved row key separator");
        if (keys.has(item.id)) fail(item, "Duplicate collection key " + item.id);
        keys.add(item.id);
        return { key: item.id, fields: item.props };
      });
    } else if (node.kind === "message") {
      if (node.children.length || !Object.keys(node.props).length) fail(node, "Message requires translations");
      const translations = new Map<string, { tag: string; value: string }>();
      for (const [tag, value] of Object.entries(node.props)) {
        if (!/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/i.test(tag) || typeof value !== "string") fail(node, "Invalid translation for " + tag);
        const key = tag.toLowerCase();
        const previous = translations.get(key);
        if (previous) {
          const location = node.assignments[tag]!;
          const original = node.assignments[previous.tag]!;
          throw new SourceError("Duplicate translation for " + tag, { ...location, end: location.start + tag.length }, undefined, {
            hint: "Language tags are case-insensitive. Keep one translation for " + previous.tag + ".",
            related: [{ location: { ...original, end: original.start + previous.tag.length } }],
          });
        }
        translations.set(key, { tag, value });
      }
      messages.set(node.id, translations);
    } else if (node.kind === "component") {
      properties(node, "");
      const content = node.children.filter((child) => child.kind !== "param");
      if (content.length !== 1 || content[0]?.kind === "page") fail(node, "Component requires one visual root");
      const params = new Set<string>();
      for (const param of node.children.filter((child) => child.kind === "param")) {
        properties(param, "type default");
        const type = string(param, "type", "string");
        if (param.children.length || params.has(param.id) || param.id === "component" ||
          !["string", "number", "boolean"].includes(type) ||
          (Object.hasOwn(param.props, "default") && typeof param.props.default !== type)) fail(param, "Invalid parameter " + param.id);
        params.add(param.id);
      }
      components.set(node.id, node);
    } else if (node.kind === "action") {
      properties(node, "");
      if (!node.children.length) fail(node, "Action requires at least one step");
    } else if (node.kind === "service") {
      properties(node, "status result error busy failure timeout timeoutMessage feedback loadingMessage emptyMessage successMessage announceResult " +
        serviceOutcomes.join(" "), "status result");
      if (node.children.length) fail(node, "Service cannot contain children");
    } else if (node.kind === "page") {
      config.pages.push(node.id);
    } else if (node.kind === "include") {
      fail(node, "Includes require a file-based SOLUI build");
    } else if (node.kind !== "nav") {
      fail(node, "Invalid top-level declaration " + node.kind);
    }
  }
  if (!config.pages.length) throw new SourceError("App requires at least one page", root.location, undefined, {
    hint: 'Add a top-level page declaration such as page home "Home" { heading title "Home"; }. Put visible controls in a page.',
    related: [{ location: root.identifier }],
  });
  const unknownReference = (kind: "action" | "page" | "state", target: string, location: Location,
    spelling: "identifier" | "value" = "value", prefix?: "$state."): never => {
    const declarations = root.children.filter(child => child.kind === kind);
    const choices = declarations.slice(0, 8);
    const names = choices.map(choice => choice.id);
    const expected = source.slice(location.start, location.end);
    const token = (prefix ?? "") + target;
    const hint = names.length
      ? "Reference a declared " + kind + ". Available names " + JSON.stringify(names) +
        (declarations.length > choices.length ? " and " + (declarations.length - choices.length) + " more." : ".")
      : "Declare a " + kind + " in the app and reference its ID.";
    throw new SourceError("Unknown " + kind + " " + target, location, undefined, {
      hint, related: choices.map(choice => ({ location: choice.identifier })),
      ...(names.length && declarations.length === choices.length && (expected === target || expected === JSON.stringify(target)) &&
        { reference: { kind, names, expected } }),
      ...(names.length && matchesReferenceToken(expected, token) && {
        edit: { location, expected, kind: spelling, choices: declarations.map(choice => choice.id), prefix },
      }),
    });
  };
  const stateExists = (node: Element, target: string, property?: string) => {
    if (Object.hasOwn(config.initial, target)) return;
    if (property) unknownReference("state", target, node.values[property] ?? node.location);
    fail(node, "Unknown state " + target);
  };
  if (documentMode && (config.pages.length !== 1 || root.children.some(node => node.kind === "nav"))) {
    fail(root, "A document app requires one page. Put native navigation inside that page.");
  }
  const writes = new Map<string, NonNullable<SourceEntry["writes"]>>();
  const claimed = new Set<string>();
  const outcomeActions = new Set<string>();
  const outcomeRequests = new Map<string, Set<string>>();
  for (const node of root.children.filter(entry => entry.kind === "service")) {
    const status = string(node, "status");
    const result = string(node, "result");
    const error = string(node, "error") || undefined;
    const busy = string(node, "busy") || undefined;
    const feedback = string(node, "feedback") || undefined;
    const timeout = node.props.timeout;
    if (timeout !== undefined && (typeof timeout !== "number" || !Number.isInteger(timeout) || timeout < 1 || timeout > 2_147_483_647)) {
      fail(node, "Service timeout must be a positive integer in milliseconds within the browser timer range");
    }
    if (node.props.timeoutMessage !== undefined && timeout === undefined) fail(node, "Service timeoutMessage requires timeout");
    if (node.props.onTimeout !== undefined && timeout === undefined) fail(node, "Service onTimeout requires timeout");
    const collection = Object.hasOwn(config.collections, result);
    const announceResult = flag(node, "announceResult");
    if (node.props.feedback !== undefined && !feedback) fail(node, "Service feedback requires a text state");
    if (!feedback && ["loadingMessage", "emptyMessage", "successMessage", "announceResult"].some(key => Object.hasOwn(node.props, key))) {
      fail(node, "Service status messages require a feedback state");
    }
    if (announceResult && (collection || node.props.successMessage !== undefined)) {
      fail(node, "announceResult requires a scalar result and supplies its success message");
    }
    if (typeof config.initial[status] !== "string" || (error && typeof config.initial[error] !== "string") ||
      (busy && typeof config.initial[busy] !== "boolean")) fail(node, "Service requires text status and error state and boolean busy state");
    if (feedback && typeof config.initial[feedback] !== "string") fail(node, "Service feedback requires a text state");
    if (!collection) stateExists(node, result);
    for (const key of [status, result, error, busy, feedback]) {
      if (!key) continue;
      if (claimed.has(key)) fail(node, "Service outputs must be distinct: " + key);
      claimed.add(key);
    }
    const outcome: Partial<Record<typeof serviceOutcomes[number], string>> = {};
    for (const property of serviceOutcomes) {
      if (node.props[property] === undefined) continue;
      const target = string(node, property);
      const action = globalIds.get(target);
      if (action?.kind !== "action") unknownReference("action", target, node.values[property] ?? node.location);
      outcome[property] = target;
      outcomeActions.add(target);
      const requests = outcomeRequests.get(node.id) ?? new Set<string>();
      for (const step of action!.children) if (step.kind === "request") requests.add(step.id);
      outcomeRequests.set(node.id, requests);
    }
    config.services[node.id] = {
      status, result, error, busy, collection, timeout,
      ...outcome,
      failure: string(node, "failure", "Request failed. Please try again."),
      timeoutMessage: timeout === undefined ? undefined : string(node, "timeoutMessage", "The request timed out. Please try again."),
      ...(feedback && {
        feedback, announceResult,
        loadingMessage: string(node, "loadingMessage"), emptyMessage: string(node, "emptyMessage"),
        successMessage: node.props.successMessage === undefined ? undefined : string(node, "successMessage"),
      }),
    };
  }
  const translate = (node: Element, key: string, locale: string) => {
    const translations = messages.get(key);
    if (!translations) fail(node, "Unknown message " + key);
    let wanted = locale.toLowerCase();
    while (wanted) {
      const match = translations.get(wanted);
      if (match) return match.value;
      const end = wanted.lastIndexOf("-");
      if (end === -1) break;
      // Dropping the last extension subtag can leave a bare singleton.
      wanted = wanted.slice(0, end).replace(/-[a-z0-9]$/, "");
    }
    fail(node, "Missing translation " + locale + " for " + key);
  };
  const translatedLabel = (node: Element, locale: string) => node.props.message === undefined
    ? string(node, "label") : translate(node, string(node, "message"), locale);
  for (const action of root.children.filter((node) => node.kind === "action")) {
    for (const [index, step] of action.children.entries()) {
      if (step.children.length) fail(step, "Action step cannot contain children");
      if (outcomeActions.has(action.id) && (step.kind === "set" && step.props.from !== undefined ||
        Object.values(step.props).some(value => typeof value === "string" && /^\$(form|item)\./.test(value)))) {
        fail(step, "A service outcome action cannot read form fields or a collection row. Use service results or app state.");
      }
      switch (step.kind) {
        case "set":
          properties(step, "value from");
          if (!Object.hasOwn(config.initial, step.id)) unknownReference("state", step.id, step.identifier, "identifier");
          if (Object.hasOwn(step.props, "value") === Object.hasOwn(step.props, "from")) fail(step, "Set requires exactly one of value or from");
          if (step.props.from !== undefined) string(step, "from");
          break;
        case "go":
          properties(step, "");
          if (!config.pages.includes(step.id)) unknownReference("page", step.id, step.identifier, "identifier");
          break;
        case "request":
          if (!Object.hasOwn(config.services, step.id)) fail(step, "Unknown service " + step.id);
          break;
        case "emit":
        case "open":
        case "close":
        case "reset":
        case "focus":
          properties(step, "");
          break;
        case "add":
        case "toggle":
          properties(step, step.kind === "add" ? "by" : "");
          if (!Object.hasOwn(config.initial, step.id)) unknownReference("state", step.id, step.identifier, "identifier");
          if (step.kind === "add" && (typeof config.initial[step.id] !== "number" || typeof (step.props.by ?? 1) !== "number")) fail(step, "Add requires numeric state and amount");
          if (step.kind === "toggle" && typeof config.initial[step.id] !== "boolean") fail(step, "Toggle requires boolean state");
          break;
        case "append":
        case "edit":
        case "remove":
          if (!Object.hasOwn(config.collections, step.id)) fail(step, "Unknown collection " + step.id);
          if (step.kind === "remove") properties(step, "key", "key");
          if (step.kind !== "append" && !Object.hasOwn(step.props, "key")) fail(step, "Missing row key");
          if (step.props.key !== undefined) {
            const key = string(step, "key");
            if ((!/^[\w-]{1,128}$/.test(key) && !/^\$(form|state|item)\.[\w-]+$/.test(key)) || key.includes("--item--")) fail(step, "Invalid row key");
          }
          break;
        default:
          fail(step, "Unknown action step " + step.kind);
          break;
      }
      if (["set", "toggle", "add"].includes(step.kind)) {
        const addresses = writes.get(step.id) ?? [];
        const declaration = source.slice(step.location.start, step.location.end);
        addresses.push({
          id: "action/" + action.id + "/" + index, location: step.location, state: step.id,
          formField: typeof step.props.from === "string" ? step.props.from : undefined,
          emptyAssignment: /^set\s+[A-Za-z_][\w-]*\s+value=""\s*;$/.test(declaration) ? declaration : undefined,
        });
        writes.set(step.id, addresses);
      }
    }
    config.actions[action.id] = action.children.map(({ kind, id, props }) => ({ kind, id, props }));
  }
  const incoming = new Map([...outcomeRequests.keys()].map(id => [id, 0]));
  for (const requests of outcomeRequests.values()) {
    for (const service of requests) if (incoming.has(service)) incoming.set(service, incoming.get(service)! + 1);
  }
  const ready = [...incoming].filter(([, count]) => count === 0).map(([id]) => id);
  for (let index = 0; index < ready.length; index++) {
    for (const service of outcomeRequests.get(ready[index]!)!) {
      const remaining = incoming.get(service);
      if (remaining === undefined) continue;
      incoming.set(service, remaining - 1);
      if (remaining === 1) ready.push(service);
    }
  }
  if (ready.length < incoming.size) {
    const [id] = [...incoming].find(([, count]) => count > 0)!;
    fail(globalIds.get(id)!, "Service outcome actions cannot form a cycle of automatic requests");
  }

  let renderedCount = 0;
  function containingPage(id?: string): string | undefined {
    while (id) {
      const entry = sourceMap[id];
      if (entry?.kind === "page") return id;
      id = entry?.parent;
    }
  }

  function render(node: Element, id: string,
    { path = [], instance, parent, formId, repeatId, params, locale: parentLocale = lang }: RenderContext = {},
  ): string {
    if (++renderedCount > 10000) fail(node, "Maximum expanded element count is 10000");
    if (id.includes("--item--")) fail(node, "The --item-- separator is reserved");
    const explicitClip = node.props.clip === true;
    if (params) {
      const resolved: Record<string, Scalar> = Object.create(null);
      for (const [key, value] of Object.entries(node.props)) {
        if (typeof value !== "string" || !/^\$[a-zA-Z_][\w-]*$/.test(value)) {
          resolved[key] = typeof value === "string" && value.startsWith("$$") ? value.slice(1) : value;
          continue;
        }
        const name = value.slice(1);
        if (!params.has(name)) fail(node, "Unknown parameter " + name);
        resolved[key] = params.get(name)!;
      }
      node = { ...node, props: resolved };
    }
    if (!visual.has(node.kind)) {
      const message = "Unknown visual element " + node.kind;
      if (node.kind !== "main") fail(node, message);
      const page = containingPage(parent);
      throw new SourceError(message, { ...node.location, end: node.location.start + node.kind.length }, undefined, {
        hint: "A page supplies the browser main landmark. Place the content inside the page.",
        related: page ? [{ location: sourceMap[page]!.location }] : [],
      });
    }
    if (node.kind === "page" && parent) fail(node, "Pages must be top-level");
    if (node.kind === "form" && formId) fail(node, "Forms cannot be nested");
    const previous = sourceMap[id];
    if (previous) {
      const earlierPage = containingPage(id);
      const currentPage = containingPage(parent);
      let scope = "";
      if (earlierPage && currentPage) {
        scope = earlierPage === currentPage
          ? "Both declarations are on page " + JSON.stringify(earlierPage) + ". "
          : "The declarations are on pages " + JSON.stringify(earlierPage) + " and " + JSON.stringify(currentPage) + ". ";
      }
      throw new SourceError("Duplicate rendered ID " + id, node.identifier, undefined, {
        hint: scope + "Every rendered element needs a distinct ID, including on different pages. Rename one declaration and update its references.",
        related: [{ location: previous.instance ?? previous.location }],
      });
    }
    const requirement = string(node, "requirement");
    const style = string(node, "style");
    const visualValues = Object.entries(node.props).filter(([key]) => key.startsWith("@"));
    const privateContent = flag(node, "private");
    if (privateContent || (parent && privateNodes.has(parent))) privateNodes.add(id);
    const withinRegion = !!parent && insideHotRegion.has(parent);
    const canEdit = !withinRegion && !repeatId && !privateNodes.has(id);
    const region = canEdit && staticLayout.has(node.kind) && isStaticTree(node);
    const formRegion = canEdit && node.kind === "form" && isEditableForm(node);
    if (withinRegion || region || formRegion) insideHotRegion.add(id);
    if (style && !styles.has(style)) fail(node, "Unknown style " + style);
    if (style || requirement || node.props.private !== undefined || visualValues.length) {
      const rest = Object.assign(Object.create(null), node.props);
      delete rest.requirement;
      delete rest.style;
      delete rest.private;
      for (const [key] of visualValues) delete rest[key];
      node = { ...node, props: rest };
    }
    const binding = typeof node.props.bind === "string" ? node.props.bind : undefined;
    sourceMap[id] = { kind: node.kind, location: node.location, values: node.values, instance, repeat: repeatId, parent, style: style || undefined,
      requirement: requirement || undefined, binding, writes: binding ? writes.get(binding) : undefined,
      explicitClip: explicitClip || undefined };
    const spatialNode: SpatialNode | undefined = spatialNodes && {
      props: node.props, style, visual: Object.fromEntries(visualValues.map(([key, value]) => [key.slice(1), value])),
      dir: typeof node.props.dir === "string" ? node.props.dir : undefined, private: privateNodes.has(id),
    };
    if (spatialNode) spatialNodes?.set(id, spatialNode);
    const baseAttrs = ' data-solui="' + id + '"' + (style ? ' data-style="' + style + '"' : "") + (privateContent ? " data-private" : "");
    const visualSelector = '[data-solui="' + id + '"]' + (repeatId ? ',[data-solui-origin="' + id + '"]' : "");
    if (visualValues.length) {
      const rules = visualValues.map(([key, value]) =>
        styleProperty({ ...node, location: node.values[key] ?? node.location }, key.slice(1), value));
      cssOverrides.push(visualSelector + "{" + rules.join(";") + "}");
    }
    if (node.kind === "use") {
      if (node.children.length) fail(node, "Component instances cannot contain children");
      const name = string(node, "component");
      const component = components.get(name);
      if (!component) fail(node, "Unknown component " + name);
      if (path.includes(name) || path.length >= 16) fail(node, "Recursive or excessively nested component " + name);
      const declared = component.children.filter((child) => child.kind === "param");
      properties(node, ["component", "lang", "dir", ...declared.map((param) => param.id)].join(" "), "component");
      const locale = localization(node, declared);
      const args = new Map<string, Scalar>();
      for (const param of declared) {
        const value = node.props[param.id] ?? param.props.default;
        if (value === undefined || typeof value !== string(param, "type", "string")) fail(node, "Invalid or missing parameter " + param.id);
        args.set(param.id, value);
      }
      const child = component.children.find((entry) => entry.kind !== "param")!;
      return "<div" + baseAttrs + locale.attrs + ">" +
        render(child, nestedId(id, child.id), {
          path: [...path, name], instance: instance ?? node.location, parent: id,
          formId, repeatId, params: args, locale: locale.lang ?? parentLocale,
        }) + "</div>";
    }
    const local = localization(node);
    const locale = local.lang ?? parentLocale;
    const attrs = baseAttrs + local.attrs;
    if (local.attrs) {
      const { lang: _lang, dir: _dir, ...props } = node.props;
      node = { ...node, props };
    }
    if (!containers.has(node.kind) && node.children.length) fail(node, node.kind + " cannot contain children");
    const action = (property = "action") => {
      const name = string(node, property);
      if (!Object.hasOwn(config.actions, name)) unknownReference("action", name, node.values[property] ?? node.location);
      const references = handlers.get(name) ?? [];
      references.push({ node, form: node.kind === "form" ? id : formId, repeat: repeatId });
      handlers.set(name, references);
      return " data-" + property + '="' + name + '"';
    };
    const page = () => {
      const name = string(node, "to");
      if (!config.pages.includes(name)) unknownReference("page", name, node.values.to ?? node.location);
      return name;
    };
    const inner = (separator = "\n") => node.children.map((child) =>
      render(child, path.length || repeatId || node.kind === "repeat" ? nestedId(id, child.id) : child.id,
        { path, instance, parent: id, formId: node.kind === "form" ? id : formId,
          repeatId: node.kind === "repeat" ? id : repeatId, params, locale })).join(separator);
    const labelValue = () => {
      const value = translatedLabel(node, locale);
      if (spatialNode && !spatialNode.private) spatialNode.label = value;
      return value;
    };
    const label = () => escape(labelValue());
    const hotLabel = (allow = true) => {
      if (allow && !repeatId && !privateNodes.has(id) && !insideHotRegion.has(id)) hotLabels[id] = labelValue();
      return label();
    };
    const requireLabel = () => {
      if (Object.hasOwn(node.props, "label") === Object.hasOwn(node.props, "message")) fail(node, "Specify exactly one of label or message");
      if (!label().trim()) fail(node, "Label must contain text");
    };
    const itemField = () => {
      const field = string(node, "field");
      if (!repeatId || !/^[a-zA-Z_][\w-]*$/.test(field)) fail(node, "Field requires a repeat and a field name");
      collectionViews.get(repeatId)!.fields.add(field);
      if (node.props.bind !== undefined || node.props.message !== undefined || node.props.label !== undefined) fail(node, "Field is an exclusive content source");
      return ' data-field="' + field + '"';
    };
    const disabled = () => {
      const focusable = flag(node, "focusableWhenDisabled");
      if (focusable && node.props.disabledWhen === undefined) fail(node, "focusableWhenDisabled requires disabledWhen");
      if (node.props.disabledWhen === undefined) return flag(node, "disabled") ? " disabled" : "";
      const key = string(node, "disabledWhen");
      if (node.props.disabled !== undefined || typeof config.initial[key] !== "boolean") fail(node, "disabledWhen requires boolean state and excludes disabled");
      return ' data-disabled-when="' + key + '"' + (focusable
        ? " data-focusable-when-disabled" + (config.initial[key] ? ' aria-disabled="true"' : "")
        : (config.initial[key] ? " disabled" : ""));
    };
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
      if (rules.length) {
        cssOverrides.push(visualSelector + "{" + rules.join(";") + "}");
      }
    }
    const unavailableField = repeatId === undefined ? "field" : undefined;
    switch (node.kind) {
      case "page":
        properties(node, documentMode ? "title attrs" : "title", "title");
        if (documentMode) {
          return "<body" + attrs + markupAttributes(node, ["lang", "dir"]) + ' data-page="' + id + '">' + inner("") + "</body>";
        }
        return "<main" + attrs + ' data-page="' + id + '" tabindex="-1"' + (id === config.pages[0] ? "" : " hidden") + ' aria-label="' + escape(string(node, "title")) + '">' + inner() + "</main>";
      case "element": {
        properties(node, "tag attrs action", "tag");
        const tag = string(node, "tag");
        if (!allowedMarkupTag(tag)) fail(node, "Unsupported document element " + tag);
        const handler = node.props.action !== undefined;
        if (handler && tag !== "button") fail(node, "An element action requires a button tag");
        if (tag === "dialog") nativeDialogs.add(id);
        const open = "<" + tag + attrs + markupAttributes(node, ["lang", "dir"]) + (handler ? action() : "") + ">";
        if (voidMarkup.has(tag)) {
          if (node.children.length) fail(node, tag + " cannot contain children");
          return open;
        }
        const children = inner("");
        const leadingNewline = (tag === "pre" || tag === "textarea") && children.startsWith("\n") ? "\n" : "";
        return open + leadingNewline + children + "</" + tag + ">";
      }
      case "literal":
        properties(node, "label", "label");
        return escape(string(node, "label"));
      case "nav":
        properties(node, "label message");
        requireLabel();
        return "<nav" + attrs + ' aria-label="' + label() + '">' + inner() + "</nav>";
      case "dialog":
        properties(node, "label message");
        requireLabel();
        if (repeatId) fail(node, "Dialogs must be outside repeated templates");
        return "<dialog" + attrs + ' aria-label="' + label() + '"><div class="stack">' + inner() + "</div></dialog>";
      case "menu":
        properties(node, "label message");
        requireLabel();
        return "<details" + attrs + "><summary>" + label() + '</summary><div class="stack menu">' + inner() + "</div></details>";
      case "slot": {
        properties(node, "component value", "component");
        const name = string(node, "component");
        if (!/^[a-zA-Z_][\w-]*$/.test(name)) fail(node, "Invalid extension name");
        return "<div" + attrs + ' data-slot="' + name + '" data-value="' + escape(node.props.value ?? "") +
          '"><div data-mount></div><div data-fallback>' + inner() + "</div></div>";
      }
      case "divider":
        properties(node, "");
        return "<hr" + attrs + ">";
      case "image":
      case "audio":
      case "video":
        return renderMedia(node, attrs, locale, assets);
      case "progress": {
        properties(node, "label message value max bind");
        requireLabel();
        const bind = string(node, "bind");
        if (bind) stateExists(node, bind, "bind");
        const value = bind ? config.initial[bind] : node.props.value;
        const max = node.props.max ?? 100;
        if (typeof max !== "number" || max <= 0 || (value !== undefined && (typeof value !== "number" || value < 0 || value > max))) fail(node, "Invalid progress range");
        return "<progress" + attrs + ' aria-label="' + label() + '" max="' + max + '"' +
          (bind ? ' data-bind="' + bind + '"' : "") + (value === undefined ? "" : ' value="' + value + '"') + "></progress>";
      }
      case "stack":
      case "row":
      case "grid":
      case "card": {
        properties(node, "variant" + layoutProps);
        if (!["default", "outlined", "tonal", "elevated"].includes(string(node, "variant", "default"))) fail(node, "Unknown variant");
        const markup = '<div class="' + node.kind + " " + string(node, "variant", "default") + '"' + attrs + ">";
        const children = inner();
        if (region) hotRegions.set(id, { markup, children });
        return markup + children + "</div>";
      }
      case "form": {
        properties(node, "action" + layoutProps, "action");
        formInputs.set(id, new Set());
        const children = inner();
        const markup = '<form class="stack"' + attrs + action() + ">";
        if (formRegion) hotRegions.set(id, { markup, children, form: true });
        return markup + children + "</form>";
      }
      case "when": {
        properties(node, "state equals", "state equals");
        const state = string(node, "state");
        stateExists(node, state, "state");
        const expected = node.props.equals!;
        const tag = formId ? "fieldset" : "div";
        return "<" + tag + ' class="stack condition"' + attrs + ' data-when="' + state + '" data-equals="' +
          escape(JSON.stringify(expected)) + '"' + (config.initial[state] === expected ? "" : formId ? " hidden disabled" : " hidden") + ">" + inner() + "</" + tag + ">";
      }
      case "repeat":
      case "table": {
        const table = node.kind === "table";
        properties(node, "collection filter sort empty" + (table ? " label message" : " grid" + layoutProps), "collection");
        if (repeatId || formId || !node.children.length) fail(node, "Repeat requires a template outside forms and other repeats");
        const name = string(node, "collection");
        if (!Object.hasOwn(config.collections, name)) fail(node, "Unknown collection " + name);
        const fields = new Set<string>();
        collectionViews.set(id, { node, name, fields });
        const filter = string(node, "filter");
        const sort = string(node, "sort");
        if (filter) stateExists(node, filter, "filter");
        if (sort) fields.add(sort);
        const data = ' data-collection="' + name + '"' + (filter ? ' data-filter="' + filter + '"' : "") +
          (sort ? ' data-sort="' + escape(sort) + '"' : "");
        const empty = escape(string(node, "empty"));
        if (!table) {
          const fallback = empty ? "<li data-empty hidden>" + empty + "</li>" : "";
          return '<ul class="repeat ' + (flag(node, "grid") ? "grid" : "stack") + '"' + attrs + data +
            "><template><li>" + inner() + "</li></template>" + fallback + "</ul>";
        }
        requireLabel();
        const columnIds = new Set<string>();
        const columns = node.children.map(column => {
          if (column.kind !== "column" || column.children.length || columnIds.has(column.id) || column.id.includes("--item--")) fail(column, "Expected a unique table column");
          properties(column, "label private lang dir", "label");
          columnIds.add(column.id);
          fields.add(column.id);
          return '<th scope="col"' + localization(column).attrs + ">" + escape(string(column, "label")) + "</th>";
        });
        const cells = node.children.map(column => {
          const cell = nestedId(id, column.id);
          if (Object.hasOwn(sourceMap, cell)) fail(column, "Duplicate rendered cell ID " + cell);
          sourceMap[cell] = { kind: "column", location: column.location, values: column.values, parent: id, repeat: id };
          if (spatialNodes) spatialNodes.set(cell, { props: { field: column.id }, style: "", visual: {},
            dir: typeof column.props.dir === "string" ? column.props.dir : undefined,
            private: privateNodes.has(id) || flag(column, "private") });
          return '<td data-solui="' + cell + '" data-field="' + column.id + '"' + localization(column).attrs +
            (flag(column, "private") ? " data-private" : "") + "></td>";
        });
        const fallback = empty ? '<tr data-empty hidden><td colspan="' + columns.length + '">' + empty + "</td></tr>" : "";
        return '<div class="table-scroll" role="region" tabindex="0" aria-label="' + label() + '"' + attrs + '><table><caption>' +
          label() + "</caption><thead><tr>" + columns.join("") + "</tr></thead><tbody" + data +
          "><template><tr>" + cells.join("") + "</tr></template>" + fallback + "</tbody></table></div>";
      }
      case "heading": {
        properties(node, "label message field level", "", undefined, unavailableField);
        if (node.props.field === undefined) requireLabel();
        const level = node.props.level ?? 1;
        if (typeof level !== "number" || !Number.isInteger(level) || level < 1 || level > 6) fail(node, "Heading level must be 1–6");
        return "<h" + level + attrs + (node.props.field === undefined ? "" : itemField()) + ">" +
          hotLabel(node.props.field === undefined) + "</h" + level + ">";
      }
      case "badge":
      case "text": {
        properties(node, "label message bind field live role variant" + layoutProps, "", textPropertyHints, unavailableField);
        const badge = node.kind === "badge";
        const variant = string(node, "variant", "default");
        const variants = badge ? ["default", "primary", "tertiary", "error"] : ["default", "display", "supporting", "label"];
        if (!variants.includes(variant)) fail(node, "Unsupported " + node.kind + " variant " + variant);
        const tag = badge ? "span" : "p";
        const classes = ' class="' + (badge ? "badge " : "") + variant + '"';
        const bind = string(node, "bind");
        if (node.props.bind !== undefined) stateExists(node, bind, "bind");
        if (bind && (node.props.label !== undefined || node.props.message !== undefined)) fail(node, "Bind is an exclusive content source");
        const live = flag(node, "live");
        const role = string(node, "role", live ? "status" : "");
        if (role && !["status", "alert", "note", "log"].includes(role)) fail(node, "Unsupported text role " + role);
        if (live && !["status", "alert", "log"].includes(role)) fail(node, "A live region requires a live role");
        const field = node.props.field === undefined ? "" : itemField();
        const content = bind ? escape(config.initial[bind]!) : hotLabel(!field);
        const open = "<" + tag + attrs + classes + (bind ? ' data-bind="' + bind + '"' : "");
        const close = "</" + tag + ">";
        if (role === "status") {
          // Keep the semantic status and let an explicit child announce the changing text.
          return open + ' role="status" aria-atomic="true" aria-live="off">' +
            '<span data-solui-status-text aria-live="polite" aria-atomic="true"' + local.attrs + field + ">" + content + "</span>" + close;
        }
        return open + field + (role ? ' role="' + role + '"' + (role === "alert" ? ' aria-atomic="true"' : "") : "") + ">" + content + close;
      }
      case "input":
      case "textarea":
      case "select": {
        const common = "label message required name value disabled disabledWhen autocomplete bind input change";
        properties(node, common + (node.kind === "input" ? " type pattern min max step minLength maxLength placeholder" :
          node.kind === "textarea" ? " rows minLength maxLength placeholder" : ""));
        requireLabel();
        const name = string(node, "name", id);
        if (!name || ["dataset", "querySelectorAll", "attributes", "getAttribute", "matches", "closest", "__proto__", "prototype", "constructor"].includes(name)) fail(node, "Invalid or reserved form field name " + name);
        const form = formId && formInputs.get(formId);
        if (form) {
          if (form.has(name)) fail(node, "Duplicate form field name " + name);
          form.add(name);
        }
        const bind = string(node, "bind");
        if (bind) {
          stateExists(node, bind, "bind");
          if (node.props.value !== undefined) fail(node, "A bound control gets its initial value from state");
        }
        const flags = (flag(node, "required") ? " required" : "") + disabled();
        const control = attrs + ' name="' + escape(name) + '"' + flags + (bind ? ' data-bind="' + bind + '"' : "") +
          (node.props.input !== undefined ? action("input") : "") + (node.props.change !== undefined ? action("change") : "");
        const value = bind ? config.initial[bind] : node.props.value;
        const extra = (["autocomplete", "pattern", "min", "max", "step", "minLength", "maxLength", "placeholder", "rows"] as const)
          .filter((key) => Object.hasOwn(node.props, key)).map((key) => " " + key.toLowerCase() + '="' + escape(node.props[key]!) + '"').join("");
        let html: string;
        if (node.kind === "select") {
          if (!node.children.length) fail(node, "Select requires options");
          const values = new Set<Scalar>();
          const options = node.children.map((option) => {
            if (option.kind !== "option" || option.children.length) fail(option, "Select expects option declarations");
            properties(option, "label message value disabled lang dir", "value");
            if (Object.hasOwn(option.props, "label") === Object.hasOwn(option.props, "message")) fail(option, "Specify exactly one of label or message");
            const optionValue = String(option.props.value!);
            if (values.has(optionValue)) fail(option, "Duplicate option value " + optionValue);
            values.add(optionValue);
            const optionLocal = localization(option);
            const optionLabel = translatedLabel(option, optionLocal.lang ?? locale);
            return '<option value="' + escape(optionValue) + '"' + optionLocal.attrs + (String(value ?? "") === optionValue ? " selected" : "") +
              (flag(option, "disabled") ? " disabled" : "") + ">" + escape(optionLabel) + "</option>";
          });
          if (value !== undefined && !values.has(String(value))) fail(node, "Select value has no matching option");
          html = "<select" + control + extra + ">" + options.join("") + "</select>";
        } else if (node.kind === "textarea") {
          html = "<textarea" + control + extra + ">" + escape(value ?? "") + "</textarea>";
        } else {
          const type = string(node, "type", "text");
          if (!["text", "email", "tel", "date", "number", "search", "url", "time", "checkbox", "password"].includes(type)) fail(node, "Unsupported input type " + type);
          if (type === "checkbox" && value !== undefined && typeof value !== "boolean") fail(node, "Checkbox value must be true or false");
          if (type === "password" && value !== undefined) fail(node, "Password inputs cannot contain a source value");
          const dateId = type === "date" ? "solui-date-" + id : "";
          html = "<input" + control + (dateId ? ' id="' + dateId + '"' : "") + ' type="' + type + '"' + extra +
            (type === "checkbox" ? (value === true ? " checked" : "") : value === undefined ? "" : ' value="' + escape(value) + '"') + ">";
          if (dateId) {
            // Some screen readers expose focus on native date segments before the input's name.
            return '<fieldset class="field date-field"' + local.attrs + '><legend><label for="' + dateId + '">' +
              label() + "</label></legend>" + html + "</fieldset>";
          }
        }
        return '<label class="field"' + local.attrs + ">" + label() + html + "</label>";
      }
      case "button": {
        properties(node, "label message action submit disabled disabledWhen focusableWhenDisabled variant icon iconOnly");
        requireLabel();
        const submit = node.props.submit === undefined ? Boolean(formId && node.props.action === undefined) : flag(node, "submit");
        if (submit && (!formId || node.props.action !== undefined)) fail(node, "Submit buttons use their containing form action");
        const variant = string(node, "variant", "filled");
        if (!["filled", "outlined", "text", "tonal"].includes(variant)) fail(node, "Unknown button variant");
        const only = flag(node, "iconOnly");
        const symbol = icon(node);
        if (only && !symbol) fail(node, "iconOnly requires an icon");
        const aria = only ? ' aria-label="' + label() + '" title="' + label() + '"' : "";
        return '<button' + attrs + ' class="' + variant + (only ? " icon-only" : "") + '" type="' + (submit ? "submit" : "button") + '"' +
          (submit ? "" : action()) + disabled() + aria + ">" + symbol + (only ? "" : label()) + "</button>";
      }
      case "link":
        properties(node, "label message to icon", "to");
        requireLabel();
        return "<a" + attrs + ' href="#' + page() + '" tabindex="0">' + icon(node) + label() + "</a>";
      default:
        return fail(node, "Unsupported element " + node.kind);
    }
  }
  const navigation = root.children.filter(node => node.kind === "nav").map(node => render(node, node.id)).join("\n");
  const body = root.children.filter(node => node.kind === "page").map(node => render(node, node.id)).join("\n");
  const collectionFields = spatialNodes && new Map<string, Set<string>>();
  let expanded = 0;
  for (const [id, view] of collectionViews) {
    const items = config.collections[view.name]!;
    expanded += items.length * (1 + (view.node.kind === "table" ? view.node.children.length :
      Object.values(sourceMap).filter(entry => entry.repeat === id).length));
    if (expanded > 100000) fail(view.node, "Collection templates exceed 100000 DOM elements");
    const fields = collectionFields?.get(view.name) ?? new Set<string>();
    for (const field of view.fields) {
      if (items.some(item => !Object.hasOwn(item.fields, field))) fail(view.node, "Missing collection field " + view.name + "." + field);
      fields.add(field);
    }
    collectionFields?.set(view.name, fields);
  }
  for (const action of root.children.filter(node => node.kind === "action")) {
    const references = handlers.get(action.id) ?? [];
    for (const step of action.children) {
      const kind = sourceMap[step.id]?.kind;
      if ((step.kind === "open" || step.kind === "close") && kind !== "dialog" && !nativeDialogs.has(step.id)) fail(step, "Unknown dialog " + step.id);
      if (step.kind === "reset" && kind !== "form") fail(step, "Unknown form " + step.id);
      if (step.kind === "focus" && !kind) fail(step, "Unknown focus target " + step.id);
      if (step.kind === "append") {
        for (const view of collectionViews.values()) {
          if (view.name !== step.id) continue;
          for (const field of view.fields) if (!Object.hasOwn(step.props, field)) fail(step, "Missing field " + field);
        }
      }
      if (!["set", "append", "edit", "remove", "request"].includes(step.kind)) continue;
      const values = step.kind === "set" && step.props.from !== undefined
        ? [["from", "$form." + step.props.from] as const] : Object.entries(step.props);
      for (const [property, raw] of values) {
        if (typeof raw !== "string") continue;
        if (raw.startsWith("$state.") && !Object.hasOwn(config.initial, raw.slice(7))) {
          unknownReference("state", raw.slice(7), step.values[property] ?? step.location, "value", "$state.");
        }
        for (const handler of references) {
          if (raw.startsWith("$form.")) {
            const name = raw.slice(6);
            const fields = handler.form ? formInputs.get(handler.form) : undefined;
            if (!fields?.has(name)) {
              const choices = [...(fields ?? [])];
              const sharedChoices = choices.filter(field => references.every(item => item.form && formInputs.get(item.form)?.has(field)));
              const prefix = property === "from" ? "" : "$form.";
              const location = step.values[property] ?? step.location;
              const expected = source.slice(location.start, location.end);
              const token = prefix + name;
              const hint = choices.length
                ? "Read a field from the attached form. Available names " + JSON.stringify(choices.slice(0, 8)) +
                  (choices.length > 8 ? " and " + (choices.length - 8) + " more." : ".")
                : "This event has no form field to read. Attach the action to a form with a named input or use a state reference.";
              throw new SourceError("Action " + action.id + " requires form input " + name,
                location, undefined, {
                  hint, related: [{ location: handler.node.location }],
                  ...(choices.length > 0 && choices.length <= 8 && {
                    formReference: { names: choices, prefix },
                  }),
                  ...(sharedChoices.length && matchesReferenceToken(expected, token) && {
                    edit: { location, expected, kind: "value", choices: sharedChoices, prefix: prefix || undefined },
                  }),
                });
            }
          }
          if (raw.startsWith("$item.") && !handler.repeat) fail(handler.node, "Action " + action.id + " requires a repeated row");
        }
      }
    }
  }
  const defaultPage = root.children.find(node => node.kind === "page")!;
  const brandTitle = string(root, "title", string(defaultPage, "title"));
  const title = escape(brandTitle);
  const brand = !documentMode && (root.props.brand === undefined || flag(root, "brand"))
    ? '<div class="brand">' + icon(root) + title + "</div>" : "";
  const header = brand || navigation ? '<header><div class="app-bar">' + brand + navigation + "</div></header>" : "";
  const documentAttributes = documentMode ? " data-solui-document" + markupAttributes(root, ["lang", "dir"]) : "";
  const html = '<!doctype html>\n<html lang="' + lang + '" dir="' + direction + '"' +
    (documentMode ? documentAttributes : ' data-theme="' + theme + '"') + '>\n' +
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + title + '</title><link rel="stylesheet" href="app.css"><script type="module" src="app.js"></script>\n' +
    (documentMode ? body : "<body>" + header + '<div role="alert" data-solui-error hidden></div>' + body + "</body>") + "\n</html>\n";
  const js = copyCollectionRows.toString() + "\n" + selectCollectionRows.toString() + "\n" +
    "(" + browserRuntime.toString() + ")(JSON.parse(" + JSON.stringify(JSON.stringify(config)) + "), " +
    collectionRenderer.toString() + ", " + installExtensions.toString() + ", " + temporalInputFallback.toString() + ");\n";
  const colors = palette(accent, root.children.filter(node => node.kind === "color"));
  let compatibleHtml = html.replace(/(<(?:p|span|h[1-6]) data-solui="([^"]+)"[^>]*>)(<span data-solui-status-text[^>]*>)?[^<]*/g,
    (markup, start: string, id: string, liveText?: string) =>
      Object.hasOwn(hotLabels, id) || sourceMap[id]?.binding ? start + (liveText ?? "") : markup);
  for (const region of hotRegions.values()) {
    const close = region.form ? "</form>" : "</div>";
    compatibleHtml = compatibleHtml.replace(region.markup + region.children + close, () => region.markup + close);
  }
  const { actions: hotActions, initial: hotState, ...runtimeShape } = config;
  return { html, js, sourceMap, assets: [...assets], hotLabels, compatibleHtml, hotActions, hotState, runtimeShape, documentMode,
    spatial: spatialNodes && collectionFields && { nodes: spatialNodes, styles, direction, lang, brand: Boolean(brand), brandTitle,
      brandIcon: Boolean(brand && root.props.icon), collectionFields, theme, accent, maxWidth },
    hotRegions: Object.fromEntries([...hotRegions].map(([id, region]) => [id, { children: region.children, form: region.form }])),
    cssOverrides: (documentMode ? cssOverrides : [colors, ...cssOverrides]).join("\n") };
}
