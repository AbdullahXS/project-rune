/** Rune's own service inside the Windows app: work with clients and jobs without any server. */
import { invoke, isTauri } from "@tauri-apps/api/core";

const KEY = "rune.server";
const CHOICE = "this-computer";
const ENTER = "rune.local.enter";
const LEFT = "rune.local.left";

/** The app names the port before the page loads (src-tauri/src/service.rs). */
export function localBase(): string | null {
  const port = (globalThis as { __RUNE_LOCAL_PORT__?: unknown }).__RUNE_LOCAL_PORT__;
  return isTauri() && typeof port === "number" && port > 0 ? `http://127.0.0.1:${port}` : null;
}

export const localChosen = () => {
  try {
    return localBase() !== null && localStorage.getItem(KEY) === CHOICE;
  } catch {
    return false;
  }
};

export interface Owner {
  email: string;
  password: string;
}

let starting: Promise<Owner> | undefined;
/** Resolves when the service answers. A failed start can be tried again. */
export function startLocal(): Promise<Owner> {
  starting ??= invoke<Owner>("service_start").catch((error) => {
    starting = undefined;
    throw new Error(String(error));
  });
  return starting;
}

/** Every request waits for the service, so nothing fails while it starts. */
export const localFetch: typeof fetch = async (input, init) => {
  try {
    await startLocal();
  } catch (error) {
    throw new TypeError(String(error));
  }
  return fetch(input, init);
};

/** The address of the API is fixed when the page loads, so choosing it takes a reload. */
export function chooseLocal(): void {
  localStorage.setItem(KEY, CHOICE);
  sessionStorage.setItem(ENTER, "1");
  window.location.reload();
}

/** True once, on the first page after `chooseLocal`. */
export function takeEnter(): boolean {
  if (sessionStorage.getItem(ENTER) === null) return false;
  sessionStorage.removeItem(ENTER);
  return true;
}

/** After signing out the service stays off until it is chosen again. */
export function forgetLocal(): void {
  if (localStorage.getItem(KEY) !== CHOICE) return;
  localStorage.removeItem(KEY);
  localStorage.setItem(LEFT, "1");
}

/** The projects linked here belong to the workspace on this computer, which was closed. */
export const localLeft = () => {
  try {
    return localStorage.getItem(LEFT) !== null;
  } catch {
    return false;
  }
};

interface SignIn {
  login(email: string, password: string): Promise<{ ok: boolean; error?: { code?: string } }>;
  register(
    email: string,
    password: string,
    name: string,
  ): Promise<{ ok: boolean; error?: { code?: string } }>;
}

/** Signs the person at this computer in, making their account the first time. */
export async function enterLocal(api: SignIn, start = startLocal): Promise<string | null> {
  let owner: Owner;
  try {
    owner = await start();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  let result = await api.login(owner.email, owner.password);
  if (!result.ok && result.error?.code === "invalid_credentials")
    result = await api.register(owner.email, owner.password, "Owner");
  return result.ok
    ? null
    : "The workspace on this computer did not open. Restart Rune and try again.";
}
