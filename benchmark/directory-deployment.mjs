import { execFileSync, fork, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { Agent, request as httpsRequest } from "node:https";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const example = name => fileURLToPath(new URL("../examples/" + name, import.meta.url));

async function availablePort() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((complete, reject) => listener.close(error => error ? reject(error) : complete()));
  return port;
}

async function message(child, type, initiate = () => {}) {
  const controller = new AbortController();
  const deadline = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
  const reply = new Promise((complete, reject) => {
    const onMessage = value => { if (value?.type === type) complete(value); };
    child.on("message", onMessage);
    controller.signal.addEventListener("abort", () => child.off("message", onMessage), { once: true });
    const ended = () => reject(new Error("Directory service stopped before " + type));
    child.once("exit", ended);
    controller.signal.addEventListener("abort", () => child.off("exit", ended), { once: true });
    child.once("error", reject);
    controller.signal.addEventListener("abort", () => child.off("error", reject), { once: true });
    deadline.addEventListener("abort", () => reject(deadline.reason), { once: true });
  });
  try {
    initiate();
    return await reply;
  } finally {
    controller.abort();
  }
}

function request(agent, url, options) {
  return new Promise((complete, reject) => {
    const req = httpsRequest(url, { ...options, agent, signal: AbortSignal.timeout(12000) }, response => {
      const data = [];
      response.on("data", chunk => data.push(chunk));
      response.once("error", reject);
      response.on("end", () => complete({
        status: response.statusCode,
        headers: response.headers,
        text: () => Buffer.concat(data).toString("utf8"),
        json: () => JSON.parse(Buffer.concat(data).toString("utf8")),
      }));
    });
    req.once("error", reject);
    req.end(options.body);
  });
}

export async function launchDirectoryDeployment({ caddy, site, database, workspace, config = example("directory.Caddyfile") }) {
  if (caddy.includes("/") || caddy.includes("\\")) caddy = resolve(caddy);
  const origin = "https://127.0.0.1:" + await availablePort();
  const token = randomBytes(36).toString("base64url");
  const username = "directory-review";
  const password = randomBytes(24).toString("base64url");
  const hash = execFileSync(caddy, ["hash-password", "--plaintext", password], { windowsHide: true, encoding: "utf8" }).trim();
  const version = execFileSync(caddy, ["version"], { windowsHide: true, encoding: "utf8" }).trim();
  const dataHome = resolve(workspace, "gateway-data");
  const caPath = join(dataHome, "caddy", "pki", "authorities", "local", "root.crt");
  const authorization = "Basic " + Buffer.from(username + ":" + password).toString("base64");
  let backend;
  let gateway;
  let agent;
  let backendPort = 0;
  let gatewayLog = "";
  let measurement;

  const requestSite = (path, { headers = {}, anonymous = false, ...options } = {}) => {
    const url = new URL(path, origin);
    if (url.origin !== origin) throw new Error("Expected a URL on the directory deployment.");
    return request(agent, url, {
      ...options, headers: { ...(anonymous ? {} : { authorization }), ...headers },
    });
  };
  async function startService(databaseFile = database) {
    if (backend) throw new Error("Directory service is already running.");
    backend = fork(example("directory-service.mjs"), [], {
      execArgv: [],
      windowsHide: true,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
      env: { ...process.env, SOLUI_DIRECTORY_DATABASE: resolve(databaseFile), SOLUI_DIRECTORY_ORIGIN: origin,
        SOLUI_DIRECTORY_PORT: String(backendPort), SOLUI_DIRECTORY_SERVICE_TOKEN: token },
    });
    backendPort = (await message(backend, "ready")).port;
  }
  async function stopService() {
    if (!backend) return;
    const child = backend;
    backend = undefined;
    if (child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, "exit");
    const timer = setTimeout(() => child.kill(), 5000);
    try {
      if (child.connected) child.send("shutdown");
      else child.kill();
      await closed;
    } finally { clearTimeout(timer); }
  }
  async function close() {
    agent?.destroy();
    if (gateway && gateway.exitCode === null && gateway.signalCode === null) {
      const exited = once(gateway, "exit");
      gateway.kill();
      await exited;
    }
    await stopService();
  }

  try {
    await startService();
    gateway = spawn(caddy, ["run", "--config", config, "--adapter", "caddyfile"], {
      windowsHide: true, stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, XDG_DATA_HOME: dataHome, XDG_CONFIG_HOME: resolve(workspace, "gateway-config"),
        SOLUI_SITE_ADDRESS: origin, SOLUI_SITE_BIND: "127.0.0.1", SOLUI_SITE_ROOT: resolve(site).replaceAll("\\", "/"),
        SOLUI_SITE_USER: username, SOLUI_SITE_PASSWORD_HASH: hash, SOLUI_DIRECTORY_SERVICE_TOKEN: token,
        SOLUI_DIRECTORY_UPSTREAM: "127.0.0.1:" + backendPort },
    });
    let startupError;
    gateway.on("error", error => { startupError = error; });
    gateway.stderr.on("data", bytes => { gatewayLog = (gatewayLog + bytes).slice(-1600); });
    for (let attempts = 0; attempts < 60; attempts++) {
      if (startupError) throw startupError;
      if (gateway.exitCode !== null || gateway.signalCode !== null) break;
      if (!agent) {
        const ca = await readFile(caPath).catch(error => { if (error.code !== "ENOENT") throw error; });
        if (ca) agent = new Agent({ ca, keepAlive: true });
      }
      const ready = agent && await requestSite("/").catch(() => undefined);
      if (ready?.status === 200) {
        return {
          url: origin, version, request: requestSite, stopService, startService, close,
          measureService: () => measurement ??= message(backend, "measurement", () => backend.send("measure"))
            .finally(() => { measurement = undefined; }),
          httpsOptions: { ignoreHTTPSErrors: true, httpCredentials: { username, password, origin } },
          certificateAuthorityPath: caPath,
          servicePort: backendPort,
        };
      }
      await delay(100);
    }
    throw new Error("HTTPS directory gateway did not start: " + gatewayLog.replaceAll(token, "[redacted]").replaceAll(hash, "[redacted]"));
  } catch (error) {
    await close();
    throw error;
  }
}
