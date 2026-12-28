import { readFile } from "node:fs/promises";
import { join } from "node:path";

const [address, exportDirectory, ...extra] = process.argv.slice(2);
const origin = URL.parse(address ?? "");
if (!origin || origin.protocol !== "https:" || origin.username || origin.password ||
    origin.href !== origin.origin + "/" || !exportDirectory || extra.length) {
  console.error("Usage: node examples/directory-check.mjs <https-origin> <export-directory>");
  process.exit(1);
}

const { SOLUI_CHECK_USER: username, SOLUI_CHECK_PASSWORD: password } = process.env;
if (!username || username.includes(":") || !password) {
  console.error("Set SOLUI_CHECK_USER and SOLUI_CHECK_PASSWORD in the environment.");
  process.exit(1);
}
if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
  console.error("Enable certificate validation before checking the deployment.");
  process.exit(1);
}

const headers = { Authorization: "Basic " + Buffer.from(username + ":" + password).toString("base64") };
const files = ["index.html", "app.css", "app.js", "host.js", "roboto.woff2", "third-party-licenses.txt"];
const exportPath = file => file === "index.html" ? "/" : "/" + file;
const validationPath = "/api/directory?q=";
const protectedPaths = [...files.map(exportPath), "/index.html", validationPath];

async function get(path, status, requestHeaders) {
  const response = await fetch(new URL(path, origin), {
    headers: requestHeaders,
    redirect: "manual",
    signal: AbortSignal.timeout(10000)
  }).catch(error => {
    throw new Error(path + " request failed (" + (error.cause?.code ?? error.name) + ").");
  });
  if (response.status !== status) {
    await response.body?.cancel();
    throw new Error(path + " returned " + response.status + ", expected " + status + ".");
  }
  return response;
}

try {
  for (const path of protectedPaths) {
    const anonymous = await get(path, 401);
    await anonymous.body?.cancel();
  }

  for (const file of files) {
    const expected = await readFile(join(exportDirectory, file));
    const response = await get(exportPath(file), 200, headers);
    let offset = 0;
    for await (const chunk of response.body) {
      if (!expected.subarray(offset, offset + chunk.byteLength).equals(chunk)) {
        throw new Error(file + " differs from the reviewed export.");
      }
      offset += chunk.byteLength;
    }
    if (offset !== expected.byteLength) throw new Error(file + " differs from the reviewed export.");
  }

  const validation = await get(validationPath, 422, headers);
  const contentType = validation.headers.get("content-type");
  await validation.body?.cancel();
  if (contentType?.split(";")[0] !== "application/json") {
    throw new Error("The directory API validation response must be JSON.");
  }

  console.log(JSON.stringify({ origin: origin.origin, verifiedFiles: files, protectedPaths, anonymousAccess: 401, apiValidation: 422 }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
