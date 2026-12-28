import { isIP } from "node:net";

export type Scalar = string | number | boolean | null;
export type Upstream = {
  origin: string;
  loopback?: boolean;
  credential?: { header: string; env: string; prefix: string };
};
export type Projection = { path: string; fields: Record<string, string> };
export type Operation = {
  upstream: string;
  method: string;
  path: string;
  query: Record<string, string>;
  body: Record<string, string>;
  response?: Projection;
};
export type ProxyConfig = { upstreams: Record<string, Upstream>; operations: Record<string, Operation> };

const name = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const fieldPath = /^(?:[A-Za-z0-9_-]+\.)*[A-Za-z0-9_-]+$/;
const envName = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const pathSegment = /^[A-Za-z0-9_.~-]+$/;
const pathParameter = /^\{([A-Za-z][A-Za-z0-9_-]{0,63})\}$/;
const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const forbiddenHeaders = new Set([
  "authorization", "cookie", "set-cookie", "host", "connection", "content-type", "content-length", "transfer-encoding",
  "accept", "accept-encoding", "expect", "origin", "referer", "upgrade", "trailer", "te", "keep-alive", "forwarded",
]);

export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function scalar(value: unknown): value is Scalar {
  return value === null || typeof value === "string" && value.length <= 16_384 ||
    typeof value === "number" && Number.isFinite(value) || typeof value === "boolean";
}

function invalid(path: string, expected: string): never {
  throw new Error("Invalid proxy configuration at " + path + ". " + expected);
}

function record(value: unknown, path: string, keys?: string[]): Record<string, unknown> {
  if (!object(value)) invalid(path, "Expected an object.");
  if (keys && Object.keys(value).some(key => !keys.includes(key))) invalid(path, "Allowed keys are " + keys.join(", ") + ".");
  return value;
}

function named<T>(value: unknown, path: string, parse: (item: unknown, location: string) => T) {
  const entries = Object.entries(record(value, path));
  if (entries.length < 1 || entries.length > 100) invalid(path, "Expected 1 to 100 definitions.");
  return Object.fromEntries(entries.map(([key, item]) => {
    if (!name.test(key)) invalid(path, "Expected identifiers starting with a letter.");
    return [key, parse(item, path + "." + key)];
  }));
}

function mapFields(value: unknown, path: string, direction: "request" | "response") {
  const entries = Object.entries(record(value, path));
  if (entries.length > 64 || (direction === "response" && !entries.length)) invalid(path, "Expected up to 64 field mappings.");
  return Object.fromEntries(entries.map(([key, field]) => {
    const pattern = direction === "request" ? name : fieldPath;
    if (!name.test(key) || typeof field !== "string" || field.length > 160 || !pattern.test(field)) {
      invalid(path, "Expected a map of output names to input field names" + (direction === "response" ? " or dotted paths." : "."));
    }
    return [key, field];
  }));
}

function upstream(value: unknown, path: string): Upstream {
  const options = record(value, path, ["origin", "loopback", "bearerEnv", "apiKey"]);
  if (typeof options.origin !== "string" || options.origin.length > 300) invalid(path + ".origin", "Expected an HTTP origin.");
  let url: URL;
  try { url = new URL(options.origin); } catch { return invalid(path + ".origin", "Expected an HTTP origin."); }
  if (options.origin !== url.origin && options.origin !== url.origin + "/") {
    invalid(path + ".origin", "Use a normalized origin without credentials, an endpoint path, a query or a fragment.");
  }
  if (options.loopback !== undefined && typeof options.loopback !== "boolean") invalid(path + ".loopback", "Expected a boolean.");
  const loopback = options.loopback === true;
  if (loopback ? !["127.0.0.1", "[::1]"].includes(url.hostname) || !["http:", "https:"].includes(url.protocol) :
    url.protocol !== "https:" || url.hostname === "localhost" || isIP(url.hostname.replace(/^\[|\]$/g, "")) !== 0 || !url.hostname.includes(".")) {
    invalid(path + ".origin", "Use a public HTTPS hostname, or an explicit loopback address with loopback enabled.");
  }
  const result: Upstream = { origin: url.origin, ...(loopback && { loopback }) };
  if (options.bearerEnv !== undefined) {
    if (typeof options.bearerEnv !== "string" || !envName.test(options.bearerEnv) || options.apiKey !== undefined) {
      invalid(path + ".bearerEnv", "Use one credential source and provide an environment variable name.");
    }
    result.credential = { header: "authorization", env: options.bearerEnv, prefix: "Bearer " };
  }
  if (options.apiKey !== undefined) {
    const key = record(options.apiKey, path + ".apiKey", ["header", "env"]);
    const header = typeof key.header === "string" ? key.header.toLowerCase() : "";
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(header) || forbiddenHeaders.has(header) ||
      /^(?:proxy-|sec-|x-forwarded-)/.test(header) || typeof key.env !== "string" || !envName.test(key.env)) {
      invalid(path + ".apiKey", "Provide an API key header and an environment variable name.");
    }
    result.credential = { header, env: key.env, prefix: "" };
  }
  return result;
}

function operation(value: unknown, path: string, upstreams: Record<string, Upstream>): Operation {
  const options = record(value, path, ["upstream", "method", "path", "query", "body", "response"]);
  if (typeof options.upstream !== "string" || !Object.hasOwn(upstreams, options.upstream)) invalid(path + ".upstream", "Expected a declared upstream name.");
  if (typeof options.method !== "string" || !methods.has(options.method)) invalid(path + ".method", "Expected GET, POST, PUT, PATCH or DELETE.");
  const route = options.path;
  if (typeof route !== "string" || route.length > 1000 || !route.startsWith("/") ||
    (route !== "/" && route.slice(1).split("/").some(segment => !pathParameter.test(segment) &&
      (!pathSegment.test(segment) || segment === "." || segment === "..")))) {
    invalid(path + ".path", "Expected an absolute path with literal segments or {parameter} segments.");
  }
  const query = mapFields(options.query ?? {}, path + ".query", "request");
  const body = mapFields(options.body ?? {}, path + ".body", "request");
  if (options.method === "GET" && Object.keys(body).length) invalid(path + ".body", "GET does not send a body.");
  const result: Operation = { upstream: options.upstream, method: options.method, path: route, query, body };
  if (options.response !== undefined) {
    const response = record(options.response, path + ".response", ["path", "fields"]);
    const responsePath = response.path ?? "";
    if (typeof responsePath !== "string" || responsePath.length > 160 || (responsePath !== "" && !fieldPath.test(responsePath))) {
      invalid(path + ".response.path", "Expected a dotted path or an empty string for the root.");
    }
    result.response = { path: responsePath, fields: mapFields(response.fields, path + ".response.fields", "response") };
  }
  return result;
}

export function parseProxyConfig(value: unknown): ProxyConfig {
  const profile = record(value, "proxy", ["version", "upstreams", "operations"]);
  if (profile.version !== 1) invalid("proxy.version", "Expected version 1.");
  const upstreams = named(profile.upstreams, "upstreams", upstream);
  return { upstreams, operations: named(profile.operations, "operations", (item, path) => operation(item, path, upstreams)) };
}

export function routeParameter(segment: string) {
  return pathParameter.exec(segment)?.[1];
}
