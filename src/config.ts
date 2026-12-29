import { decode, encode, ToonDecodeError } from "@toon-format/toon";
import { readFile, writeFile } from "node:fs/promises";
import { extname } from "node:path";

export async function readConfig(path: string): Promise<unknown> {
  const source = await readFile(path, "utf8");
  try {
    if (extname(path).toLowerCase() === ".toon") return decode(source, { strict: true });
    return JSON.parse(source, (_key, value: unknown) => {
      if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Numbers must be finite.");
      return value;
    });
  } catch (error) {
    const format = extname(path).toLowerCase() === ".toon" ? "TOON" : "JSON";
    const line = error instanceof ToonDecodeError && error.line !== undefined ? " at line " + error.line : "";
    throw new Error(path + " contains invalid " + format + line + ".");
  }
}

export async function writeConfig(path: string, value: unknown) {
  const text = extname(path).toLowerCase() === ".toon" ? encode(value) : JSON.stringify(value, null, 2);
  await writeFile(path, text + "\n", { flag: "wx" });
}
