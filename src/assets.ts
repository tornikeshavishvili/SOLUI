import type { Element } from "./language.js";
import { escape, fail, properties, string } from "./values.js";

const mediaTypes = new Map(Object.entries({
  avif: "image/avif", gif: "image/gif", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
  svg: "image/svg+xml", webp: "image/webp", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf",
  otf: "font/otf", webm: "video/webm", mp4: "video/mp4", mp3: "audio/mpeg", wav: "audio/wav",
  m4a: "audio/mp4", ogg: "audio/ogg", vtt: "text/vtt; charset=utf-8",
  css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8", ico: "image/x-icon",
}));

export function mediaType(path: string) {
  return mediaTypes.get(path.slice(path.lastIndexOf(".") + 1).toLowerCase());
}

export function validAssetPath(path: string) {
  const segments = path.split("/");
  return path.length < 512 && segments.every(part =>
    /^[\w-][\w.-]*$/.test(part) && !part.endsWith(".") && !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part)
  ) && segments.at(-1)!.includes(".") && mediaType(path) !== undefined;
}

export const documentAsset = (path: string) => /\.(?:css|js|mjs|json|ico)$/i.test(path);

export function renderMedia(node: Element, attrs: string, lang: string, assets: Set<string>) {
  const image = node.kind === "image";
  properties(node, image ? "src alt width height" : "src label captions", image ? "src alt" : "src label");
  const src = string(node, "src");
  const expected = image ? /\.(png|jpe?g|gif|webp|avif|svg)$/i : node.kind === "video" ? /\.(mp4|webm)$/i : /\.(ogg|wav|mp3|m4a)$/i;
  if (!validAssetPath(src) || !expected.test(src)) fail(node, "Expected a local " + node.kind + " asset path");
  assets.add(src);
  const media = attrs + ' src="assets/' + src + '"';
  if (image) {
    let size = "";
    for (const key of ["width", "height"]) {
      const value = node.props[key];
      if (value === undefined) continue;
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 16384) fail(node, "Invalid image " + key);
      size += " " + key + '="' + value + '"';
    }
    return "<img" + media + ' alt="' + escape(string(node, "alt")) + '"' + size + ' loading="lazy">';
  }
  const captions = string(node, "captions");
  if (captions && (!validAssetPath(captions) || !captions.endsWith(".vtt"))) fail(node, "Invalid captions path");
  if (captions) assets.add(captions);
  return "<" + node.kind + media + ' aria-label="' + escape(string(node, "label")) + '" controls preload="metadata">' +
    (captions ? '<track kind="captions" default src="assets/' + captions + '" srclang="' + lang + '">' : "") + "</" + node.kind + ">";
}
