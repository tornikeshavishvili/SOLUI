import { mkdir, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { buildFile, serve } from "../dist/index.js";
import availability from "../examples/availability.api.mjs";
import { openDirectory } from "../examples/directory-store.mjs";

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--check")) {
  throw new Error("Usage: node benchmark/review-local.mjs [--check]");
}
await mkdir(".solui", { recursive: true });
const workspace = await mkdtemp(join(".solui", "owner-live-review-"));
const directory = openDirectory(join(workspace, "contacts.sqlite"));
const apps = [
  { name: "appointment" },
  { name: "workboard", css: "examples/workboard.brand.css" },
  { name: "availability", host: "examples/availability.host.js", api: availability },
  { name: "directory", host: "examples/directory.host.js", api: directory.handler },
];
const previews = new Map();
try {
  for (const { name, host, css, api } of apps) {
    const output = join(workspace, name);
    await buildFile("examples/" + name + ".solui", output, { host, css });
    previews.set(name, await serve(output, 0, api));
  }
  const urls = Object.fromEntries([...previews].map(([name, { url }]) => [name, url]));
  if (args[0] === "--check") {
    for (const [name, url] of Object.entries(urls)) {
      const response = await fetch(url);
      if (!response.ok || !(await response.text()).includes("data-solui=")) throw new Error("Could not load " + name);
    }
    const calendar = await fetch(new URL("/api/availability?day=2030-01-15", urls.availability));
    if (!calendar.ok || (await calendar.json()).slots?.length !== 1) throw new Error("Availability fixture lookup failed");
    const search = await fetch(new URL("/api/directory?q=design", urls.directory));
    if (!search.ok || !(await search.json()).some(row => row.fields.name === "Mia Chen")) {
      throw new Error("Directory fixture search failed");
    }
  }
  console.log(JSON.stringify(urls, null, 2));
  if (!args.length) {
    console.log("Open the local addresses for the screen-reader review. Press Ctrl+C when done.");
    await new Promise(resolve => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
  }
} finally {
  await Promise.all([...previews.values()].map(({ server }) => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
  })));
  directory.close();
}
