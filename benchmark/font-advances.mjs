import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const prefix = process.argv[2];
if (!prefix) throw new Error("Usage: node benchmark/font-advances.mjs <prefix containing fontkit>");
const { create } = createRequire(resolve(prefix, "font-advances.cjs"))("fontkit");
const bytes = readFileSync(new URL(import.meta.resolve("@fontsource-variable/roboto/files/roboto-latin-wght-normal.woff2")));
const font = create(bytes);
console.log(JSON.stringify({
  font: font.familyName, unitsPerEm: font.unitsPerEm, weight: font.variationAxes.wght.default,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  ascii: Array.from({ length: 95 }, (_, index) => font.glyphForCodePoint(index + 32).advanceWidth),
}, null, 2));
