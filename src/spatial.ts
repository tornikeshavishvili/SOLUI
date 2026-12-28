import type { compile } from "./compiler.js";
import { copyCollectionRows, selectCollectionRows, type Row } from "./collections.js";
import { flexWidths, type FlexTrack } from "./flex-geometry.js";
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
  origin?: string;
  offset?: number;
  limit?: number;
  state?: Record<string, Scalar>;
  collections?: Record<string, Row[]>;
  text?: Record<string, string>;
  includeText?: boolean;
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
  templateRowActions?: boolean;
  caveats: string[];
  children: Node[];
};
type Box = {
  node: Node;
  layout: string;
  rect: Rect;
  flowHeight: number;
  margin: number;
  border: number;
  font: number;
  positionedOutsideParent?: boolean;
  caveats: Set<string>;
  flowCaveats: Set<string>;
  children: Box[];
};

const typicalViews: View[] = [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 844, height: 390, scheme: "dark" }];
const gridKinds = new Set(["stack", "card", "grid", "form", "when", "repeat", "table"]);
const nativeKinds = new Set(["input", "select", "textarea", "audio", "video", "progress", "table", "menu", "dialog"]);
const inlineKinds = new Set(["button", "badge", "link", "image"]);
const fieldKinds = new Set(["input", "select", "textarea"]);
const textKinds = new Set(["heading", "text", "button", "badge", "link", "column", "empty", "menu"]);
const genericCaveats = ["intrinsic-font-metrics", "browser-and-device-styles", "post-action-and-host-state", "paint-and-accessibility"];
const paintKeys = ["bg", "color", "border", "radius", "opacity", "elevation", "font", "weight", "size", "layer", "textAlign"];
const clamp = (min: number, preferred: number, max: number) => Math.max(min, Math.min(preferred, max));
const round = (n: number) => Math.round(n * 10) / 10;

export function predictLayout(app: App, options: SpatialOptions = {}, baselineScope?: string) {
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
    (options.id !== baselineScope && !spatial.nodes.has(options.id.split("--item--")[0]!)))) {
    throw new Error("Unknown spatial ID " + options.id);
  }
  if (options.origin !== undefined && (typeof options.origin !== "string" || !options.origin)) {
    throw new Error("Expected a spatial origin ID");
  }
  if (options.includeText !== undefined && typeof options.includeText !== "boolean") {
    throw new Error("Expected a boolean includeText option");
  }
  const state = new Map(Object.entries(app.hotState));
  for (const [name, value] of Object.entries(options.state ?? {})) {
    if (!state.has(name) || typeof state.get(name) !== typeof value || (typeof value === "number" && !Number.isFinite(value))) {
      throw new Error("Invalid spatial state " + name);
    }
    state.set(name, value);
  }
  const collections = new Map(Object.entries(app.runtimeShape.collections));
  if (options.collections !== undefined && (!options.collections || typeof options.collections !== "object" || Array.isArray(options.collections))) {
    throw new Error("Expected a collection snapshot object");
  }
  for (const [name, rows] of Object.entries(options.collections ?? {})) {
    if (!collections.has(name)) throw new Error("Unknown collection " + name);
    collections.set(name, copyCollectionRows(name, rows, spatial.collectionFields.get(name) ?? new Set()));
  }
  for (const [id, value] of Object.entries(options.text ?? {})) {
    const node = spatial.nodes.get(id.split("--item--")[0]!);
    if (!node || node.private || typeof value !== "string" || value.length > 10000) throw new Error("Invalid spatial text for " + id);
  }
  return {
    authority: "pre-render",
    page,
    ...(options.origin !== undefined && { origin: options.origin }),
    accent: spatial.accent,
    schema: ["id", "kind", "parent", "xywh", "layout", "caveats", "appearance"],
    findingSchema: ["code", "id", "relativeTo", "evidence"],
    ...(options.relations?.length && { relationSchema: ["from", "to", "dx", "dy", "gapX", "gapY", "overlap", "evidence"] }),
    unverified: [...genericCaveats, ...(options.customCss ? ["custom-css"] : []), ...(options.host ? ["trusted-host"] : [])],
    results: views.map(view => predictView(app, spatial, options, view, state, collections, page, offset, limit)),
  };
}

