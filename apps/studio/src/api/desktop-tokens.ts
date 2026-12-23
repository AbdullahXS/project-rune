import { invoke } from "@tauri-apps/api/core";
import { reportError } from "../engine/errors.ts";
import type { TokenStrategy } from "./tokens.ts";

type Call = (command: string, args: Record<string, unknown>) => Promise<unknown>;
const NAME = "refresh-token";

/**
 * Desktop sign-in. The refresh token lives in Windows Credential Manager (behind the Rust commands)
 * and the short-lived access token only in memory, so neither is ever in browser storage.
 */
export function createDesktopTokens(
  call: Call = (command, args) => invoke(command, args),
): TokenStrategy {
  let access: string | null = null;
  let refresh: string | null | undefined; // undefined = not read yet
  // Signing out is not awaited by callers; without an order, its delete could erase a newer token.
  let writes: Promise<unknown> = Promise.resolve();
  const write = (command: string, args: Record<string, unknown>) => {
    writes = writes.then(() =>
      call(command, args).catch((error) => {
        // The session still works until the app closes; only staying signed in is lost.
        reportError(error, "sign-in storage");
      }),
    );
    return writes;
  };

  return {
    client: "desktop",
    credentials: "omit",
    headers: async (): Promise<Record<string, string>> =>
      access ? { authorization: `Bearer ${access}` } : {},
    async refreshBody() {
      if (refresh === undefined) {
        const stored = (await call("secret_get", { name: NAME })) as string | null;
        // A sign-in may have finished while the store was being read.
        if (refresh === undefined) refresh = stored;
      }
      return { client: "desktop", ...(refresh && { refresh_token: refresh }) };
    },
    async accept(issued) {
      if (issued.access_token) access = issued.access_token;
      if (issued.refresh_token) {
        refresh = issued.refresh_token;
        await write("secret_set", { name: NAME, value: refresh });
      }
    },
    async clear() {
      access = null;
      refresh = null;
      await write("secret_delete", { name: NAME });
    },
  };
}
