import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { join, relative, isAbsolute } from "node:path";
import { validAssetPath, mediaType } from "./assets.js";
import type { Manifest } from "./build.js";

export type ApiHandler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>;

const assets = new Map<string, [string, string]>([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.css", ["app.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/host.js", ["host.js", "text/javascript; charset=utf-8"]],
  ["/roboto.woff2", ["roboto.woff2", "font/woff2"]],
  ["/third-party-licenses.txt", ["third-party-licenses.txt", "text/plain; charset=utf-8"]],
]);

export async function serve(dir: string, port = 0, api?: ApiHandler) {
  dir = await realpath(dir);
  await readFile(join(dir, "index.html"));
  const server = createServer(async (request, response) => {
    const path = request.url?.split("?")[0] ?? "";
    try {
      if (path.startsWith("/api/") && api) {
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Cache-Control", "no-store");
        await api(request, response);
        if (!response.writableEnded) response.writeHead(404).end();
        return;
      }
      let asset = assets.get(path);
      if (path.startsWith("/assets/")) {
        const file = path.slice(8);
        const manifest: Manifest = JSON.parse(await readFile(join(dir, "solui-build.json"), "utf8"));
        if (validAssetPath(file) && manifest.assets.includes(file)) asset = ["assets/" + file, mediaType(file)!];
      }
      if (!asset || request.method !== "GET") {
        response.writeHead(404).end();
        return;
      }
      const [name, type] = asset;
      const resolved = await realpath(join(dir, name));
      const local = relative(dir, resolved);
      if (isAbsolute(local) || local.startsWith("..")) throw new Error("Unexpected output path");
      const body = await readFile(resolved);
      response.writeHead(200, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": type === "image/svg+xml"
          ? "default-src 'none'; style-src 'unsafe-inline'; sandbox"
          : "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      }).end(body);
    } catch {
      if (!response.headersSent) response.writeHead(path.startsWith("/api/") ? 500 : 404).end();
      else response.end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Preview address unavailable");
  return { server, url: "http://127.0.0.1:" + address.port + "/" };
}
