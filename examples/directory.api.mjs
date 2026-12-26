import { mkdirSync } from "node:fs";
import { openDirectory } from "./directory-store.mjs";

mkdirSync(".solui", { recursive: true });
export default openDirectory(process.env.SOLUI_DIRECTORY_DATABASE ?? ".solui/directory.sqlite").handler;
