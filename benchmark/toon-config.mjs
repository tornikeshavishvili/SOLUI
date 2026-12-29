import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { decode, encode } from "@toon-format/toon";
import { getEncoding } from "js-tiktoken";

const encodings = ["o200k_base", "cl100k_base"].map(name => [name, getEncoding(name)]);
const files = [
  "starter/proxy.toon", "starter/fixtures.toon", "starter/scenarios.toon",
  "examples/directory.scenarios.json", "examples/workboard.scenarios.json",
];
const results = [];
for (const file of files) {
  const source = await readFile(file, "utf8");
  const toonSource = file.endsWith(".toon");
  const data = toonSource ? decode(source) : JSON.parse(source);
  const toon = toonSource ? source.trimEnd() : encode(data);
  const formattedJson = JSON.stringify(data, null, 2);
  const compactJson = JSON.stringify(data);
  assert.deepEqual(decode(toon), data, file);
  const texts = { toon, formattedJson, compactJson };
  results.push({
    file,
    tokens: Object.fromEntries(encodings.map(([name, encoding]) => [name, Object.fromEntries(
      Object.entries(texts).map(([format, value]) => [format, encoding.encode(value).length]),
    )])),
  });
}
const report = JSON.stringify({
  scope: "Identical structured input files. File tokens only. Excludes guide, model output, retries and context.",
  codec: "@toon-format/toon 4.4.0",
  tokenizer: "js-tiktoken 1.0.21",
  results,
}, null, 2) + "\n";
if (process.argv[2]) await writeFile(process.argv[2], report, { flag: "wx" });
else process.stdout.write(report);
