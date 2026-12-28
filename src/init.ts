import { constants } from "node:fs";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

const starter = new URL("../starter/", import.meta.url);

export async function initProject(destination: string) {
  const directory = resolve(destination);
  const entries = await readdir(starter, { withFileTypes: true });
  try {
    await mkdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new Error("The project destination already exists. Choose a new directory.");
    }
    throw error;
  }
  for (const file of entries) {
    if (!file.isFile()) continue;
    const name = file.name === "gitignore" ? ".gitignore" : file.name;
    await copyFile(new URL(file.name, starter), join(directory, name), constants.COPYFILE_EXCL);
  }
  return { directory, commands: ["npm run dev", "npm run verify"], connected: "npm run dev:connected" };
}
