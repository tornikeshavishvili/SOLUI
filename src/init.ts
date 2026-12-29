import { constants } from "node:fs";
import { copyFile, mkdir, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { languageGuide } from "./guide.js";

const starter = new URL("../starter/", import.meta.url);

export async function initProject(destination: string) {
  const directory = resolve(destination);
  const entries = await readdir(starter, { withFileTypes: true });
  const onboarding = await languageGuide("onboarding");
  if (!("text" in onboarding) || !onboarding.text) throw new Error("Missing packaged SOLUI onboarding.");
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
  await writeFile(join(directory, "ONBOARDING.md"), "# SOLUI onboarding\n\n" + onboarding.text + "\n", { flag: "wx" });
  return { directory, commands: ["npm run dev", "npm run verify"], connected: "npm run dev:connected" };
}
