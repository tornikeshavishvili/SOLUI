import type { compile } from "./compiler.js";
import { estimateLines, textWidth } from "./font-geometry.js";
import type { Scalar } from "./language.js";
import { styleValues } from "./theme.js";

type App = ReturnType<typeof compile>;
type Spatial = NonNullable<App["spatial"]>;
type View = { width: number; height: number; textScale?: number; scheme?: "light" | "dark" };
export type SpatialOptions = {
  views?: View[];
  page?: string;
  id?: string;
  offset?: number;
  limit?: number;
  state?: Record<string, Scalar>;
  text?: Record<string, string>;
  relations?: { from: string; to: string }[];
  customCss?: boolean;
  host?: boolean;
};
type Rect = [x: number, y: number, width: number, height: number];
type Finding = [code: string, id: string, relativeTo: string, evidence: "estimated" | "modeled"];
type Item = [id: string, kind: string, parent: string | null, rect: Rect, layout: string,
  caveats: string[], appearance: Record<string, Scalar>];
type Relation = [from: string, to: string, dx: number, dy: number, gapX: number, gapY: number,
  overlap: boolean, evidence: "estimated" | "modeled"];
type Node = {
  id: string;
  kind: string;
  parent?: string;
  props: Record<string, Scalar>;
  style: Record<string, Scalar>;
  text?: string;
  rtl: boolean;
  caveats: string[];
  children: Node[];
};
type Box = {
  node: Node;
  layout: string;
  rect: Rect;
  flowHeight: number;
  margin: number;
  caveats: Set<string>;
  flowCaveats: Set<string>;
  children: Box[];
};

const typicalViews: View[] = [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 844, height: 390, scheme: "dark" }];
const gridKinds = new Set(["stack", "card", "grid", "form", "when", "repeat", "table"]);
const nativeKinds = new Set(["input", "select", "textarea", "audio", "video", "progress", "table", "menu", "dialog"]);
const inlineKinds = new Set(["button", "badge", "link", "image"]);
const fieldKinds = new Set(["input", "select", "textarea"]);
const textKinds = new Set(["heading", "text", "button", "badge", "link", "column"]);
const genericCaveats = ["intrinsic-font-metrics", "browser-and-device-styles", "post-action-and-host-state", "paint-and-accessibility"];
const paintKeys = ["bg", "color", "border", "radius", "opacity", "elevation", "font", "weight", "size", "layer"];
const clamp = (min: number, preferred: number, max: number) => Math.max(min, Math.min(preferred, max));
const round = (n: number) => Math.round(n * 10) / 10;

export function predictLayout(app: App, options: SpatialOptions = {}) {
  const spatial = app.spatial;
  if (!spatial) throw new Error("Compile with spatial analysis enabled");
  const views = options.views ?? typicalViews;
  const { offset = 0, limit = 60 } = options;
  if (!Array.isArray(views) || !views.length || views.length > 24 || views.some(v =>
    !v || !Number.isSafeInteger(v.width) || v.width < 1 || v.width > 16384 ||
    !Number.isSafeInteger(v.height) || v.height < 1 || v.height > 16384 ||
    (v.textScale !== undefined && (!Number.isFinite(v.textScale) || v.textScale < 1 || v.textScale > 4)) ||
    (v.scheme !== undefined && v.scheme !== "light" && v.scheme !== "dark"))) throw new Error("Invalid spatial view configuration");
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
    throw new Error("Spatial inspection requires a nonnegative offset and a limit of 1–200");
  }
  if (options.relations !== undefined && (!Array.isArray(options.relations) || options.relations.length > 24 ||
    options.relations.some(pair => !pair || typeof pair.from !== "string" || typeof pair.to !== "string" || pair.from === pair.to))) {
    throw new Error("Expected up to 24 spatial relation pairs with distinct from and to IDs");
  }
  const page = options.page ?? app.runtimeShape.pages[0]!;
  if (!app.runtimeShape.pages.includes(page)) throw new Error("Unknown spatial page " + page);
  if (options.id !== undefined && (typeof options.id !== "string" ||
    !spatial.nodes.has(options.id.split("--item--")[0]!))) throw new Error("Unknown spatial ID " + options.id);
  const state = new Map(Object.entries(app.hotState));
  for (const [name, value] of Object.entries(options.state ?? {})) {
    if (!state.has(name) || typeof state.get(name) !== typeof value || (typeof value === "number" && !Number.isFinite(value))) {
      throw new Error("Invalid spatial state " + name);
    }
    state.set(name, value);
  }
  for (const [id, value] of Object.entries(options.text ?? {})) {
    const node = spatial.nodes.get(id.split("--item--")[0]!);
    if (!node || node.private || typeof value !== "string" || value.length > 10000) throw new Error("Invalid spatial text for " + id);
  }
  return {
    authority: "pre-render",
    page,
    accent: spatial.accent,
    schema: ["id", "kind", "parent", "xywh", "layout", "caveats", "appearance"],
    findingSchema: ["code", "id", "relativeTo", "evidence"],
    ...(options.relations?.length && { relationSchema: ["from", "to", "dx", "dy", "gapX", "gapY", "overlap", "evidence"] }),
    unverified: [...genericCaveats, ...(options.customCss ? ["custom-css"] : []), ...(options.host ? ["trusted-host"] : [])],
    results: views.map(view => predictView(app, spatial, options, view, state, page, offset, limit)),
  };
}

