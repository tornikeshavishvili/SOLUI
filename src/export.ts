import { mkdir, open, readFile, realpath, rmdir, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { digest, readPublishedFiles } from "./build.js";

export async function exportSite(input: string, output: string, proof?: unknown) {
  const build = await realpath(input);
  const contents = await readFile(join(build, "solui-build.json"));
  if (proof !== undefined && (!proof || typeof proof !== "object" || !("passed" in proof) || proof.passed !== true ||
    !("build" in proof) || proof.build !== digest(contents))) throw new Error("Expected passing verification for this exact build");
  const { files: publicFiles, assets } = await readPublishedFiles(build, contents);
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
