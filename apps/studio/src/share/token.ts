/**
 * The token leaves the address bar as soon as it has been read, so it is not left in history, a
 * bookmark or a screen share. It is kept for this tab only, so that a reload still works.
 */
const KEY = "rune.share";

export function takeToken(
  location: { hash: string; pathname: string; search: string },
  history: Pick<History, "replaceState">,
  storage: Pick<Storage, "getItem" | "setItem">,
): string {
  const query = location.hash.slice(location.hash.indexOf("?") + 1);
  const fromUrl = location.hash.includes("?") ? new URLSearchParams(query).get("token") : null;
  if (fromUrl) {
    history.replaceState(null, "", `${location.pathname}${location.search}#/share`);
    try {
      storage.setItem(KEY, fromUrl);
    } catch {}
    return fromUrl;
  }
  try {
    return storage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}
