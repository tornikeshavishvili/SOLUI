import { lookup } from "node:dns";
import { addAbortListener } from "node:events";
import { request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { BlockList } from "node:net";
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { object, parseProxyConfig, routeParameter, scalar, type Operation, type ProxyConfig, type Scalar, type Upstream } from "./proxy-config.js";
import type { ApiHandler } from "./serve.js";

export const proxyRoute = "/api/solui/";
const requestLimit = 32 * 1024;
const responseLimit = 1024 * 1024;
const timeoutMs = 10_000;
const privateNetworks = new BlockList();
for (const [network, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
] as const) privateNetworks.addSubnet(network, bits);
for (const [network, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  privateNetworks.addSubnet(network, bits, "ipv6");
}
const globalIPv6 = new BlockList();
globalIPv6.addSubnet("2000::", 3, "ipv6");

class ProxyError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message); }
}

type Fixture = { when?: Record<string, Scalar>; status: number; value?: unknown };
type ProxyOptions = { env?: Record<string, string | undefined>; fixtures?: unknown };

function parseFixtures(value: unknown, config: ProxyConfig) {
  if (!object(value)) throw new Error("Proxy fixtures must be an object keyed by operation.");
  return new Map(Object.entries(value).map(([id, cases]) => {
    if (!Object.hasOwn(config.operations, id) || !Array.isArray(cases) || !cases.length || cases.length > 100) {
      throw new Error("Each proxy fixture needs a declared operation and 1 to 100 responses.");
    }
    return [id, cases.map((entry: unknown): Fixture => {
      if (!object(entry) || Object.keys(entry).some(key => !["when", "status", "value"].includes(key)) ||
        (Object.hasOwn(entry, "when") && (!object(entry.when) || Object.values(entry.when).some(input => !scalar(input)))) ||
        (entry.status !== undefined && (!Number.isInteger(entry.status) || Number(entry.status) < 200 || Number(entry.status) > 599))) {
        throw new Error("A proxy fixture response uses optional when, status and value.");
      }
      return { when: entry.when as Record<string, Scalar> | undefined, status: Number(entry.status ?? 200), value: entry.value };
    })] as const;
  }));
}

async function readJson(stream: IncomingMessage, limit: number, status: number, signal?: AbortSignal): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of stream.iterator({ destroyOnReturn: false })) {
    signal?.throwIfAborted();
    bytes += chunk.length;
    if (bytes > limit) {
      if (status === 413) stream.resume();
      else stream.destroy();
      throw new ProxyError(status, "body_limit", "The JSON body exceeds the proxy size limit.");
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new ProxyError(status === 413 ? 400 : status, "invalid_json", "Expected a valid JSON body."); }
}

