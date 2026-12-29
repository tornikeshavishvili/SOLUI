import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { join, relative, isAbsolute } from "node:path";
import { validAssetPath, mediaType } from "./assets.js";
import type { Manifest, readPublishedFiles } from "./build.js";

export type ApiHandler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>;
type Live = { script: string; get: () => object; html: () => string };

const assets = new Map<string, [string, string]>([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.css", ["app.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/host.js", ["host.js", "text/javascript; charset=utf-8"]],
  ["/roboto.woff2", ["roboto.woff2", "font/woff2"]],
  ["/third-party-licenses.txt", ["third-party-licenses.txt", "text/plain; charset=utf-8"]],
]);

export async function serve(dir: string, port = 0, api?: ApiHandler, live?: Live, snapshot?: Awaited<ReturnType<typeof readPublishedFiles>>) {
  dir = await realpath(dir);
  await readFile(join(dir, "index.html"));
  const server = createServer(async (request, response) => {
    const port = request.socket.localPort;
    const localNames = ["127.0.0.1", "localhost"];
    if (!localNames.some(name => request.headers.host === name + ":" + port || (port === 80 && request.headers.host === name))) {
      response.writeHead(421).end();
      return;
    }
    const path = request.url?.split("?")[0] ?? "";
    try {
      if (live && request.method === "GET" && ["/__solui/revision", "/__solui/live.js"].includes(path)) {
        response.writeHead(200, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
          "Content-Type": path.endsWith(".js") ? "text/javascript; charset=utf-8" : "application/json; charset=utf-8" })
          .end(path.endsWith(".js") ? live.script : JSON.stringify(live.get()));
        return;
      }
      if (path.startsWith("/api/") && api) {
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Cache-Control", "no-store");
        const origin = request.headers.origin;
        const site = request.headers["sec-fetch-site"];
        if ((origin !== undefined && origin !== new URL("http://" + request.headers.host).origin) ||
          (site !== undefined && site !== "same-origin" && site !== "none")) {
          response.writeHead(403).end();
          return;
        }
        await api(request, response);
        if (!response.writableEnded) response.writeHead(404).end();
        return;
      }
      let asset = assets.get(path);
      if (path.startsWith("/assets/")) {
        const file = path.slice(8);
        const allowed = snapshot?.assets ?? await readFile(join(dir, "solui-build.json"), "utf8").then(
          text => (JSON.parse(text) as Manifest).assets,
          async error => {
            if (error.code !== "ENOENT") throw error;
            return JSON.parse(await readFile(join(dir, "solui-assets.json"), "utf8")) as string[];
          },
        );
        if (validAssetPath(file) && allowed.includes(file)) asset = ["assets/" + file, mediaType(file)!];
      }
      if (!asset || request.method !== "GET") {
        response.writeHead(404).end();
        return;
      }
      const [name, type] = asset;
      let body: Buffer | string;
      if (snapshot) {
        const asset = snapshot.files.get(name);
        if (!asset) throw new Error("Asset is missing from the verified build");
        body = asset;
      } else {
        const resolved = await realpath(join(dir, name));
        const local = relative(dir, resolved);
        if (isAbsolute(local) || local.startsWith("..")) throw new Error("Unexpected output path");
        body = await readFile(resolved);
      }
      if (live && path === "/") {
        const revision = JSON.stringify(live.get()).replaceAll("&", "&amp;").replaceAll('"', "&quot;")
          .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
        body = live.html().replace("</body>", () =>
          '<script type="module" src="/__solui/live.js" data-solui-dev-revision="' + revision + '"></script></body>');
      }
      const documentStyles = name === "index.html" && /^<!doctype html>\s*<html[^>]* data-solui-document(?:\s|>)/i.test(body.toString());
      response.writeHead(200, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": type === "image/svg+xml"
          ? "default-src 'none'; style-src 'unsafe-inline'; sandbox"
          : "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" +
            (documentStyles ? "; style-src-attr 'unsafe-inline'" : ""),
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
