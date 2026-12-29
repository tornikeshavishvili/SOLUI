import { createHash, randomUUID } from "node:crypto";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { lstat, mkdir, open, readFile, readdir, realpath, rename, unlink, writeFile } from "node:fs/promises";
import { documentAsset, validAssetPath } from "./assets.js";
import { compile } from "./compiler.js";
import { loadProject } from "./project.js";
import { theme } from "./theme.js";

export type BuildOptions = { css?: string; host?: string; assets?: string };
export type CompiledApp = ReturnType<typeof compile>;
export type Manifest = {
  version: 1;
  source: string;
  assets: string[];
  files: Record<string, string>;
};

const runtimeFiles = ["index.html", "app.css", "app.js", "host.js", "roboto.woff2", "third-party-licenses.txt"];

export function digest(data: string | Buffer) {
  return createHash("sha256").update(data).digest("hex");
}

export async function readPublishedFiles(directory: string, manifest: Buffer, includeMap = false) {
  const root = await realpath(directory);
  const record: Manifest = JSON.parse(manifest.toString("utf8"));
  if (!record || record.version !== 1 || !Array.isArray(record.assets) || !record.files ||
    typeof record.files !== "object" || Array.isArray(record.files)) throw new Error("Invalid SOLUI build manifest");
  const assets = record.assets.map(asset => {
    if (typeof asset !== "string" || !validAssetPath(asset)) throw new Error("Invalid public asset path");
    return asset;
  });
  const names = [...runtimeFiles, ...assets.map(asset => "assets/" + asset)];
  if (includeMap) names.push("solui-map.json");
  const files = new Map<string, Buffer>();
  for (const name of names) {
    const path = join(root, name);
    const filename = await realpath(path);
    const child = relative(root, filename);
    if (isAbsolute(child) || child === ".." || child.startsWith(".." + sep) || !(await lstat(path)).isFile()) {
      throw new Error("Invalid file in build " + name);
    }
    const bytes = await readFile(filename);
    if (!Object.hasOwn(record.files, name) || digest(bytes) !== record.files[name]) {
      throw new Error("Build changed since compilation: " + name);
    }
    files.set(name, bytes);
  }
  return { files, assets };
}

async function collectAssets(root: string, documentMode: boolean, dir = "", assets = new Map<string, Buffer>()) {
  for (const entry of await readdir(join(root, dir), { withFileTypes: true })) {
    const relative = dir ? dir + "/" + entry.name : entry.name;
    if (entry.name.startsWith(".")) continue;
    if (entry.isSymbolicLink()) throw new Error("Asset directories cannot contain links: " + relative);
    if (entry.isDirectory()) await collectAssets(root, documentMode, relative, assets);
    else if (entry.isFile() && validAssetPath(relative) && (documentMode || !documentAsset(relative))) {
      assets.set(relative, await readFile(join(root, relative)));
    }
  }
  return assets;
}

async function materialAssets() {
  const [font, fontLicense, iconLicense] = await Promise.all([
    readFile(new URL(import.meta.resolve("@fontsource-variable/roboto/files/roboto-latin-wght-normal.woff2"))),
    readFile(new URL(import.meta.resolve("@fontsource-variable/roboto/LICENSE")), "utf8"),
    readFile(new URL(import.meta.resolve("@material-design-icons/svg/LICENSE")), "utf8"),
  ]);
  const licenses = "Roboto\n" + fontLicense + "\nMaterial Design Icons (Google), rendered with currentColor and accessibility attributes\n" + iconLicense;
  return { font, licenses };
}

export async function prepareBuild(source: string, options: BuildOptions, app = compile(source)) {
  const [customCss, host, media, material] = await Promise.all([
    options.css ? readFile(options.css, "utf8") : "",
    options.host ? readFile(options.host, "utf8") : "",
    options.assets ? collectAssets(options.assets, app.documentMode) : new Map<string, Buffer>(),
    materialAssets(),
  ]);
  for (const path of app.assets) {
    if (!media.has(path)) throw new Error("Missing media asset " + path + ". Supply its directory with --assets");
  }
  const files = new Map<string, Buffer>();
  for (const [path, bytes] of media) files.set("assets/" + path, bytes);
  files.set("roboto.woff2", material.font);
  files.set("third-party-licenses.txt", Buffer.from(material.licenses));
  files.set("host.js", Buffer.from(host));
  const css = app.documentMode ? customCss + "\n" + app.cssOverrides : theme + "\n" + app.cssOverrides + "\n" + customCss;
  files.set("app.css", Buffer.from(css));
  files.set("app.js", Buffer.from(app.js + (host ? 'await import("./host.js");\n' : "")));
  files.set("solui-map.json", Buffer.from(JSON.stringify(app.sourceMap, null, 2) + "\n"));
  files.set("index.html", Buffer.from(app.html));
  const manifest: Manifest = {
    version: 1,
    source: digest(source),
    assets: [...media.keys()].sort(),
    files: Object.fromEntries([...files].map(([name, bytes]) => [name, digest(bytes)])),
  };
  files.set("solui-build.json", Buffer.from(JSON.stringify(manifest, null, 2) + "\n"));
  return { app, files, manifest };
}

async function existing(path: string) {
  try {
    const stat = await lstat(path);
    if (!stat.isFile()) throw new Error("Output path must be a regular file: " + path);
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
}

async function ensureAssetDirectory(dir: string, relative: string) {
  let path = dir;
  for (const part of relative.split("/").slice(0, -1)) {
    path = join(path, part);
    await mkdir(path, { recursive: true });
    const stat = await lstat(path);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error("Unsafe build output directory");
  }
}

async function atomicWrite(path: string, bytes: Buffer) {
  const temporary = join(dirname(path), ".solui-" + randomUUID() + ".tmp");
  try {
    await writeFile(temporary, bytes, { flag: "wx" });
    await rename(temporary, path);
  } finally {
    await unlink(temporary).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

export async function publish(directory: string, build: Awaited<ReturnType<typeof prepareBuild>>) {
  const dir = resolve(directory);
  await mkdir(dir, { recursive: true });
  const lockPath = join(dir, ".solui-building");
  const lock = await open(lockPath, "wx").catch(error => {
    if (error.code === "EEXIST") throw new Error("Output directory is busy: " + dir);
    throw error;
  });
  const previous = new Map<string, Buffer | undefined>();
  try {
    for (const [name, content] of build.files) {
      await ensureAssetDirectory(dir, name);
      const path = join(dir, name);
      const bytes = await existing(path);
      if (bytes?.equals(content)) continue;
      previous.set(name, bytes);
      await atomicWrite(path, content);
    }
    return { status: "built", output: dir, elements: Object.keys(build.app.sourceMap).length, changed: [...previous.keys()] };
  } catch (error) {
    for (const [name, bytes] of [...previous].reverse()) {
      const path = join(dir, name);
      if (bytes) await atomicWrite(path, bytes);
      else await unlink(path).catch(failure => { if (failure.code !== "ENOENT") throw failure; });
    }
    throw error;
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

export async function buildFile(input: string, output: string, options: BuildOptions = {}) {
  const project = await loadProject(input);
  return publish(output, await prepareBuild(project.source, options, project.app));
}
