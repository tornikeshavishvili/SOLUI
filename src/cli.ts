import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { compile } from "./compiler.js";
import { SourceError } from "./language.js";
import { theme } from "./theme.js";

async function main() {
  const [command, input, output, ...flags] = process.argv.slice(2);
  if (command !== "build" || !input || !output ||
    (flags.length !== 0 && (flags.length !== 2 || flags[0] !== "--css"))) {
    throw new Error("Usage: solui build <source.solui> <output-directory> [--css <trusted.css>]");
  }
  const source = await readFile(input, "utf8");
  const { html, js, sourceMap, cssOverrides } = compile(source);
  const customCss = flags[1] ? await readFile(flags[1], "utf8") : "";
  const dir = resolve(output);
  await mkdir(dir, { recursive: true });
  await Promise.all([
    writeFile(resolve(dir, "index.html"), html),
    writeFile(resolve(dir, "app.css"), theme + cssOverrides + "\n" + customCss),
    writeFile(resolve(dir, "app.js"), js),
    writeFile(resolve(dir, "solui-map.json"), JSON.stringify(sourceMap, null, 2) + "\n"),
  ]);
  console.log(JSON.stringify({ status: "built", output: dir, elements: Object.keys(sourceMap).length }));
}

main().catch((error: unknown) => {
  const diagnostic = error instanceof SourceError
    ? { error: error.message, location: error.location }
    : { error: error instanceof Error ? error.message : String(error) };
  console.error(JSON.stringify(diagnostic));
  process.exitCode = 1;
});
