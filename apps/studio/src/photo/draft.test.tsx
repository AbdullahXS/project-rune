import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { useDraft } from "./draft.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let use: ReturnType<typeof useDraft<{ text: string }>> | undefined;
function Field({ id, value }: { id: string; value: { text: string } }) {
  use = useDraft(id, value);
  return <p>{use.now?.text}</p>;
}

it("keeps what was typed while older news arrives", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const show = (text: string, id = "a") =>
    act(async () => root.render(<Field id={id} value={{ text }} />));
  const ends: (() => void)[] = [];
  const type = (text: string) =>
    act(async () => {
      void use?.change({ text }, () => new Promise<void>((done) => ends.push(done)));
    });
  await show("");
  await type("A");
  await type("Au");
  // The worker has drawn the first letter only.
  await show("A");
  expect(host.textContent).toBe("Au");
  await act(async () => ends[0]?.());
  await show("A");
  expect(host.textContent).toBe("Au");
  await show("Au");
  await act(async () => ends[1]?.());
  expect(host.textContent).toBe("Au");
  // Nothing is under way any more: undo is shown.
  await show("");
  expect(host.textContent).toBe("");

  // Another layer never shows the words of this one.
  await type("B");
  await show("other", "b");
  expect(host.textContent).toBe("other");

  // What failed is taken back.
  await act(async () => {
    await use?.change({ text: "wrong" }, () => Promise.reject(new Error("no"))).catch(() => {});
  });
  expect(host.textContent).toBe("other");
  await act(async () => root.unmount());
});
