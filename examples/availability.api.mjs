import { readFile } from "node:fs/promises";

const calendar = JSON.parse(await readFile(new URL("./availability.calendar.json", import.meta.url), "utf8"));

export default function availability(request, response) {
  const url = new URL(request.url, "http://localhost");
  if (url.pathname !== "/api/availability" || request.method !== "GET") return;
  const day = url.searchParams.get("day") ?? "";
  const date = new Date(day + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.valueOf()) ||
    date.toISOString().slice(0, 10) !== day || day < calendar.firstDay || day > calendar.lastDay) {
    response.writeHead(422).end();
    return;
  }
  const weekday = date.getUTCDay();
  const booked = new Set(calendar.booked[day] ?? []);
  const slots = (calendar.week[weekday] ?? []).filter(time => !booked.has(time));
  response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify({ day, slots }));
}
