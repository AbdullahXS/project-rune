/**
 * Notices on this device while Rune is closed (ADR-0052). Off until somebody switches them on here.
 * They belong to that person: signing out, or somebody else signing in, ends them in this browser
 * even when the server can't be reached. `offline/sw.js` shows them.
 */
import { isTauri } from "@tauri-apps/api/core";
import { api } from "../../api/client.ts";
import { errorMessage } from "../../api/messages.ts";
import { reportError } from "../../engine/errors.ts";
import { isApple, matches } from "../../touch/media.ts";

/** Holds the id of whoever switched them on. */
const KEY = "rune.notices.closed";
const { client, call } = api.http;

const chosenBy = () => {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
};

/** Why this device can't show them, in words for the person; null when it can. */
export function obstacle(): string | null {
  if (isTauri()) return "In this app, notices come only while Rune is open.";
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)
    return Notification.permission === "denied"
      ? "This browser blocks notices from Rune. Allow them in its settings for this site."
      : null;
  return isApple && !matches("(display-mode: standalone)")
    ? "To get notices when Rune is closed, add it to the home screen and open it from there."
    : "This browser can't show notices when Rune is closed.";
}

export const isOn = (userId: string) =>
  obstacle() === null && Notification.permission === "granted" && chosenBy() === userId;

class NotReady extends Error {}

/** On a first visit the worker is ready once it has stored the app; never where it was refused. */
const worker = () =>
  Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new NotReady("The service worker is not ready")), 15_000),
    ),
  ]);

async function subscribe(key: string): Promise<PushSubscription> {
  const { pushManager } = await worker();
  const ask = () => pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  return ask().catch(async (error) => {
    // The server has another key than when this browser asked last.
    const old = await pushManager.getSubscription();
    if (!old) throw error;
    await old.unsubscribe();
    return ask();
  });
}

/** Tells the server where this browser is reached. The same again changes nothing. */
async function connect(userId: string, key: string) {
  const subscription = await subscribe(key);
  // That can take a while. Whoever signed in since then has not asked for anything.
  if (chosenBy() !== userId) {
    await subscription.unsubscribe();
    throw new Error("Signed out in the meantime");
  }
  const { endpoint = "", keys } = subscription.toJSON();
  const body = { endpoint, keys: { p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" } };
  return call(() => client.POST("/push/browsers", { body }));
}

/** Resolves to what went wrong, in words; null when notices are on. */
export async function switchOn(userId: string, key: string): Promise<string | null> {
  try {
    // First of all, while the browser still knows that somebody clicked.
    if ((await Notification.requestPermission()) !== "granted")
      return obstacle() ?? "Notices stay off until the browser may show them.";
    // Before the server knows, so that signing out from here on ends it.
    localStorage.setItem(KEY, userId);
    const sent = await connect(userId, key);
    if (sent.ok) return null;
    await forget();
    return errorMessage(sent.error);
  } catch (error) {
    await forget().catch(() => {});
    if (error instanceof NotReady)
      return "Rune is still being stored in this browser. Try again in a minute.";
    reportError(error, "notices");
    return "This browser didn't allow it. Try again, or use another browser.";
  }
}

export async function switchOff(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  const endpoint = (await registration?.pushManager.getSubscription())?.endpoint;
  // Even if this fails nothing arrives any more: the address is dead once `forget` is done.
  if (endpoint) await call(() => client.POST("/push/browsers/remove", { body: { endpoint } }));
  await forget();
}

/** Ends them in this browser and takes away what is still on the screen. */
async function forget(): Promise<void> {
  localStorage.removeItem(KEY);
  const registration = await navigator.serviceWorker.getRegistration();
  await (await registration?.pushManager.getSubscription())?.unsubscribe();
  for (const notice of (await registration?.getNotifications()) ?? []) notice.close();
}

/** Browsers let an address run out, and a server can get a new key: made good at each start. */
async function renew(userId: string): Promise<void> {
  if (obstacle() !== null || Notification.permission !== "granted") return;
  const server = await call(() => client.GET("/capabilities"));
  if (server.ok && server.data.push_key) await connect(userId, server.data.push_key);
}

/** The start page and the organisation area may be led elsewhere; an open design stays open. */
const mayLeave = () => /^(#\/?|#\/b(\/.*)?)?$/.test(window.location.hash);

/** Once per window, as soon as there is a service worker. */
export function watchNotices(): () => void {
  let renewed = false;
  const follow = (session: ReturnType<typeof api.session.getState>) => {
    const person = chosenBy();
    if (!person || session.status === "unknown") return;
    if (session.user?.id !== person) forget().catch((error) => reportError(error, "notices"));
    else if (!renewed) {
      renewed = true;
      renew(person).catch((error) => reportError(error, "notices"));
    }
  };
  // Somebody clicked a notice, and the worker asks whether this window will show it.
  const onMessage = (event: MessageEvent) => {
    const { type, hash, until } = (event.data ?? {}) as Record<string, unknown>;
    if (type !== "rune-notice" || typeof hash !== "string" || !hash.startsWith("#/")) return;
    if (!(Date.now() <= Number(until)) || !mayLeave()) return;
    event.ports[0]?.postMessage(true);
    window.location.hash = hash;
  };
  navigator.serviceWorker.addEventListener("message", onMessage);
  const stop = api.session.subscribe(follow);
  follow(api.session.getState());
  return () => {
    stop();
    navigator.serviceWorker.removeEventListener("message", onMessage);
  };
}
