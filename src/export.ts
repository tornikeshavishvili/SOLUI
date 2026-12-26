import { lstat, mkdir, open, readFile, realpath, rmdir, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { validAssetPath } from "./assets.js";
import { digest, type Manifest } from "./build.js";

const runtimeAssets = ["index.html", "app.css", "app.js", "host.js", "roboto.woff2", "third-party-licenses.txt"];

export async function exportSite(input: string, output: string, proof?: unknown) {
  const build = await realpath(input);
  const contents = await readFile(join(build, "solui-build.json"));
  if (proof !== undefined && (!proof || typeof proof !== "object" || !("passed" in proof) || proof.passed !== true ||
    !("build" in proof) || proof.build !== digest(contents))) throw new Error("Expected passing verification for this exact build");
  const manifest: Manifest = JSON.parse(contents.toString("utf8"));
  if (manifest.version !== 1 || !Array.isArray(manifest.assets) || !manifest.files) throw new Error("Invalid SOLUI build manifest");
  const assets = manifest.assets.map(asset => {
    if (typeof asset !== "string" || !validAssetPath(asset)) throw new Error("Invalid public asset path");
    return asset;
  });
  const publicFiles = new Map<string, Buffer>();
  for (const name of [...runtimeAssets, ...assets.map(asset => "assets/" + asset)]) {
    const requested = join(build, name);
    const filename = await realpath(requested);
    const child = relative(build, filename);
    if (isAbsolute(child) || child === ".." || child.startsWith(".." + sep) || !(await lstat(requested)).isFile()) {
      throw new Error("Invalid file in build " + name);
    }
    const bytes = await readFile(filename);
    if (digest(bytes) !== manifest.files[name]) throw new Error("Build changed since compilation: " + name);
    publicFiles.set(name, bytes);
  }
  publicFiles.set("solui-assets.json", Buffer.from(JSON.stringify(assets) + "\n"));
  const target = resolve(output);
  await mkdir(target);
  const written: string[] = [];
  const directories = new Set<string>();
  try {
    for (const [name, bytes] of publicFiles) {
      const filename = join(target, name);
      const parent = dirname(filename);
      await mkdir(parent, { recursive: true });
      for (let directory = parent; directory !== target; directory = dirname(directory)) directories.add(directory);
      const descriptor = await open(filename, "wx");
      written.push(filename);
      try {
        await descriptor.writeFile(bytes);
      } finally {
        await descriptor.close();
      }
    }
  } catch (error) {
    for (const filename of written) await unlink(filename);
    for (const directory of [...directories].sort((a, b) => b.length - a.length)) await rmdir(directory);
    await rmdir(target);
    throw error;
  }
  return { output: target, files: [...publicFiles.keys()] };
}
