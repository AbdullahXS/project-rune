import { useEffect, useState } from "react";

import { EXTRA_ROUTES } from "./routes.ts";

export type Route =
  | { name: "home" }
  | { name: "editor"; id: string }
  | { name: "extra"; prefix: string; path: string };

export function parseHash(hash: string): Route {
  const extra = EXTRA_ROUTES.find((r) => hash.startsWith(r.prefix));
  if (extra) return { name: "extra", prefix: extra.prefix, path: hash.slice(extra.prefix.length) };
  const m = /^#\/p\/([A-Za-z0-9_-]{1,64})$/.exec(hash);
  return m?.[1] ? { name: "editor", id: m[1] } : { name: "home" };
}

export const navigate = (route: Exclude<Route, { name: "extra" }>) => {
  window.location.hash = route.name === "editor" ? `#/p/${route.id}` : "#/";
};

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