function field(value: unknown, path: string): unknown {
  let current = value;
  for (const part of path.split(".")) {
    if (current === null || typeof current !== "object" || !Object.hasOwn(current, part)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function project(value: unknown, operation: Operation, credentials: string[]) {
  if (!operation.response) return null;
  const selected = operation.response.path ? field(value, operation.response.path) : value;
  const fields = Object.entries(operation.response.fields);
  let bytes = Array.isArray(selected) ? 2 : 0;
  const row = (item: unknown) => {
    const result = Object.fromEntries(fields.map(([key, path]) => {
      const output = field(item, path);
      if (!scalar(output)) throw new ProxyError(502, "response_shape", "An upstream field is missing or is not a JSON scalar. Check the response mapping.");
      if (output !== null && credentials.some(secret => String(output).includes(secret))) {
        throw new ProxyError(502, "response_private", "The proxy blocked a response field containing a credential.");
      }
      return [key, output];
    }));
    bytes += Buffer.byteLength(JSON.stringify(result)) + 1;
    if (bytes > responseLimit) throw new ProxyError(502, "body_limit", "The projected response exceeds the proxy size limit.");
    return result;
  };
  return Array.isArray(selected) ? selected.map(row) : row(selected);
}

function targetOf(upstream: Upstream, operation: Operation, input: Record<string, Scalar>) {
  const path = operation.path.split("/").map(segment => {
    const key = routeParameter(segment);
    if (!key) return segment;
    const value = Object.hasOwn(input, key) ? input[key] : undefined;
    if (typeof value !== "string" && typeof value !== "number" ||
      !/^[A-Za-z0-9_.~-]{1,200}$/.test(String(value)) || value === "." || value === "..") {
      throw new ProxyError(400, "invalid_path_input", "Invalid route parameter " + key + ".");
    }
    return String(value);
  }).join("/");
  const url = new URL(path, upstream.origin);
  for (const [key, field] of Object.entries(operation.query)) {
    if (Object.hasOwn(input, field) && input[field] !== null) url.searchParams.set(key, String(input[field]));
  }
  const entries = Object.entries(operation.body).filter(([, field]) => Object.hasOwn(input, field));
  return { url, payload: entries.length ? JSON.stringify(Object.fromEntries(entries.map(([key, field]) => [key, input[field]]))) : undefined };
}

function outbound(upstream: Upstream, operation: Operation, url: URL, headers: Record<string, string>,
  payload: string | undefined, disconnected: AbortSignal) {
  return new Promise<unknown>((resolve, reject) => {
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([deadline, disconnected]);
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const requestOptions: RequestOptions & { autoSelectFamily: boolean } = {
      method: operation.method, headers, signal, agent: false, autoSelectFamily: false, rejectUnauthorized: true,
      ...(upstream.loopback ? {} : { lookup(host, _options, done) {
        lookup(host, { all: true }, (error, peers) => {
          if (error) return done(error, "", 4);
          const peer = peers.find(({ address, family }) =>
            family === 4 ? !privateNetworks.check(address) :
              globalIPv6.check(address, "ipv6") && !privateNetworks.check(address, "ipv6"));
          if (!peer) return done(new Error("Upstream has no public address"), "", 4);
          // Pin the socket to the validated address. Node retains the URL host for Host and TLS verification.
          done(null, peer.address, peer.family);
        });
      } }),
    };
    const outgoing = send(url, requestOptions, async incoming => {
      try {
        const status = incoming.statusCode ?? 502;
        if (status < 200 || status >= 300) {
          incoming.destroy();
          throw new ProxyError(502, "upstream_status", "The upstream returned HTTP " + status + ". Check the operation and credentials.");
        }
        if (!operation.response || status === 204) {
          incoming.destroy();
          resolve(null);
          return;
        }
        resolve(await readJson(incoming, responseLimit, 502, signal));
      } catch (error) { reject(error); }
    });
    outgoing.on("error", () => reject(new ProxyError(deadline.aborted ? 504 : 502,
      deadline.aborted ? "upstream_timeout" : "upstream_unavailable",
      deadline.aborted ? "The upstream request timed out." : "The upstream could not be reached securely.")));
    outgoing.end(payload);
  });
}

function reply(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  response.end(JSON.stringify(body));
}

export function createRestProxy(input: unknown, options: ProxyOptions = {}): ApiHandler {
  const config = parseProxyConfig(input);
  const fixtures = options.fixtures === undefined ? undefined : parseFixtures(options.fixtures, config);
  const env = options.env ?? process.env;
  let active = 0;
  return async (request, response) => {
    const path = request.url ?? "";
    if (!path.startsWith(proxyRoute)) return;
    const id = path.slice(proxyRoute.length);
    if (!Object.hasOwn(config.operations, id)) return reply(response, 404, { code: "unknown_operation", error: "Unknown proxy operation." });
    if (request.method !== "POST") {
      response.setHeader("allow", "POST");
      return reply(response, 405, { code: "method", error: "Invoke this operation with POST and a JSON object." });
    }
    if (!request.headers["content-type"]?.split(";", 1)[0]?.trim().match(/^application\/json$/i)) {
      return reply(response, 415, { code: "content_type", error: "Expected application/json." });
    }
    if (Number(request.headers["content-length"]) > requestLimit) {
      return reply(response, 413, { code: "body_limit", error: "The JSON body exceeds the proxy size limit." });
    }
    if (active >= 24) return reply(response, 503, { code: "busy", error: "The proxy is busy. Try again." });
    active++;
    const disconnect = new AbortController();
    const closed = () => disconnect.abort();
    response.once("close", closed);
    try {
      const operation = config.operations[id]!;
      const allowed = new Set([...Object.values(operation.query), ...Object.values(operation.body),
        ...operation.path.split("/").flatMap(segment => routeParameter(segment) ?? [])]);
      const receiveDeadline = AbortSignal.timeout(timeoutMs);
      const cancel = addAbortListener(receiveDeadline, () => request.destroy());
      let input: unknown;
      try { input = await readJson(request, requestLimit, 413, receiveDeadline); }
      finally { cancel[Symbol.dispose](); }
      if (!object(input) || Object.entries(input).some(([key, value]) => !allowed.has(key) || !scalar(value))) {
        throw new ProxyError(400, "invalid_arguments", "Send only the declared argument names and scalar values.");
      }
      const upstream = config.upstreams[operation.upstream]!;
      const { url, payload } = targetOf(upstream, operation, input as Record<string, Scalar>);
      const credentials = Object.values(config.upstreams).flatMap(item => {
        const secret = item.credential && env[item.credential.env];
        return secret ? [secret] : [];
      });
      let result: unknown;
      if (fixtures) {
        const match = fixtures.get(id)?.find(item => !item.when || Object.entries(item.when).every(([key, value]) => input[key] === value));
        if (!match) throw new ProxyError(502, "fixture_missing", "No local fixture matches this operation and arguments.");
        if (match.status >= 300) throw new ProxyError(502, "upstream_status", "The local fixture returned HTTP " + match.status + ".");
        result = match.value;
      } else {
        const headers: Record<string, string> = { accept: "application/json" };
        if (upstream.credential) {
          const secret = env[upstream.credential.env];
          if (!secret || !/^[\x21-\x7e]+$/.test(secret)) {
            throw new ProxyError(503, "credential_missing", "Set the server credential " + upstream.credential.env + ".");
          }
          headers[upstream.credential.header] = upstream.credential.prefix + secret;
        }
        if (payload) {
          headers["content-type"] = "application/json";
          headers["content-length"] = String(Buffer.byteLength(payload));
        }
        result = await outbound(upstream, operation, url, headers, payload, disconnect.signal);
      }
      reply(response, 200, project(result, operation, credentials));
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof ProxyError) reply(response, error.status, { code: error.code, error: error.message });
      else reply(response, 502, { code: "proxy_error", error: "The proxy could not complete the request." });
    } finally {
      response.off("close", closed);
      active--;
    }
  };
}

export async function loadRestProxy(path: string, options: { envFile?: string; fixturesFile?: string } = {}): Promise<ApiHandler> {
  const loadJson = async (file: string, description: string): Promise<unknown> => {
    const source = await readFile(file, "utf8");
    try { return JSON.parse(source); } catch { throw new Error(description + " contains invalid JSON."); }
  };
  const config = await loadJson(path, "Proxy configuration");
  const fixtures = options.fixturesFile === undefined ? undefined : await loadJson(options.fixturesFile, "Proxy fixtures");
  const env = options.envFile ? { ...parseEnv(await readFile(options.envFile, "utf8")), ...process.env } : process.env;
  return createRestProxy(config, { env, fixtures });
}
