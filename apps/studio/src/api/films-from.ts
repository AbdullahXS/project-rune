/**
 * The Windows app plays films of a review while they load, but only from the server the person signs in
 * to: Rune puts that one address into its content policy when the page is served
 * (src-tauri/src/films.rs). So a new address counts from the next time the page loads. Until then a film
 * is loaded whole, and so is one from an address that Rune refuses.
 */
import { invoke, isTauri } from "@tauri-apps/api/core";
import type { StoreApi } from "zustand/vanilla";
import type { SessionState } from "./client.ts";
import { localChosen } from "./local.ts";
import { apiBase } from "./server.ts";

let last: Promise<unknown> = Promise.resolve();

/** One after the other, so that the last one said is the one that stays. Null when signed out. */
export function filmsFrom(server: string | null): Promise<unknown> {
  if (!isTauri()) return last;
  last = last.then(() => invoke("films_from", { server })).catch(() => {});
  return last;
}

/** Follows who is signed in. While that is not known, as without internet, the address stays. */
export function followSignIn(
  session: Pick<StoreApi<SessionState>, "getState" | "subscribe">,
): void {
  if (!isTauri()) return;
  let said: string | null | undefined;
  const tell = ({ status }: SessionState) => {
    if (status === "unknown") return;
    // The workspace on this computer needs no word: Rune knows its address.
    const server = status === "signedIn" && !localChosen() ? apiBase() : null;
    if (server === said) return;
    said = server;
    void filmsFrom(server);
  };
  tell(session.getState());
  session.subscribe(tell);
}
