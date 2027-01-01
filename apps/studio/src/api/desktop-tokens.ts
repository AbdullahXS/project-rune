import { invoke } from "@tauri-apps/api/core";
import { reportError } from "../engine/errors.ts";
import type { TokenStrategy } from "./tokens.ts";

type Call = (command: string, args: Record<string, unknown>) => Promise<unknown>;
const NAME = "refresh-token";

/**
 * Sign-in of the app. The refresh token lives where the system keeps secrets (secrets.rs), and the
 * short-lived access token only in memory, so neither is ever in browser storage.
 */
export function createDesktopTokens(
  call: Call = (command, args) => invoke(command, args),
): TokenStrategy {
  let access: string | null = null;
  // The store is read each time, because another window may have renewed the session. What is kept
  // here counts only where the store would not take it ("" = signed out).
  let unsaved: string | null = null;
  // Signing out is not awaited by callers; without an order, its delete could erase a newer token.
  let writes: Promise<unknown> = Promise.resolve();
  const write = (command: string, args: Record<string, unknown>) => {
    writes = writes.then(() =>
      call(command, args).then(
        () => {
          unsaved = null;
        },
        (error) => {
          // The session still works until the app closes; only staying signed in is lost.
          unsaved = typeof args.value === "string" ? args.value : "";
          reportError(error, "sign-in storage");
        },
      ),
    );
    return writes;
  };

  return {
    client: "desktop",
    credentials: "omit",
    headers: async (): Promise<Record<string, string>> =>
      access ? { authorization: `Bearer ${access}` } : {},
    async refreshBody() {
      await writes;
      const token = unsaved ?? ((await call("secret_get", { name: NAME })) as string | null);
      return { client: "desktop", ...(token && { refresh_token: token }) };
    },
    async accept(issued) {
      if (issued.access_token) access = issued.access_token;
      if (issued.refresh_token)
        await write("secret_set", { name: NAME, value: issued.refresh_token });
    },
    async clear() {
      access = null;
      await write("secret_delete", { name: NAME });
    },
  };
}
