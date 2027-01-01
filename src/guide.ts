import { readFile } from "node:fs/promises";

export async function languageGuide(topic?: string) {
  const reference = (await readFile(new URL("../docs/09_LANGUAGE.md", import.meta.url), "utf8")).replaceAll("\r\n", "\n");
  const sections = new Map<string, { title: string; text: string }>();
  for (const section of reference.split(/^## /m).slice(1)) {
    const line = section.indexOf("\n");
    const title = section.slice(0, line).trim();
    const id = title.toLowerCase().replace(/[^a-z0-9 -]/g, "").replaceAll(" ", "-");
    sections.set(id, { title, text: section.slice(line + 1).trim() });
  }
  if (topic) {
    const section = sections.get(topic);
    if (!section) throw new Error("Unknown guide topic " + topic);
    return { topic, ...section };
  }
  return { topics: [...sections].map(([id, section]) => ({ id, title: section.title })) };
}
