import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { openDirectory } from "./directory-store.mjs";

const {
  SOLUI_DIRECTORY_DATABASE: filename,
  SOLUI_DIRECTORY_ORIGIN: publicOrigin,
  SOLUI_DIRECTORY_SERVICE_TOKEN: serviceToken,
  SOLUI_DIRECTORY_PORT: portSetting,
} = process.env;

if (!filename || !serviceToken || !/^[A-Za-z0-9_-]{32,128}$/.test(serviceToken)) {
  throw new Error("Configure the directory database path and a private service token.");
}
const origin = new URL(publicOrigin);
if (origin.protocol !== "https:" || origin.origin !== publicOrigin) {
  throw new Error("Configure an HTTPS origin with no trailing slash.");
}
const port = Number(portSetting ?? 4100);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid directory port.");

const expected = Buffer.from(serviceToken);
const directory = openDirectory(filename, { sampleContacts: false });
const server = createServer({ headersTimeout: 5000, requestTimeout: 10000, connectionsCheckingInterval: 1000, maxHeaderSize: 8192 },
  async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    const provided = request.headers["x-solui-directory-token"];
    if (typeof provided !== "string" || Buffer.byteLength(provided) !== expected.length ||
      !timingSafeEqual(Buffer.from(provided), expected)) {
      response.writeHead(403).end();
      return;
    }

    const suppliedOrigin = request.headers.origin;
    const site = request.headers["sec-fetch-site"];
    if ((suppliedOrigin !== undefined && suppliedOrigin !== publicOrigin) ||
      (request.method === "POST" && suppliedOrigin !== publicOrigin) ||
      (site !== undefined && site !== "same-origin" && site !== "none")) {
      response.writeHead(403).end();
      return;
    }
    try {
      if (new URL(request.url, publicOrigin).pathname !== "/api/directory") {
        response.writeHead(404).end();
        return;
      }
      if (request.method !== "GET" && request.method !== "POST") {
        response.writeHead(405, { Allow: "GET, POST" }).end();
        return;
      }
      await directory.handler(request, response);
    } catch {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  });
server.setTimeout(12000);
server.once("error", error => {
  directory.close();
  console.error(error.message);
  process.exitCode = 1;
  if (process.connected) process.disconnect();
});
server.listen(port, "127.0.0.1", () => {
  const address = server.address();
  console.log("Directory service listening at http://127.0.0.1:" + address.port);
  process.send?.({ type: "ready", port: address.port });
});

let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close(error => {
    directory.close();
    if (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
    if (process.connected) process.disconnect();
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
process.on("message", message => {
  if (message === "measure") process.send?.({ type: "measurement", rssBytes: process.memoryUsage.rss() });
  if (message === "shutdown") shutdown();
});
