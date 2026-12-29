import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const register = vi.hoisted(() => vi.fn());
vi.mock("../../api/client.ts", async (original) => {
  const real = await original<typeof import("../../api/client.ts")>();
  return { ...real, api: { ...real.api, register } };
});

import { AuthDialog } from "./AuthDialog.tsx";
import { useAuthDialog } from "./auth-dialog-store.ts";
import { InviteScreen } from "./TokenScreens.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has none, and the dialog asks for it.
globalThis.CSS ??= { escape: (text: string) => text } as typeof CSS;

let root: Root;
beforeEach(() => {
  register.mockReset().mockResolvedValue({
    ok: false,
    error: { kind: "forbidden", status: 403, code: "sign_up_invited", message: "" },
  });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<AuthDialog />));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
});

const field = (label: string) => {
  const name = [...document.querySelectorAll("label")].find((l) => l.textContent === label);
  return document.getElementById(name?.htmlFor ?? "") as HTMLInputElement;
};
const type = (input: HTMLInputElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const send = () =>
  act(async () => {
    document
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });

it("hands over the invitation, with its address filled in, and says when one is needed", async () => {
  act(() =>
    useAuthDialog.getState().show("register", { token: "from-the-link", email: "ada@example.com" }),
  );
  expect(field("Email").value).toBe("ada@example.com");
  type(field("Password"), "long enough to pass");
  await send();
  expect(register).toHaveBeenCalledWith(
    "ada@example.com",
    "long enough to pass",
    "",
    "from-the-link",
  );
  expect(document.querySelector('[role="alert"]')?.textContent).toMatch(/need an invitation/);
});

it("forgets the invitation with the dialog", async () => {
  act(() => useAuthDialog.getState().show("register", { token: "old", email: "ada@example.com" }));
  act(() => useAuthDialog.getState().close());
  act(() => useAuthDialog.getState().show("register"));
  type(field("Password"), "long enough to pass");
  await send();
  expect(register.mock.lastCall?.[3]).toBeUndefined();
});

it("makes way for a link opened in the same tab", () => {
  act(() => useAuthDialog.getState().show("register"));
  act(() =>
    root.render(
      <>
        <InviteScreen path="#/invite?token=" />
        <AuthDialog />
      </>,
    ),
  );
  expect(useAuthDialog.getState().open).toBe(false);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});