function predictView(app: App, spatial: Spatial, options: SpatialOptions, view: View, state: Map<string, Scalar>, page: string,
  offset: number, limit: number) {
  const vw = view.width;
  const vh = view.height;
  const rem = 16 * (view.textScale ?? 1);
  const defaultEdge = clamp(Math.min(rem, vw * .05), vw * .04, 2.5 * rem);
  const gutter = clamp(rem, vw * .02, 1.5 * rem);
  function length(v: Scalar | undefined, base: number | undefined, em = rem) {
    if (typeof v === "number") return v;
    if (typeof v !== "string") return;
    const parsed = /^(-?\d+(?:\.\d+)?)(px|rem|em|vw|vh|%)$/.exec(v);
    if (!parsed) return;
    const scale = { px: 1, rem, em, vw: vw / 100, vh: vh / 100, "%": base === undefined ? undefined : base / 100 }[parsed[2]!];
    if (scale !== undefined) return Number(parsed[1]) * scale;
  }
  const model = new Map<string, Node>();
  for (const [id, original] of spatial.nodes) {
    const entry = app.sourceMap[id]!;
    const parent = entry.parent ? model.get(entry.parent) : undefined;
    if (entry.parent && !parent || !entry.parent && entry.kind === "page" && id !== page) continue;
    const preset = spatial.styles.get(original.style);
    const style = Object.assign(preset ? styleValues(preset, vw) : Object.create(null) as Record<string, Scalar>, original.visual);
    const { props } = original;
    if (style.display === "none" || entry.kind === "when" && state.get(String(props.state)) !== props.equals) continue;
    const direction = original.dir ?? (parent ? (parent.rtl ? "rtl" : "ltr") : spatial.direction);
    const dynamic = props.bind !== undefined || props.field !== undefined;
    const text = original.private ? undefined : (Object.hasOwn(options.text ?? {}, id) ? options.text?.[id] : undefined) ??
      (props.bind !== undefined ? String(state.get(String(props.bind)) ?? "") : original.label);
    const caveats = [
      ...(original.private ? ["private-content"] : []),
      ...(dynamic ? ["dynamic-content"] : []),
      ...(direction === "auto" ? ["auto-direction"] : []),
      ...(entry.repeat ? ["template"] : []),
    ];
    const node = { id, kind: entry.kind, parent: entry.parent, props, style, text, rtl: direction === "rtl", caveats, children: [] } satisfies Node;
    parent?.children.push(node);
    model.set(id, node);
  }
  let sampledRows = 0;
  function instance(template: Node, key: string, fields: Record<string, Scalar>, parent: string): Node {
    const id = template.id + "--item--" + key;
    const fieldText = template.props.field !== undefined && !template.caveats.includes("private-content")
      ? String(fields[String(template.props.field)] ?? "") : template.text;
    const text = Object.hasOwn(options.text ?? {}, id) ? options.text?.[id] : fieldText;
    return { ...template, id, parent, text, children: template.children.map(child => instance(child, key, fields, id)) };
  }
  for (const node of model.values()) {
    if (node.kind !== "repeat" && node.kind !== "table") continue;
    const collection = app.runtimeShape.collections[String(node.props.collection)] ?? [];
    const query = node.props.filter ? String(state.get(String(node.props.filter))).trim().toLocaleLowerCase(spatial.lang) : "";
    let rows = query ? collection.filter(row => Object.values(row.fields).some(value =>
      String(value).toLocaleLowerCase(spatial.lang).includes(query))) : collection;
    const sort = node.props.sort;
    if (typeof sort === "string") {
      const compare = new Intl.Collator(spatial.lang, { numeric: true }).compare;
      rows = rows.toSorted((a, b) => compare(String(a.fields[sort]), String(b.fields[sort])));
    }
    const rowBudget = Math.min(24, 1000 - sampledRows);
    const samples = rows.slice(0, rowBudget);
    sampledRows += samples.length;
    if (rows.length > samples.length) node.caveats.push("collection-sample");
    if (!rows.length && node.props.empty !== undefined) node.caveats.push("empty-collection-message");
    const templates = node.children;
    node.children = samples.map((row): Node => {
      const id = node.id + "--item--" + row.key;
      return { id, kind: "item", parent: node.id, props: {}, style: node.kind === "table" ? { display: "grid", columns: templates.length } : {},
        rtl: node.rtl, caveats: [],
        children: templates.map(child => instance(child, row.key, row.fields, node.id)) };
    });
  }
  const findings: Finding[] = [];
  const attached = new Map<string, Box>();
  let comparisons = 0;
  let findingsTruncated = false;
  function issue(code: string, id: string, base: string, estimated: boolean) {
    if (findings.length < 200) findings.push([code, id, base, estimated ? "estimated" : "modeled"]);
    else findingsTruncated = true;
  }
  function boundedSize(value: number, min: Scalar | undefined, max: Scalar | undefined, base: number | undefined, em: number) {
    return clamp(length(min, base, em) ?? 0, value, length(max, base, em) ?? Infinity);
  }
  function measure(node: Node, available: number, allocated?: number, parentHeight?: number): Box {
    const { style, kind, props } = node;
    const caveats = new Set(node.caveats);
    if (options.customCss) caveats.add("custom-css");
    if (options.host) caveats.add("trusted-host");
    if (nativeKinds.has(kind)) caveats.add("native-or-interactive-layout");
    if (kind === "slot") caveats.add("extension-content");
    let font = rem;
    let leading = 1.5;
    if (kind === "heading") {
      const level = Number(props.level ?? 1);
      font = level === 1 ? clamp(2 * rem, .033 * vw, 2.875 * rem) : (level === 2 ? 1.375 : level === 3 ? 1.125 : 1) * rem;
      leading = level === 1 ? 1.15 : level === 2 ? 1.28 : level === 3 ? 1.35 : 1.4;
    } else if (props.variant === "display") {
      font = clamp(2.2 * rem, .05 * vw, 3.5 * rem);
      leading = 1.15;
    } else if (props.variant === "supporting" || props.variant === "label" || kind === "badge" || kind === "button") {
      font *= kind === "button" ? .9375 : props.variant === "supporting" ? .9 : .875;
    }
    font = length(style.size, font) ?? font;
    const lineHeight = length(style.lineHeight, font, font) ?? font * leading;
    const text = node.text ?? "";
    const useRoboto = style.font === undefined || style.font === "Roboto";
    const level = kind === "heading" ? Number(props.level ?? 1) : 0;
    const spacing = length(style.spacing, font, font) ?? (level === 1 ? -.025 : level === 2 ? -.012 : kind === "button" ? .005 : 0) * font;
    const inlineAdvance = textWidth(text, font, useRoboto, spacing);
    const inline = inlineKinds.has(kind);
    const checkbox = kind === "input" && props.type === "checkbox";
    const hasIcon = typeof props.icon === "string";
    const iconWidth = hasIcon ? 1.75 * rem : 0;
    const intrinsic = kind === "image" ? Number(props.width ?? available) :
      kind === "button" ? props.iconOnly ? 3 * rem :
        inlineAdvance + iconWidth + 2 * Math.min(1.375 * rem, .06875 * vw) + 2 :
      kind === "link" ? inlineAdvance + iconWidth + (node.parent && model.get(node.parent)?.kind === "nav" ? (vw < 600 ? 1.5 : 2.25) * rem : 0) :
      kind === "badge" ? Math.ceil(inlineAdvance) + 1.25 * rem : checkbox ? 1.25 * rem : available;
    const margin = length(style.margin, available, font) ?? 0;
    const declaredWidth = length(style.width, available, font);
    const declaredHeight = length(style.height, parentHeight, font);
    const preferredWidth = declaredWidth ?? allocated ?? Math.min(inline || checkbox ? intrinsic : available - margin * 2, available);
    const width = boundedSize(preferredWidth, style.minWidth, props.maxWidth ?? style.maxWidth ?? (kind === "text" ? rem * 42.125 : undefined), available, font);
    if (declaredWidth === undefined && inline && kind !== "image") caveats.add("intrinsic-inline-size");
    if (style.display === "inline" || style.display === "inline-flex" ||
      [style.width, style.height, style.minWidth, style.maxWidth, style.minHeight, style.maxHeight].some(v =>
        typeof v === "string" && /content$/.test(v))) caveats.add("css-intrinsic-size");
    if (style.height !== undefined && declaredHeight === undefined && style.height !== "auto") caveats.add("indefinite-percentage-height");
    if (node.children.length && (style.font !== undefined || style.size !== undefined || style.lineHeight !== undefined)) caveats.add("inherited-typography");
    const border = style.border !== undefined || kind === "card" && props.variant === "outlined" || kind === "table" ? 1 : 0;
    const pagePadding = clamp(2 * rem, vw * .045, 4 * rem);
    const cardPadding = clamp(1.25 * rem, vw * .025, 1.75 * rem);
    const padX = (length(style.inlinePadding ?? style.padding, width, font) ??
      (kind === "card" ? clamp(Math.min(1.25 * rem, vw * .0625), vw * .025, 1.75 * rem) : kind === "column" ? .75 * rem : 0)) + border;
    const padTop = (length(style.blockPadding ?? style.padding, width, font) ??
      (kind === "page" ? vw < 600 ? 1.75 * rem : pagePadding : kind === "card" ? cardPadding :
        kind === "table" ? 6 * rem : kind === "column" ? .75 * rem : 0)) + border;
    const padBottom = style.blockPadding === undefined && style.padding === undefined &&
      (kind === "table" || kind === "page") ? (kind === "table" ? 0 : pagePadding) + border : padTop;
    const innerWidth = Math.max(0, width - 2 * padX);
    const fieldRow = kind === "row" && node.children.some(child => fieldKinds.has(child.kind));
    const buttonRow = kind === "row" && !fieldRow && node.children.some(child => child.kind === "button");
    const gap = length(props.gap ?? style.gap, innerWidth, font) ?? (kind === "page" || kind === "grid" ? gutter :
      buttonRow ? rem / 2 : kind === "table" || kind === "item" ? 0 :
        kind === "row" || gridKinds.has(kind) ? rem : kind === "nav" ? rem * .375 : 0);
    const innerHeight = declaredHeight === undefined ? undefined : Math.max(0, declaredHeight - padTop - padBottom);
    const layout = String(style.display ?? (kind === "row" || kind === "nav" ? "flex" : gridKinds.has(kind) ? "grid" : "block"));
    const horizontal = /flex/.test(layout) && style.direction !== "column" && style.direction !== "column-reverse";
    const direction = String(style.direction ?? "row");
    const reverse = horizontal && direction === "row-reverse" || !horizontal && direction === "column-reverse";
    if (style.wrap === "wrap-reverse" || style.align === "baseline" || style.grow !== undefined && !horizontal ||
      style.padding !== undefined && Object.keys(style).indexOf("padding") > Object.keys(style).findIndex(k => k === "inlinePadding" || k === "blockPadding") &&
        (style.inlinePadding !== undefined || style.blockPadding !== undefined)) caveats.add("css-layout-detail");
    const inFlow = node.children.filter(child => child.style.position !== "absolute" && child.kind !== "dialog");
    const outOfFlow = node.children.filter(child => child.style.position === "absolute" && child.kind !== "dialog");
    const cols = layout === "grid"
      ? Number(style.columns ?? (kind === "grid" || kind === "repeat" && props.grid === true
        ? Math.max(1, Math.min(inFlow.length, Math.floor((innerWidth + gap) / (19 * rem + gap)))) : 1))
      : 1;
    const track = Math.max(0, (innerWidth - (cols - 1) * gap) / cols);
    type Track = { node: Node; width?: number; outer: number; grow: number };
    const rows: Track[][] = [];
    let line: Track[] = [];
    let used = 0;
    for (const child of reverse ? inFlow.toReversed() : inFlow) {
      const childMargin = length(child.style.margin, innerWidth) ?? 0;
      const childInline = inlineKinds.has(child.kind);
      const standardGrow = kind === "row" && !childInline ? 1 : 0;
      const flexBasis = length(child.style.basis, innerWidth, font) ?? length(child.style.width, innerWidth, font);
      const allocated = horizontal ? flexBasis ??
        (childInline ? undefined : (fieldKinds.has(child.kind) && vw < 600 ? innerWidth : Math.min(innerWidth, rem * 15))) :
        layout === "grid" && !childInline ? Math.max(0, track - 2 * childMargin) : undefined;
      const knownInline = childInline ? measure({ ...child, children: [] }, innerWidth).rect[2] : innerWidth;
      const outer = (allocated ?? knownInline) + 2 * childMargin;
      const wrap = style.wrap !== "nowrap" && (style.wrap !== undefined || kind === "row" || kind === "nav");
      if (line.length && (horizontal ? wrap && used + gap + outer > innerWidth + .01 : line.length >= cols)) {
        rows.push(line);
        line = [];
        used = 0;
      }
      used += (line.length ? gap : 0) + outer;
      line.push({ node: child, width: allocated, outer, grow: Number(child.style.grow ?? standardGrow) });
    }
    if (line.length) rows.push(line);
    const children: Box[] = [];
    let y = padTop;
    for (const [index, tracks] of rows.entries()) {
      const occupied = tracks.reduce((sum, b) => sum + (layout === "grid" ? track : b.outer), gap * (tracks.length - 1));
      const spare = innerWidth - occupied;
      const growth = tracks.reduce((sum, track) => sum + track.grow, 0);
      if (horizontal && tracks.some(track => track.node.style.width !== undefined || track.node.style.minWidth !== undefined ||
        track.node.style.maxWidth !== undefined) && (growth > 0 || spare < 0)) caveats.add("flex-size-constraints");
      const row = tracks.map(track => {
        const delta = !horizontal ? 0 : spare < 0 ? spare * track.outer / Math.max(1, occupied) :
          growth ? spare * track.grow / growth : 0;
        const basis = track.width === undefined && !delta ? undefined :
          Math.max(0, (track.width ?? track.outer - 2 * (length(track.node.style.margin, innerWidth) ?? 0)) + delta);
        return measure(track.node, innerWidth, basis, innerHeight);
      });
      const previous = rows[index - 1]?.[0]?.node;
      if (kind === "page" && previous && row.length === 1) {
        const node = row[0]!.node;
        if (previous.kind === "heading" && (previous.props.level ?? 1) === 1 && node.kind === "text") y += .75 * rem - gap;
        if ((node.props.role === "status" || node.props.live === true && node.props.role === undefined) && node.text === "" &&
          (node.style.margin ?? 0) === 0) y -= previous.kind === "heading" && (previous.props.level ?? 1) === 1 && node.kind === "text" ? .75 * rem : gap;
      }
      const justify = style.justify;
      const extra = horizontal && growth === 0 && spare > 0 ? spare : 0;
      const step = justify === "space-between" && row.length > 1 ? extra / (row.length - 1) :
        justify === "space-around" ? extra / row.length : justify === "space-evenly" ? extra / (row.length + 1) : 0;
      let x = padX + (justify === "end" ? extra : justify === "center" ? extra / 2 :
        justify === "space-around" ? step / 2 : justify === "space-evenly" ? step : 0);
      const rowHeight = Math.max(0, ...row.map(b => b.flowHeight + 2 * b.margin));
      for (const b of row) {
        const positionX = x + b.margin;
        b.rect[0] += node.rtl ? width - positionX - b.rect[2] : positionX;
        const free = rowHeight - b.flowHeight - 2 * b.margin;
        const align = style.align ?? (fieldRow ? "end" : buttonRow ? "center" : "start");
        b.rect[1] += y + b.margin + (align === "end" ? free : align === "center" ? free / 2 : 0);
        x += (layout === "grid" ? track : b.rect[2] + 2 * b.margin) + gap + step;
        children.push(b);
      }
      y += rowHeight + gap;
    }
    if (rows.length) y -= gap;
    const visibleText = textKinds.has(kind);
    const textHeight = visibleText && text ? (props.clip || ["button", "badge", "link"].includes(kind) ? 1 :
      estimateLines(text, font, Math.max(1, innerWidth), useRoboto, spacing)) * lineHeight : 0;
    if (visibleText && text || ["input", "textarea", "select"].includes(kind)) caveats.add("text-metrics");
    const nativeHeight = checkbox ? 1.25 * rem : kind === "input" || kind === "select" ? 3.25 * rem :
      kind === "textarea" ? (Number(props.rows ?? 2) * 1.4 + 1.75) * rem :
      kind === "image" ? (props.width && props.height ? width * Number(props.height) / Number(props.width) : width * .56) :
      kind === "table" ? 7 * rem : kind === "progress" ? rem : kind === "audio" || kind === "video" ? 3.5 * rem : 0;
    if (kind === "image" && !(props.width && props.height)) caveats.add("intrinsic-media-size");
    if (kind === "repeat" || kind === "table") caveats.add("collection-rows");
    if (kind === "dialog" || node.children.some(child => child.kind === "dialog")) caveats.add("modal-state");
    const contentHeight = Math.max(y - padTop, textHeight, nativeHeight,
      kind === "button" ? (node.parent && model.get(node.parent)?.children.some(child => fieldKinds.has(child.kind)) &&
        model.get(node.parent)?.kind === "row" ? 3.25 : 3) * rem :
        kind === "link" || kind === "badge" ? 2.75 * rem : kind === "divider" ? 1 : 0);
    const height = boundedSize(declaredHeight ?? contentHeight + padTop + padBottom, style.minHeight, style.maxHeight, parentHeight, font);
    if (props.clip === true && inlineAdvance > innerWidth + 1) issue("text-clipping", node.id, node.id, true);
    for (const child of outOfFlow) {
      const b = measure(child, width - border * 2, undefined, height - border * 2);
      if (style.position !== "relative" && style.position !== "absolute" || child.style.x === undefined || child.style.y === undefined) {
        b.caveats.add("absolute-containing-block");
      }
      const x = length(child.style.x, width - border * 2, font) ?? 0;
      b.rect[0] = child.rtl ? width - border - x - b.margin - b.rect[2] : border + x + b.margin;
      b.rect[1] = border + (length(child.style.y, height - border * 2, font) ?? 0) + b.margin;
      children.push(b);
    }
    const x = style.position === "relative" ? length(style.x, available, font) ?? 0 : 0;
    const shift = style.position === "relative" ? length(style.y, parentHeight, font) ?? 0 : 0;
    const labelHeight = !checkbox && fieldKinds.has(kind) ? rem * .875 * 1.5 *
      estimateLines(text, rem * .875, Math.max(1, width), useRoboto) + rem * .375 : 0;
    const flowCaveats = new Set(caveats);
    if (declaredHeight === undefined) {
      for (const child of children) {
        if (child.node.style.position !== "absolute") for (const caveat of child.flowCaveats) flowCaveats.add(caveat);
      }
    }
    const flow = layout === "grid" ? "grid/" + cols : horizontal ? layout + "/" + direction : layout;
    return { node, layout: flow, rect: [node.rtl ? -x : x, shift + labelHeight, width, height],
      flowHeight: checkbox ? Math.max(height, rem * 2.75) : height + labelHeight, margin, caveats, flowCaveats, children };
  }

  const nav = [...model.values()].filter(node => !node.parent && node.kind === "nav");
  const mainWidth = Math.max(0, Math.min(70 * rem, vw - 2 * defaultEdge));
  let header = spatial.brand || nav.length ? 4.5 * rem + 1 : 0;
  const roots = nav.map(node => {
    const natural = node.children.reduce((sum, child) => sum + measure(child, mainWidth).rect[2], 0) +
      Math.max(0, node.children.length - 1) * .375 * rem;
    const navWidth = vw < 600 ? mainWidth : Math.min(mainWidth, natural);
    const box = measure(node, mainWidth, navWidth);
    box.caveats.add("app-bar-layout");
    const onRight = spatial.brand ? !node.rtl : node.rtl;
    box.rect[0] += (vw - mainWidth) / 2 + (onRight ? mainWidth - box.rect[2] : 0);
    box.rect[1] += rem * (spatial.brand && vw < 600 ? 3.5 : .875);
    header = Math.max(header, box.rect[1] + box.rect[3] + .75 * rem + 1);
    return box;
  });
  const main = model.get(page);
  if (main) {
    const box = measure(main, vw, mainWidth);
    box.rect[0] += (vw - box.rect[2]) / 2;
    box.rect[1] += header;
    if (nav.length) box.caveats.add("app-bar-layout");
    roots.push(box);
  }
  const elements: Item[] = [];
  const relationIds = new Set(options.relations?.flatMap(({ from, to }) => [from, to]));
  const relationBoxes = new Map<string, { rect: Rect; estimated: boolean }>();
  function emit(box: Box, originX: number, originY: number, inherited: ReadonlySet<string>, selected: boolean) {
    const [x, y, w, h] = box.rect;
    const { node } = box;
    const caveats = new Set([...inherited, ...box.caveats]);
    const boundsCaveats = new Set([...caveats, ...box.flowCaveats]);
    const scope = selected || node.id === options.id;
    attached.set(node.id, box);
    const appearance: Record<string, Scalar> = {};
    if (app.sourceMap[node.id.split("--item--")[0]!]?.style) appearance.style = app.sourceMap[node.id.split("--item--")[0]!]!.style!;
    if (node.props.variant && !node.caveats.includes("private-content")) appearance.variant = node.props.variant;
    if (node.props.level && !node.caveats.includes("private-content")) appearance.level = node.props.level;
    for (const key of paintKeys) if (node.style[key] !== undefined) appearance[key] = node.style[key]!;
    if (scope && node.kind !== "item" && !node.caveats.includes("private-content")) {
      elements.push([node.id, node.kind, node.parent ?? null, [round(originX + x), round(originY + y), round(w), round(h)],
        box.layout, [...boundsCaveats], appearance]);
    }
    if (relationIds.has(node.id) && node.kind !== "item" && !node.caveats.includes("private-content")) {
      relationBoxes.set(node.id, { rect: [originX + x, originY + y, w, h], estimated: boundsCaveats.size > 0 });
    }
    if (!node.caveats.includes("private-content")) {
      if (originX + x < -.1 || originX + x + w > vw + .1) issue("horizontal-overflow", node.id, "viewport", boundsCaveats.size > 0);
      const siblings: Box[] = [];
      for (const child of box.children) {
        if (child.node.caveats.includes("private-content")) continue;
        const [cx, cy, cw, ch] = child.rect;
        const estimated = boundsCaveats.size > 0 || child.flowCaveats.size > 0;
        if (cx < -.1 || cy < -.1 || cx + cw > w + .1 || cy + ch > h + .1) {
          const clip = node.props.clip === true || node.style.overflow === "hidden" || node.style.overflow === "clip";
          if (clip || node.style.overflow !== "auto" && node.style.overflow !== "scroll") {
            issue(clip ? "clipping" : "overflow", child.node.id, node.id, estimated);
          }
        }
        for (const other of siblings) {
          if (++comparisons > 50000) { findingsTruncated = true; break; }
          const [ox, oy, ow, oh] = other.rect;
          if (Math.min(cx + cw, ox + ow) - Math.max(cx, ox) > .1 && Math.min(cy + ch, oy + oh) - Math.max(cy, oy) > .1) {
            issue("overlap", child.node.id, other.node.id, estimated || other.flowCaveats.size > 0);
          }
        }
        siblings.push(child);
      }
    }
    const earlier = new Set(caveats);
    for (const child of box.children) {
      emit(child, originX + x, originY + y, new Set(earlier), scope);
      if (child.node.style.position !== "absolute") for (const caveat of child.flowCaveats) earlier.add(caveat);
    }
  }
  for (const root of roots) emit(root, 0, 0, new Set(), options.id === undefined);
  const scopedIds = options.id === undefined ? undefined : new Set(elements.map(item => item[0]));
  const relations = options.relations?.map(({ from, to }): Relation | [string, string, null] => {
    const a = relationBoxes.get(from);
    const b = relationBoxes.get(to);
    if (!a || !b) return [from, to, null];
    const [x, y, w, h] = a.rect;
    const [bx, by, bw, bh] = b.rect;
    const overlap = Math.min(x + w, bx + bw) > Math.max(x, bx) && Math.min(y + h, by + bh) > Math.max(y, by);
    return [from, to, round(bx - x), round(by - y), round(bx - x - w), round(by - y - h), overlap,
      a.estimated || b.estimated ? "estimated" : "modeled"];
  });
  return {
    view, scheme: spatial.theme === "auto" ? view.scheme ?? "light" : spatial.theme,
    elements: elements.slice(offset, offset + limit), total: elements.length,
    scopeVisible: options.id === undefined || elements.length > 0 && attached.has(options.id),
    findings: scopedIds ? findings.filter(([, id, other]) => scopedIds.has(id) || scopedIds.has(other)) : findings,
    findingsTruncated,
    ...(relations?.length && { relations }),
  };
}

