import { useEffect, useState } from "react";

export type Route = { name: "home" } | { name: "editor"; id: string };

export function parseHash(hash: string): Route {
  const m = /^#\/p\/([A-Za-z0-9_-]{1,64})$/.exec(hash);
  return m?.[1] ? { name: "editor", id: m[1] } : { name: "home" };
}

export const navigate = (route: Route) => {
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
