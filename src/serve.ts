import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.css", ["app.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/host.js", ["host.js", "text/javascript; charset=utf-8"]],
]);

export async function serve(dir: string, port = 0) {
  await readFile(join(dir, "index.html"));
  const server = createServer(async (request, response) => {
    const path = request.url?.split("?")[0] ?? "";
    const asset = assets.get(path);
    if (!asset || request.method !== "GET") {
      response.writeHead(404).end();
      return;
    }
    try {
      const [name, type] = asset as [string, string];
      const body = await readFile(join(dir, name));
      response.writeHead(200, {
        "Content-Type": type,
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'",
      }).end(body);
    } catch {
      response.writeHead(404).end();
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
