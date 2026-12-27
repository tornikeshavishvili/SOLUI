import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const writeKey = /^"([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})"$/i;

function textField(value, maximum) {
  if (typeof value !== "string") return;
  const text = value.normalize("NFKC").trim();
  if (text.length >= 2 && text.length <= maximum && !/[\u0000-\u001f\u007f]/.test(text)) return text;
}

export function openDirectory(filename, { sampleContacts = true } = {}) {
  const database = new DatabaseSync(filename);
  database.function("directory_fold", { deterministic: true }, text => String(text).toLocaleLowerCase("und"));
  database.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  database.exec("CREATE TABLE IF NOT EXISTS contacts (id TEXT PRIMARY KEY, name TEXT NOT NULL, team TEXT NOT NULL, UNIQUE(name, team)) STRICT;");
  database.exec("CREATE TABLE IF NOT EXISTS contact_creations (request_key TEXT PRIMARY KEY, " +
    "contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE) STRICT;");
  if (sampleContacts) {
    const contacts = JSON.parse(readFileSync(new URL("./directory.data.json", import.meta.url), "utf8"));
    const addSeed = database.prepare("INSERT OR IGNORE INTO contacts (id, name, team) VALUES (?, ?, ?)");
    for (const { key, fields } of contacts) addSeed.run(key, fields.name, fields.team);
  }
  const contacts = database.prepare("SELECT id AS key, name, team FROM contacts WHERE instr(directory_fold(name), directory_fold(?)) > 0 OR instr(directory_fold(team), directory_fold(?)) > 0 ORDER BY name, id LIMIT 1000");
  const insert = database.prepare("INSERT OR IGNORE INTO contacts (id, name, team) VALUES (?, ?, ?)");
  const previous = database.prepare("SELECT name, team FROM contact_creations JOIN contacts ON id = contact_id WHERE request_key = ?");
  const remember = database.prepare("INSERT INTO contact_creations (request_key, contact_id) VALUES (?, ?)");
  const json = (response, code, data) => response.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(data));

  function createContact(name, team, key) {
    const id = randomUUID();
    const duplicate = [409, { error: "This contact already exists." }];
    if (!key) return insert.run(id, name, team).changes ? [201, name] : duplicate;

    database.exec("BEGIN IMMEDIATE");
    try {
      const saved = previous.get(key);
      let result;
      if (saved) {
        result = saved.name === name && saved.team === team
          ? [201, saved.name]
          : [409, { error: "This request key belongs to a different contact.", code: "idempotency_conflict" }];
      } else if (insert.run(id, name, team).changes) {
        remember.run(key, id);
        result = [201, name];
      } else result = duplicate;
      database.exec("COMMIT");
      return result;
    } catch (error) {
      if (database.isTransaction) database.exec("ROLLBACK");
      throw error;
    }
  }

  async function handler(request, response) {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname !== "/api/directory") return;
    if (request.method === "GET") {
      const query = textField(url.searchParams.get("q"), 80);
      if (!query) return json(response, 422, { error: "Enter between 2 and 80 characters." });
      return json(response, 200, contacts.all(query, query).map(({ key, name, team }) => ({ key, fields: { name, team } })));
    }
    if (request.method !== "POST") return json(response, 405, { error: "Method unsupported." });
    if (request.headers["content-type"]?.split(";")[0] !== "application/json") {
      return json(response, 415, { error: "Expected JSON." });
    }
    const header = request.headers["idempotency-key"];
    const key = typeof header === "string" ? writeKey.exec(header)?.[1]?.toLowerCase() : undefined;
    if (header !== undefined && !key) return json(response, 400, { error: "Expected a quoted version 4 UUID request key." });
    const chunks = [];
    let length = 0;
    for await (const chunk of request) {
      length += chunk.length;
      if (length > 4096) {
        json(response, 413, { error: "Request is too large." });
        return;
      }
      chunks.push(chunk);
    }
    let decoded;
    try {
      decoded = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return json(response, 400, { error: "Invalid JSON." });
    }
    const name = textField(decoded?.name, 80);
    const team = textField(decoded?.team, 80);
    if (!name || !team) return json(response, 422, { error: "Enter a name and team." });
    const [status, result] = createContact(name, team, key);
    return json(response, status, result);
  }
  return { handler, close: () => database.close() };
}
