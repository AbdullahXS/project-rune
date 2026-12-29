// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({ is: false }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => app.is,
}));
vi.mock("../../api/server.ts", async (original) => ({
  ...(await original<typeof import("../../api/server.ts")>()),
  apiBase: () => "https://studio.example",
}));

import { AuthDialog } from "./AuthDialog.tsx";
import { useAuthDialog } from "./auth-dialog-store.ts";

let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  globalThis.CSS ??= { escape: (text: string) => text } as typeof CSS;
  const place = document.createElement("div");
  document.body.replaceChildren(place);
  root = createRoot(place);
});
afterEach(() => {
  act(() => useAuthDialog.getState().close());
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

it.each([
  { is: true, said: true },
  { is: false, said: false },
])("in the app ($is) it says that a provider's sign-in needs the browser", ({ is, said }) => {
  app.is = is;
  act(() => root.render(<AuthDialog />));
  act(() => useAuthDialog.getState().show("signIn"));
  expect(document.body.textContent).toContain("Forgot your password?");
  expect(document.body.textContent?.includes("The app cannot do that yet.")).toBe(said);
});
