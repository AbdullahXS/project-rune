import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Licences } from "./Licences.tsx";

afterEach(() => vi.unstubAllGlobals());

const answer = (text: string, type: string, ok = true) =>
  ({ ok, headers: new Headers({ "content-type": type }), text: async () => text }) as Response;

async function shown(files: Record<string, Response>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", async (name: string) => files[name] ?? answer("", "text/html", false));
  const place = document.body.appendChild(document.createElement("div"));
  const root = createRoot(place);
  await act(async () => root.render(<Licences />));
  const text = place.textContent ?? "";
  await act(async () => root.unmount());
  return text;
}

it("shows the licences of the interface and those of the app around it", async () => {
  const text = await shown({
    "/licenses.md": answer("react (MIT)", "text/markdown"),
    "/licenses-app.txt": answer("tauri (MIT)", "text/plain"),
  });
  expect(text).toContain("react (MIT)");
  expect(text).toContain("tauri (MIT)");
});

it("does not take the start page, which a server sends for unknown addresses, for a list", async () => {
  const text = await shown({
    "/licenses.md": answer("react (MIT)", "text/markdown"),
    "/licenses-app.txt": answer("<!doctype html>", "text/html"),
  });
  expect(text).toBe("react (MIT)");
});

it("says so when there is none", async () => {
  expect(await shown({})).toBe("The licences could not be opened.");
});
