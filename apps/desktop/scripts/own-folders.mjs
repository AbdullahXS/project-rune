/**
 * Watches over the folders of the person at this computer while a check runs. Whatever a check does, it
 * may leave nothing there: if something new lies in one of them at the end, the check fails and says
 * where. It never deletes there; that is for somebody to look at.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Every file in a folder and in the folders right below it, with its size and time. */
export function filesIn(folders) {
  const seen = new Map();
  const look = (folder, deeper) => {
    let entries = [];
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return; // not ours to read
    }
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        if (deeper) look(path, false);
        continue;
      }
      try {
        const { size, mtimeMs } = statSync(path);
        seen.set(path, `${size} ${mtimeMs}`);
      } catch {}
    }
  };
  for (const folder of new Set(folders)) look(folder, true);
  return seen;
}

/** The files that were not there before, or were not like this. */
export const changedSince = (before, now) =>
  [...now].filter(([path, state]) => before.get(path) !== state).map(([path]) => path);

function ownFolders() {
  const said = execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      `$ErrorActionPreference = 'Stop'
       [Console]::OutputEncoding = [Text.Encoding]::UTF8
       foreach ($f in 'MyDocuments', 'DesktopDirectory', 'MyPictures', 'MyVideos', 'MyMusic') { [Environment]::GetFolderPath($f) }
       (New-Object -ComObject Shell.Application).Namespace('shell:Downloads').Self.Path`,
    ],
    { encoding: "utf8" },
  );
  return said.split(/\r?\n/).filter((path) => path && existsSync(path));
}

/** From now until the end of this check. */
export function watchOwnFolders() {
  if (process.platform !== "win32") return;
  const folders = ownFolders();
  if (folders.length < 4) throw new Error("The person's own folders were not found");
  const before = filesIn(folders);
  process.on("exit", () => {
    const left = changedSince(before, filesIn(folders));
    if (!left.length) return console.log("nothing new in the person's own folders");
    process.exitCode = 1;
    console.error(
      `::error title=Files in the person's own folders::Look at them. Nothing was deleted:\n${left.join("\n")}`,
    );
  });
}
