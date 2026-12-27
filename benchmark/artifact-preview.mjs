import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { openDirectoryFixture } from "./directory-case.mjs";

export async function previewArtifact(dir, withDirectory = false) {
  const directory = withDirectory ? await openDirectoryFixture() : undefined;
  const routes = new Map([
    ["/", ["index.html", "text/html"]],
    ["/app.css", ["app.css", "text/css"]],
    ["/app.js", ["app.js", "text/javascript"]],
    ["/roboto.woff2", ["roboto.woff2", "font/woff2"]],
  ]);
  if (directory) routes.set("/host.js", ["host.js", "text/javascript"]);
  const server = createServer(async (request, response) => {
    try {
      if (directory && await directory.search(request, response)) return;
      const asset = routes.get(request.url);
      if (!asset || request.method !== "GET") {
        response.writeHead(404).end();
        return;
      }
      const [name, type] = asset;
      const bytes = await readFile(join(dir, name));
      response.writeHead(200, {
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff",
        // Emotion and authored inline styles are part of the browser baselines.
        "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src " +
          (directory ? "'self'" : "'none'") + "; object-src 'none'; form-action 'none'; base-uri 'none'",
      }).end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  } catch (error) {
    directory?.close();
    throw error;
  }
  return { server, directory, url: "http://127.0.0.1:" + server.address().port + "/" };
}
