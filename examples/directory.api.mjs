import { readFile } from "node:fs/promises";

const records = JSON.parse(await readFile(new URL("./directory.data.json", import.meta.url), "utf8"));

export default function directory(request, response) {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname !== "/api/directory" || request.method !== "GET") return;
  const term = (url.searchParams.get("q") ?? "").trim().normalize("NFKC").toLocaleLowerCase("en");
  if (term.length < 2 || term.length > 80) {
    response.writeHead(422).end();
    return;
  }
  const matches = records.filter(({ fields }) =>
    [fields.name, fields.team].some(value => value.toLocaleLowerCase("en").includes(term)));
  response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(matches));
}
