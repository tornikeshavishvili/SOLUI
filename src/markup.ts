import { parseSrcset } from "srcset";
import type { Element } from "./language.js";
import { escape, fail } from "./values.js";

const html = "a abbr address article aside audio b bdi bdo blockquote br button canvas caption cite code col colgroup data datalist dd del details dfn dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr i img input ins kbd label legend li main mark menu meter nav ol optgroup option output p picture pre progress q rp rt ruby s samp search section select small source span strong sub summary sup table tbody td textarea tfoot th thead time tr track u ul var video wbr";
const svg = "svg a circle clipPath defs desc ellipse filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset feSpecularLighting feTile feTurbulence g image line linearGradient marker mask path pattern polygon polyline radialGradient rect stop symbol text textPath title tspan use view";
const tags = new Set((html + " " + svg).split(" "));
export const voidMarkup = new Set("br col hr img input source track wbr".split(" "));
const internal = /^(?:data-solui(?:-|$)|data-(?:page|entered|bind|action|disabled-when|focusable-when-disabled|field|slot|mount|repeat|owner|key|style|private|empty|when|fallback|value|label-field|mounted)$)/i;
const urls = new Set(["href", "xlink:href", "src", "poster", "action", "formaction", "cite", "background", "longdesc"]);
const allowedURL = (value: string) => {
  const clean = value.replace(/[\u0000-\u0020\u007f]/g, "");
  const scheme = /^[A-Za-z][A-Za-z0-9+.-]*:/.exec(clean)?.[0].toLowerCase();
  return scheme === undefined || ["http:", "https:", "mailto:", "tel:"].includes(scheme);
};

export function allowedMarkupTag(tag: string) {
  return tags.has(tag) || /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/.test(tag);
}

export function imageCandidates(value: string) {
  try {
    const candidates = parseSrcset(value, { strict: true });
    return candidates.length ? candidates : undefined;
  } catch {
    return undefined;
  }
}

export function allowedMarkupAttribute(name: string, value: string) {
  const key = name.toLowerCase();
  return /^(?:[A-Za-z_][\w.-]*|xml:lang|xlink:href|xmlns:xlink)$/.test(name) &&
    !key.startsWith("on") && !internal.test(key) && !["srcdoc", "ping", "autofocus"].includes(key) &&
    (key !== "srcset" || imageCandidates(value)?.every(candidate => allowedURL(candidate.url)) === true) &&
    (!urls.has(key) || allowedURL(value));
}

export function markupAttributes(node: Element, excluded: readonly string[] = []) {
  const raw = node.props.attrs;
  if (raw === undefined) return "";
  let value: unknown;
  try { value = typeof raw === "string" ? JSON.parse(raw) : undefined; }
  catch { fail(node, "Expected attrs as a JSON object of attribute strings"); }
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(node, "Expected attrs as a JSON object of attribute strings");
  const emitted = new Set<string>();
  return Object.entries(value).map(([name, text]) => {
    const key = name.toLowerCase();
    if (typeof text !== "string" || !allowedMarkupAttribute(name, text) || excluded.includes(key) || emitted.has(key)) {
      fail(node, "Unsupported document attribute " + name);
    }
    emitted.add(key);
    return " " + name + '="' + escape(text) + '"';
  }).join("");
}