function predictView(app: App, spatial: Spatial, options: SpatialOptions, view: View, state: Map<string, Scalar>,
  collections: ReadonlyMap<string, readonly Row[]>, page: string, offset: number, limit: number) {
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
    if (entry.parent && !parent || parent?.kind === "menu" || !entry.parent && entry.kind === "page" && id !== page) continue;
    const preset = spatial.styles.get(original.style);
    const style = styleValues(preset, vw, original.visual);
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
  function instance(template: Node, key: string, fields: Record<string, Scalar>, parent: string, templateRowActions = false): Node {
    const id = template.id + "--item--" + key;
    const fieldText = template.props.field !== undefined && !template.caveats.includes("private-content")
      ? String(fields[String(template.props.field)] ?? "") : template.text;
    const text = Object.hasOwn(options.text ?? {}, id) ? options.text?.[id] : fieldText;
    return { ...template, id, parent, text, templateRowActions, children: template.children.map((child, i) =>
      instance(child, key, fields, id, template.kind === "card" && i === template.children.length - 1 &&
        child.kind === "row" && child.children.some(item => item.kind === "button"))) };
  }
  for (const node of model.values()) {
    if (node.kind !== "repeat" && node.kind !== "table") continue;
    const collection = collections.get(String(node.props.collection)) ?? [];
    const rows = selectCollectionRows(collection, node.props.filter ? String(state.get(String(node.props.filter))) : "",
      typeof node.props.sort === "string" ? node.props.sort : undefined, spatial.lang);
    const rowBudget = Math.min(24, 1000 - sampledRows);
    const samples = rows.slice(0, rowBudget);
    sampledRows += samples.length;
    if (rows.length > samples.length) node.caveats.push("collection-sample");
    const templates = node.children;
    node.children = samples.map((row): Node => {
      const id = node.id + "--item--" + row.key;
      return { id, kind: "item", parent: node.id, props: {}, style: node.kind === "table" ? { display: "grid", columns: templates.length } : {},
        rtl: node.rtl, caveats: [],
        children: templates.map(child => instance(child, row.key, row.fields, node.id)) };
    });
    if (!rows.length && node.props.empty) {
      const isTable = node.kind === "table";
      node.children.push({ id: node.id, kind: "empty", parent: node.id, props: {},
        style: { inlinePadding: ".75rem", blockPadding: isTable ? ".75rem" : "2rem" },
        rtl: node.rtl, caveats: [...node.caveats, "collection-rows"], text: String(node.props.empty), children: [] });
    }
  }
  const sampled = [...model.values()].some(node => node.caveats.includes("collection-sample"));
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
  function measure(node: Node, available: number, allocated?: number | { flex: number }, parentHeight?: number, headingSummary = false): Box {
    const { style, kind, props } = node;
    const parent = node.parent ? model.get(node.parent) : undefined;
    const navLink = kind === "link" && parent?.kind === "nav";
    const caveats = new Set(node.caveats);
    if (options.customCss) caveats.add("custom-css");
    if (options.host) caveats.add("trusted-host");
    if (nativeKinds.has(kind)) caveats.add("native-or-interactive-layout");
    if (kind === "slot") caveats.add("extension-content");
    let font = headingSummary ? 1.0625 * rem : rem;
    let leading = 1.5;
    if (kind === "heading") {
      const level = Number(props.level ?? 1);
      const headline = vw < 600 ? 1.5 * rem : clamp(2 * rem, .033 * vw, 2.875 * rem);
      font = level === 1 ? headline : (level === 2 ? 1.375 : level === 3 ? 1.125 : 1) * rem;
      leading = level === 1 ? 1.15 : level === 2 ? 1.28 : level === 3 ? 1.35 : 1.4;
    } else if (props.variant === "display") {
      font = clamp(2.2 * rem, .05 * vw, 3.5 * rem);
      leading = 1.15;
    } else if (kind === "button" || navLink) {
      font *= .9375;
      leading = kind === "button" ? 1.4 : 1.5;
    } else if (kind === "badge") {
      font *= .8125;
      leading = 1.3;
    } else if (props.variant === "supporting" || props.variant === "label") {
      font *= props.variant === "supporting" ? .9 : .875;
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
    const buttonPadding = props.variant === "text" ? 2 * Math.min(.875 * rem, .04375 * vw) :
      Math.min(1.375 * rem, .06875 * vw) + (hasIcon ? Math.min(rem, .05 * vw) : Math.min(1.375 * rem, .06875 * vw));
    const intrinsic = kind === "image" ? Number(props.width ?? available) :
      kind === "button" ? props.iconOnly ? 3 * rem :
        inlineAdvance + iconWidth + buttonPadding + 2 :
      kind === "link" ? inlineAdvance + iconWidth + (navLink ? (vw < 600 ? 1.5 : 2.25) * rem : 0) :
      kind === "badge" ? Math.ceil(inlineAdvance) + 1.25 * rem : checkbox ? 1.25 * rem : available;
    const margin = length(style.margin, available, font) ?? 0;
    const declaredWidth = length(style.width, available, font);
    const declaredHeight = length(style.height, parentHeight, font);
    const preferredWidth = typeof allocated === "object" ? allocated.flex :
      declaredWidth ?? allocated ?? Math.min(inline || checkbox ? intrinsic : available - margin * 2, available);
    const width = boundedSize(preferredWidth, style.minWidth, props.maxWidth ?? style.maxWidth ??
      (kind === "text" ? textWidth("0", font, useRoboto) * 75 : undefined), available, font);
    if (declaredWidth === undefined && inline && kind !== "image") caveats.add("intrinsic-inline-size");
    if (style.display === "inline" || style.display === "inline-flex" ||
      [style.width, style.height, style.minWidth, style.maxWidth, style.minHeight, style.maxHeight].some(v =>
        typeof v === "string" && /content$/.test(v))) caveats.add("css-intrinsic-size");
    if (style.height !== undefined && declaredHeight === undefined && style.height !== "auto") caveats.add("indefinite-percentage-height");
    if (node.children.length && (style.font !== undefined || style.size !== undefined || style.lineHeight !== undefined)) caveats.add("inherited-typography");
    const border = style.border !== undefined || kind === "card" && props.variant === "outlined" || kind === "table" ? 1 : 0;
    const pagePadding = clamp(2 * rem, vw * .045, 4 * rem);
    const cardPadding = clamp(1.25 * rem, vw * .025, 1.75 * rem);
    const padX = (length(style.inlinePadding, width, font) ??
      (kind === "card" ? clamp(Math.min(1.25 * rem, vw * .0625), vw * .025, 1.75 * rem) : kind === "column" ? .75 * rem : 0)) + border;
    const cardActions = node.templateRowActions;
    const padTop = (length(style.blockPadding, width, font) ??
      (kind === "page" ? vw < 600 ? 1.75 * rem : pagePadding : kind === "card" ? cardPadding :
        kind === "table" ? 6 * rem : kind === "column" ? .75 * rem : cardActions ? .5 * rem : 0)) + border;
    const padBottom = style.blockPadding === undefined
      ? kind === "table" || cardActions ? border : kind === "page" ? pagePadding + border : padTop : padTop;
    const innerWidth = Math.max(0, width - 2 * padX);
    const fieldRow = kind === "row" && node.children.some(child => fieldKinds.has(child.kind));
    const buttonRow = kind === "row" && !fieldRow && node.children.some(child => child.kind === "button");
    const layout = String(style.display ?? (kind === "row" || kind === "nav" ? "flex" : gridKinds.has(kind) ? "grid" : "block"));
    const defaultGap = kind === "page" || kind === "grid" || kind === "repeat" && props.grid === true ? gutter :
      kind === "form" ? 1.25 * rem : kind === "repeat" ? .875 * rem :
      buttonRow ? rem / 2 : kind === "table" || kind === "item" ? 0 :
        kind === "row" || gridKinds.has(kind) ? rem : kind === "nav" ? rem * .375 : 0;
    const innerHeight = declaredHeight === undefined ? undefined : Math.max(0,
      boundedSize(declaredHeight, style.minHeight, style.maxHeight, parentHeight, font) - padTop - padBottom);
    const gapValue = props.gap ?? style.gap;
    const laidOutWithGaps = layout === "grid" || /flex/.test(layout);
    const inlineGap = laidOutWithGaps ? length(gapValue, innerWidth, font) ?? defaultGap : 0;
    const relativeGap = typeof gapValue === "string" && gapValue.endsWith("%");
    const blockGap = laidOutWithGaps ? length(gapValue, innerHeight, font) ?? (relativeGap ? 0 : defaultGap) : kind === "page" ? gutter : 0;
    if (relativeGap && innerHeight === undefined && layout === "grid") caveats.add("cyclic-grid-gap");
    if (layout === "block" && node.children.some(child => child.style.margin !== undefined)) caveats.add("block-margin-collapse");
    const horizontal = /flex/.test(layout) && style.direction !== "column" && style.direction !== "column-reverse";
    const direction = String(style.direction ?? "row");
    const reverseInline = horizontal && direction === "row-reverse";
    const reverseBlock = /flex/.test(layout) && direction === "column-reverse";
    if (style.wrap === "wrap-reverse" || style.align === "baseline" || style.grow !== undefined && !horizontal) caveats.add("css-layout-detail");
    const inFlow = node.children.filter(child => child.style.position !== "absolute" && child.kind !== "dialog");
    const cols = layout === "grid"
      ? Number(style.columns ?? (kind === "grid" || kind === "repeat" && props.grid === true
        ? Math.max(1, Math.min(inFlow.length, Math.floor((innerWidth + inlineGap) / (19 * rem + inlineGap)))) : 1))
      : 1;
    const track = Math.max(0, (innerWidth - (cols - 1) * inlineGap) / cols);
    type Track = FlexTrack & { node: Node; allocation?: number; outer: number };
    const rows: Track[][] = [];
    let line: Track[] = [];
    let used = 0;
    for (const child of reverseBlock ? inFlow.toReversed() : inFlow) {
      const childMargin = length(child.style.margin, innerWidth) ?? 0;
      const childInline = inlineKinds.has(child.kind);
      const standardGrow = kind === "row" && !childInline || kind === "nav" && child.kind === "link" && vw < 600 ? 1 : 0;
      const defaultBasis = kind === "row" && !childInline
        ? fieldKinds.has(child.kind) && vw < 600 ? innerWidth : 15 * rem : undefined;
      const declaredBasis = length(child.style.basis, innerWidth, font);
      const declaredWidth = length(child.style.width, innerWidth, font);
      const flexBasis = declaredBasis ?? (child.style.basis === "auto" ? undefined : defaultBasis) ?? declaredWidth;
      const allocation = horizontal ? flexBasis :
        layout === "grid" && !childInline ? Math.max(0, track - 2 * childMargin) : undefined;
      const basis = allocation ?? (childInline ? measure({ ...child, children: [] }, innerWidth).rect[2] : innerWidth);
      if (horizontal && !childInline && flexBasis === undefined) caveats.add("flex-intrinsic-basis");
      const min = length(child.style.minWidth, innerWidth) ?? 0;
      const max = length(child.props.maxWidth ?? child.style.maxWidth, innerWidth) ?? Infinity;
      const outer = Math.max(min, Math.min(basis, max)) + 2 * childMargin;
      const wrap = style.wrap !== "nowrap" && (style.wrap !== undefined || kind === "row" || kind === "nav");
      if (line.length && (horizontal ? wrap && used + inlineGap + outer > innerWidth + .01 : line.length >= cols)) {
        rows.push(line);
        line = [];
        used = 0;
      }
      used += (line.length ? inlineGap : 0) + outer;
      line.push({ node: child, allocation, basis, outer, min, max, margin: childMargin, grow: Number(child.style.grow ?? standardGrow) });
    }
    if (line.length) rows.push(line);
    if (horizontal && rows.length > 1 && innerHeight !== undefined) caveats.add("flex-line-cross-alignment");
    const children: Box[] = [];
    let y = padTop;
    for (const [index, tracks] of rows.entries()) {
      const previous = rows[index - 1]?.[0]?.node;
      const isHeadingSummary = kind === "page" && previous?.kind === "heading" && (previous.props.level ?? 1) === 1;
      const widths = horizontal ? flexWidths(tracks, innerWidth, inlineGap) : undefined;
      const row = tracks.map((track, i) => measure(track.node, innerWidth, widths ? { flex: widths[i]! } : track.allocation,
        innerHeight, isHeadingSummary && track.node.kind === "text"));
      if (kind === "page" && previous && row.length === 1) {
        const node = row[0]!.node;
        if (isHeadingSummary && node.kind === "text") y += .75 * rem - blockGap;
        if ((node.props.role === "status" || node.props.live === true && node.props.role === undefined) && node.text === "" &&
          (node.style.margin ?? 0) === 0) y -= isHeadingSummary && node.kind === "text" ? .75 * rem : blockGap;
      }
      const justify = style.justify;
      const occupied = row.reduce((sum, box) => sum + box.rect[2] + box.margin * 2, inlineGap * (row.length - 1));
      const extra = horizontal ? Math.max(0, innerWidth - occupied) : 0;
      const step = justify === "space-between" && row.length > 1 ? extra / (row.length - 1) :
        justify === "space-around" ? extra / row.length : justify === "space-evenly" ? extra / (row.length + 1) : 0;
      let x = padX + (justify === "end" ? extra : justify === "center" ? extra / 2 :
        justify === "space-around" ? step / 2 : justify === "space-evenly" ? step : 0);
      const rowHeight = Math.max(0, ...row.map(b => b.flowHeight + 2 * b.margin));
      for (const b of row) {
        const positionX = x + b.margin;
        b.rect[0] += node.rtl !== reverseInline ? width - positionX - b.rect[2] : positionX;
        const free = rowHeight - b.flowHeight - 2 * b.margin;
        const align = style.align ?? (fieldRow ? "end" : buttonRow ? "center" : "start");
        b.rect[1] += y + b.margin + (align === "end" ? free : align === "center" ? free / 2 : 0);
        x += (layout === "grid" ? track : b.rect[2] + 2 * b.margin) + inlineGap + step;
        children.push(b);
      }
      y += rowHeight + blockGap;
    }
    if (rows.length) y -= blockGap;
    const visibleText = textKinds.has(kind);
    const textHeight = visibleText && text ? (props.clip || ["button", "badge", "link"].includes(kind) ? 1 :
      estimateLines(text, font, Math.max(1, innerWidth), useRoboto, spacing)) * lineHeight : 0;
    const buttonHeight = kind === "button" && !props.iconOnly ? .7 * rem * 2 + 2 +
      estimateLines(text, font, Math.max(1, width - buttonPadding - iconWidth - 2), useRoboto, spacing) * lineHeight : 0;
    if (visibleText && text || ["input", "textarea", "select"].includes(kind)) caveats.add("text-metrics");
    const nativeHeight = checkbox ? 1.25 * rem : kind === "input" || kind === "select" ? 3.25 * rem :
      kind === "textarea" ? (Number(props.rows ?? 2) * 1.4 + 1.75) * rem :
      kind === "image" ? (props.width && props.height ? width * Number(props.height) / Number(props.width) : width * .56) :
      kind === "table" ? 7 * rem : kind === "progress" ? rem : kind === "audio" || kind === "video" ? 3.5 * rem : 0;
    if (kind === "image" && !(props.width && props.height)) caveats.add("intrinsic-media-size");
    if (kind === "repeat" || kind === "table") caveats.add("collection-rows");
    if (kind === "dialog" || node.children.some(child => child.kind === "dialog")) caveats.add("modal-state");
    const contentHeight = Math.max(y - padTop, textHeight, nativeHeight, buttonHeight,
      kind === "button" ? (node.parent && model.get(node.parent)?.children.some(child => fieldKinds.has(child.kind)) &&
        model.get(node.parent)?.kind === "row" ? 3.25 : 3) * rem :
        kind === "link" ? 2.75 * rem : kind === "badge" ? font * leading + .7 * rem :
          kind === "menu" ? 3 * rem : kind === "divider" ? 1 : 0);
    const height = boundedSize(declaredHeight ?? contentHeight + padTop + padBottom, style.minHeight, style.maxHeight, parentHeight, font);
    if (props.clip === true && inlineAdvance > innerWidth + 1) issue("text-clipping", node.id, node.id, true);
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
      flowHeight: checkbox ? Math.max(height, rem * 2.75) : height + labelHeight, margin, border, font, caveats, flowCaveats, children };
  }

  function placePositioned(box: Box, parentX: number, parentY: number, containing: Rect) {
    const [x, y, width, height] = box.rect;
    const originX = parentX + x;
    const originY = parentY + y;
    const { position } = box.node.style;
    const ownBlock = position === "relative" || position === "absolute";
    const border = box.border;
    const block: Rect = ownBlock
      ? [originX + border, originY + border, Math.max(0, width - border * 2), Math.max(0, height - border * 2)]
      : containing;
    const [bx, by, bw, bh] = block;
    for (const child of box.node.children) {
      if (child.style.position !== "absolute" || child.kind === "dialog") continue;
      const layout = measure(child, bw, undefined, bh);
      const inline = length(child.style.x, bw, layout.font);
      const vertical = length(child.style.y, bh, layout.font);
      if (inline === undefined || vertical === undefined) layout.caveats.add("absolute-static-position");
      if (length(child.style.width, bw, layout.font) === undefined && !inlineKinds.has(child.kind)) {
        layout.caveats.add("absolute-intrinsic-width");
      }
      const inset = (inline ?? 0) + layout.margin;
      layout.rect[0] = bx - originX + (child.rtl ? bw - inset - layout.rect[2] : inset);
      layout.rect[1] = by - originY + (vertical ?? 0) + layout.margin;
      layout.positionedOutsideParent = !ownBlock;
      box.children.push(layout);
    }
    for (const child of box.children) placePositioned(child, originX, originY, block);
  }

  const nav = [...model.values()].filter(node => !node.parent && node.kind === "nav");
  const mainWidth = Math.max(0, Math.min(length(spatial.maxWidth, vw) ?? 70 * rem, vw - 2 * defaultEdge));
  const brandFont = 1.375 * rem;
  const brandIcon = spatial.brandIcon ? 2.625 * rem : 0;
  const brandHeight = spatial.brand ? Math.max(spatial.brandIcon ? 2 * rem : 0,
    1.25 * brandFont * estimateLines(spatial.brandTitle, brandFont, Math.max(1, mainWidth - brandIcon), true, -.025 * brandFont)) : 0;
  let header = spatial.brand || nav.length ? Math.max(4.5 * rem, brandHeight + 1.5 * rem) + 1 : 0;
  const roots = nav.map(node => {
    const natural = node.children.reduce((sum, child) => sum + measure(child, mainWidth).rect[2], 0) +
      Math.max(0, node.children.length - 1) * .375 * rem;
    const navWidth = vw < 600 ? mainWidth : Math.min(mainWidth, natural);
    const box = measure(node, mainWidth, navWidth);
    box.caveats.add("app-bar-layout");
    const onRight = spatial.brand ? !node.rtl : node.rtl;
    box.rect[0] += (vw - mainWidth) / 2 + (onRight ? mainWidth - box.rect[2] : 0);
    box.rect[1] += vw < 600 ? rem + (spatial.brand ? brandHeight + .75 * rem : 0) : .875 * rem;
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
  for (const root of roots) placePositioned(root, 0, 0, [0, 0, vw, vh]);
  const elements: Item[] = [];
  const relationIds = new Set(options.relations?.flatMap(({ from, to }) => [from, to]));
  if (options.origin !== undefined) relationIds.add(options.origin);
  const relationBoxes = new Map<string, { rect: Rect; estimated: boolean }>();
  function emit(box: Box, originX: number, originY: number, inherited: ReadonlySet<string>, selected: boolean) {
    const [x, y, w, h] = box.rect;
    const { node } = box;
    const caveats = new Set([...inherited, ...box.caveats]);
    const boundsCaveats = new Set([...caveats, ...box.flowCaveats]);
    const scope = selected || node.id === options.id;
    const internal = node.kind === "item" || node.kind === "empty";
    if (!internal) attached.set(node.id, box);
    const appearance: Record<string, Scalar> = {};
    if (app.sourceMap[node.id.split("--item--")[0]!]?.style) appearance.style = app.sourceMap[node.id.split("--item--")[0]!]!.style!;
    if (node.props.variant && !node.caveats.includes("private-content")) appearance.variant = node.props.variant;
    if (node.props.level && !node.caveats.includes("private-content")) appearance.level = node.props.level;
    for (const key of paintKeys) if (node.style[key] !== undefined) appearance[key] = node.style[key]!;
    if (scope && !internal && !node.caveats.includes("private-content")) {
      if (options.includeText && textKinds.has(node.kind) && !node.props.iconOnly) {
        appearance.fontPx = round(box.font);
        if (node.text && !node.caveats.includes("dynamic-content")) {
          const characters = Array.from(node.text);
          appearance.label = characters.slice(0, 120).join("");
          if (characters.length > 120) appearance.labelTruncated = true;
        }
      }
      elements.push([node.id, node.kind, node.parent ?? null, [originX + x, originY + y, w, h],
        box.layout, [...boundsCaveats], appearance]);
    }
    if (relationIds.has(node.id) && !internal && !node.caveats.includes("private-content")) {
      relationBoxes.set(node.id, { rect: [originX + x, originY + y, w, h], estimated: boundsCaveats.size > 0 });
    }
    if (node.kind !== "empty" && !node.caveats.includes("private-content")) {
      if (originX + x < -.1 || originX + x + w > vw + .1) issue("horizontal-overflow", node.id, "viewport", boundsCaveats.size > 0);
      const siblings: Box[] = [];
      for (const child of box.children) {
        if (child.node.kind === "empty" || child.node.caveats.includes("private-content")) continue;
        const [cx, cy, cw, ch] = child.rect;
        const estimated = boundsCaveats.size > 0 || child.flowCaveats.size > 0;
        if (!child.positionedOutsideParent && (cx < -.1 || cy < -.1 || cx + cw > w + .1 || cy + ch > h + .1)) {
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
  const origin = options.origin === undefined ? undefined : relationBoxes.get(options.origin);
  const originAvailable = options.origin === undefined || Boolean(origin);
  const [ox, oy] = origin?.rect ?? [0, 0];
  const boxes = originAvailable ? elements.slice(offset, offset + limit).map(
    ([id, kind, parent, [x, y, w, h], layout, caveats, appearance]): Item =>
      [id, kind, parent, [round(x - ox), round(y - oy), round(w), round(h)],
        layout, origin?.estimated ? [...caveats, "estimated-origin"] : caveats, appearance]) : [];
  return {
    view, scheme: spatial.theme === "auto" ? view.scheme ?? "light" : spatial.theme,
    elements: boxes, total: elements.length,
    ...(options.origin !== undefined && { originAvailable }),
    scopeVisible: options.id === undefined || elements.length > 0 && attached.has(options.id),
    ...(sampled && { sampled }),
    findings: scopedIds ? findings.filter(([, id, other]) => scopedIds.has(id) || scopedIds.has(other)) : findings,
    findingsTruncated,
    ...(relations?.length && { relations }),
  };
}

export function compareLayouts(before: ReturnType<typeof predictLayout>, after: ReturnType<typeof predictLayout>) {
  if (before.page !== after.page || before.origin !== after.origin || before.results.length !== after.results.length ||
    before.results.some(({ view }, i) => {
      const other = after.results[i]!.view;
      return view.width !== other.width || view.height !== other.height || (view.textScale ?? 1) !== (other.textScale ?? 1) ||
        (view.scheme ?? "light") !== (other.scheme ?? "light");
    })) {
    throw new Error("Layout comparison requires matching pages, views, and coordinate origins");
  }
  return before.results.map((result, index) => {
    const next = after.results[index]!;
    const beforeItems = new Map(result.elements.map(item => [item[0], item]));
    const afterItems = new Map(next.elements.map(item => [item[0], item]));
    const partialBefore = result.originAvailable === false || Boolean(result.sampled) || result.total > result.elements.length;
    const partialAfter = next.originAvailable === false || Boolean(next.sampled) || next.total > next.elements.length;
    return {
      view: result.view,
      truncated: partialBefore || partialAfter,
      ...(before.origin !== undefined && {
        beforeOriginAvailable: result.originAvailable,
        afterOriginAvailable: next.originAvailable,
      }),
      changes: [...new Set([...beforeItems.keys(), ...afterItems.keys()])].flatMap(id => {
        const old = beforeItems.get(id);
        const updated = afterItems.get(id);
        if (JSON.stringify(old) === JSON.stringify(updated)) return [];
        return [{
          id,
          before: old?.slice(1) ?? (partialBefore ? "unobserved" : null),
          after: updated?.slice(1) ?? (partialAfter ? "unobserved" : null),
        }];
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
  if (report.origin !== undefined) lines.push("origin " + report.origin);
  if (report.relationSchema) lines.push("relation " + report.relationSchema.join(" "));
  for (const result of report.results) {
    const { width, height, textScale } = result.view;
    lines.push("view " + [width, height, result.scheme, textScale ?? 1].join(" "));
    if (result.originAvailable === false) lines.push("origin unavailable");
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
    if (result.sampled) lines.push("collections sampled");
    if (result.total > result.elements.length) lines.push("total " + result.total);
    if (result.findingsTruncated) lines.push("findings truncated");
  }
  return lines.join("\n");
}
