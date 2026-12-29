import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Button, Dialog } from "./primitives.tsx";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
// jsdom has none; React Aria asks for it.
vi.stubGlobal("CSS", { ...globalThis.CSS, escape: (text: string) => text });
let end = () => {};
afterEach(() => end());

function Window({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  return (
    <Dialog title="Export" isOpen onOpenChange={(open) => !open && onClose()}>
      <Button isDisabled={busy} onPress={() => setBusy(true)}>
        Start
      </Button>
      {gone ? null : <Button onPress={() => setGone(true)}>Leave</Button>}
    </Dialog>
  );
}

it.each(["Start", "Leave"])("keeps the focus when its button %s goes away", async (name) => {
  const onClose = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  end = () => {
    act(() => root.unmount());
    host.remove();
  };
  await act(async () => root.render(<Window onClose={onClose} />));
  // Half a second after opening, React Aria takes the focus away for one frame and gives it back
  // (for VoiceOver on iOS). On a busy computer that fell into the middle of this test.
  await act(async () => new Promise((done) => setTimeout(done, 700)));
  const button = [...document.querySelectorAll("button")].find((b) => b.textContent === name);
  if (!button) throw new Error(`No button ${name}`);
  await act(async () => button.focus());
  expect(document.activeElement).toBe(button);
  await act(async () => {
    button.click();
    // Browsers drop the focus of a disabled button; jsdom leaves it.
    button.blur();
  });
  const dialog = document.querySelector("[role='dialog']");
  expect(dialog?.contains(document.activeElement)).toBe(true);
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  expect(onClose).toHaveBeenCalled();
});
