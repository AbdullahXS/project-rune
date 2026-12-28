/** A panel that can stand in the second window. Its context goes with it: same store, same history. */
import type { ReactNode } from "react";
import { UNSAFE_PortalProvider } from "react-aria";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import type { Item } from "./saved.ts";
import { second } from "./window.ts";

export const useMoved = (item: Item): boolean =>
  useStore(second, (s) => Boolean(s.win) && s.items.includes(item));

export function Movable({ item, children }: { item: Item; children: ReactNode }) {
  const moved = useMoved(item);
  const slot = useStore(second, (s) => s.slots?.[item]);
  if (!moved || !slot) return children;
  return createPortal(
    // Menus and tooltips open in the window of what opened them.
    <UNSAFE_PortalProvider getContainer={() => slot.ownerDocument.body}>
      {children}
    </UNSAFE_PortalProvider>,
    slot,
  );
}
