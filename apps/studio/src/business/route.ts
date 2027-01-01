/** Routes under `#/b/`: `new`, `account/<tab>`, `notice/<id>` or `<orgId>/<section>/<id>`. */
export type BusinessPath =
  | { view: "root" }
  | { view: "new" }
  | { view: "account"; tab: string }
  | { view: "notice"; id: string }
  | { view: "org"; orgId: string; section: string; id: string | undefined };

export function parsePath(path: string): BusinessPath {
  const [first, second, third] = (path.split("?")[0] ?? "").split("/").filter(Boolean);
  if (!first) return { view: "root" };
  if (first === "new") return { view: "new" };
  if (first === "account") return { view: "account", tab: second ?? "profile" };
  if (first === "notice") return { view: "notice", id: second ?? "" };
  return { view: "org", orgId: first, section: second ?? "home", id: third };
}

export const href = (...parts: string[]) => `#/b/${parts.map(encodeURIComponent).join("/")}`;

export const go = (...parts: string[]) => {
  window.location.hash = href(...parts);
};
