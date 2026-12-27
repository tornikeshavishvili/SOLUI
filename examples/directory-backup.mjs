import { chmod, link, mkdtemp, rm, rmdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

const [sourcePath, targetPath, ...extra] = process.argv.slice(2);
if (!sourcePath || !targetPath || extra.length) {
  throw new Error("Usage: node examples/directory-backup.mjs <directory.sqlite> <new-snapshot.sqlite>");
}

const target = resolve(targetPath);
const workspace = await mkdtemp(join(dirname(target), ".solui-backup-"));
const staged = join(workspace, "snapshot.sqlite");
try {
  const source = new DatabaseSync(resolve(sourcePath), { readOnly: true });
  let pages;
  try {
    pages = await backup(source, staged);
  } finally {
    source.close();
  }

  const snapshot = new DatabaseSync(staged);
  let contacts;
  try {
    if (snapshot.prepare("PRAGMA journal_mode = DELETE").get().journal_mode !== "delete") {
      throw new Error("Could not finalize the directory snapshot as a standalone file.");
    }
    if (snapshot.prepare("PRAGMA integrity_check(1)").get().integrity_check !== "ok" ||
      snapshot.prepare("PRAGMA foreign_key_check").get()) {
      throw new Error("The directory snapshot did not pass the SQLite integrity checks.");
    }
    contacts = snapshot.prepare("SELECT count(*) AS count FROM contacts").get().count;
  } finally {
    snapshot.close();
  }

  await chmod(staged, 0o600);
  await link(staged, target);
  console.log(JSON.stringify({ pages, contacts }));
} finally {
  for (const suffix of ["", "-journal", "-wal", "-shm"]) await rm(staged + suffix, { force: true });
  await rmdir(workspace);
}