export function compareLayouts(before: ReturnType<typeof predictLayout>, after: ReturnType<typeof predictLayout>) {
  if (before.page !== after.page || before.results.length !== after.results.length ||
    before.results.some(({ view }, i) => {
      const other = after.results[i]!.view;
      return view.width !== other.width || view.height !== other.height || (view.textScale ?? 1) !== (other.textScale ?? 1) ||
        (view.scheme ?? "light") !== (other.scheme ?? "light");
    })) {
    throw new Error("Layout comparison requires matching pages and views");
  }
  return before.results.map((result, index) => {
    const next = after.results[index]!;
    const beforeItems = new Map(result.elements.map(item => [item[0], item]));
    const afterItems = new Map(next.elements.map(item => [item[0], item]));
    return {
      view: result.view,
      truncated: result.total > result.elements.length || next.total > next.elements.length,
      changes: [...new Set([...beforeItems.keys(), ...afterItems.keys()])].flatMap(id => {
        const old = beforeItems.get(id);
        const updated = afterItems.get(id);
        return JSON.stringify(old) === JSON.stringify(updated) ? [] : [{ id, before: old?.slice(1) ?? null, after: updated?.slice(1) ?? null }];
      }),
      beforeFindings: result.findings,
      afterFindings: next.findings,
      ...(result.relations || next.relations ? { beforeRelations: result.relations, afterRelations: next.relations } : {}),
    };
  });
}

