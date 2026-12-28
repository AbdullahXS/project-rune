/**
 * Builds a copy of the app under another name into .tmp/check/rune.exe. It keeps its data apart, so the
 * checks can run on a computer where Rune is in use:
 *
 *   pnpm --filter @rune/desktop build:check [--config <file>]
 *   pnpm --filter @rune/desktop check:app --exe <installed copy>/rune.exe --id dev.rune.check
 *
 * check:update needs it too. It needs the service and the fonts beside it, as an installed copy has them (setup option /N).
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const desktop = fileURLToPath(new URL("../", import.meta.url));
const id = "dev.rune.check";
const target = join(desktop, "src-tauri/target/check");
const to = join(desktop, "../../.tmp/check/rune.exe");
const key = join(dirname(to), "key");
const tauri = join(desktop, "node_modules/@tauri-apps/cli/tauri.js");
mkdirSync(dirname(to), { recursive: true });
if (!existsSync(`${key}.pub`))
  execFileSync(process.execPath, [tauri, "signer", "generate", "--ci", "-p", "", "-w", key], {
    stdio: "ignore",
  });
execFileSync(
  process.execPath,
  [
    tauri,
    "build",
    "--no-bundle",
    ...process.argv.slice(2),
    "--config",
    JSON.stringify({
      identifier: id,
      // check-update.mjs plays the server, and signs with a key made for it alone.
      plugins: {
        updater: {
          pubkey: readFileSync(`${key}.pub`, "utf8").trim(),
          endpoints: ["http://127.0.0.1:9335/latest.json"],
          dangerousInsecureTransportProtocol: true,
        },
      },
    }),
  ],
  {
    cwd: desktop,
    stdio: "inherit",
    env: {
      ...process.env,
      RUNE_APP_ID: id,
      // check-packs.mjs plays this server.
      RUNE_DOWNLOADS_FROM: "http://127.0.0.1:9336/",
      CARGO_TARGET_DIR: target,
    },
  },
);
copyFileSync(join(target, "release/rune.exe"), to);
console.log(to);