export function formatLayoutRows(report: ReturnType<typeof predictLayout>) {
  const lines = [
    "plan " + report.page + " " + report.authority + " " + report.accent,
    "box id parent kind x y w h layout caveats appearance",
    "finding code id relativeTo evidence",
    "unverified " + report.unverified.join(","),
  ];
  if (report.relationSchema) lines.push("relation " + report.relationSchema.join(" "));
  for (const result of report.results) {
    const { width, height, textScale } = result.view;
    lines.push("view " + [width, height, result.scheme, textScale ?? 1].join(" "));
    const names = [...new Set(result.elements.flatMap(item => item[5]))];
    if (names.length) lines.push("caveats " + names.join(","));
    for (const [id, kind, parent, rect, layout, caveats, appearance] of result.elements) {
      const flags = caveats.length ? caveats.map(name => names.indexOf(name) + 1).join(",") : "-";
      const paint = Object.entries(appearance).map(([key, value]) => key + "=" + JSON.stringify(value)).join(" ");
      lines.push(["box", id, parent ?? "-", kind, ...rect, layout, flags, ...(paint ? [paint] : [])].join(" "));
    }
    for (const finding of result.findings) lines.push("finding " + finding.join(" "));
    for (const [from, to, ...values] of result.relations ?? []) {
      lines.push(["relation", from, to, ...(values[0] === null ? ["unavailable"] : values)].join(" "));
    }
    if (!result.scopeVisible) lines.push("scope absent");
    if (result.total > result.elements.length) lines.push("total " + result.total);
    if (result.findingsTruncated) lines.push("findings truncated");
  }
  return lines.join("\n");
}
