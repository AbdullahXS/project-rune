/** The top of a sheet on a phone: pull it up or down, or away. */
import { X } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useRef } from "react";
import { createStore, useStore } from "zustand";
import { IconButton } from "../ui/primitives.tsx";
import { usePhone } from "./media.ts";

const HALF = 0.56;
const FULL = 0.94;
/** Let go below this, the sheet goes away. */
const AWAY = 0.3;

/** Kept from one panel to the next. */
const sheet = createStore(() => ({ share: HALF }));

export function SheetGrip({ onClose }: { onClose: () => void }) {
  return usePhone() ? <Grip onClose={onClose} /> : null;
}

function Grip({ onClose }: { onClose: () => void }) {
  const share = useStore(sheet, (s) => s.share);
  const ref = useRef<HTMLDivElement>(null);
  const place = (n: number, rest = true) => {
    const style = ref.current?.parentElement?.style;
    const height = `${(n * 100).toFixed(2)}%`;
    style?.setProperty("--sheet", height);
    // The canvas above takes its new size when the finger lets go.
    if (rest) style?.setProperty("--sheet-rest", height);
  };
  useLayoutEffect(() => place(share));
  useLayoutEffect(() => {
    const style = ref.current?.parentElement?.style;
    return () => {
      style?.removeProperty("--sheet");
      style?.removeProperty("--sheet-rest");
    };
  }, []);

  const begin = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("button")) return;
    const el = e.currentTarget;
    const room = el.parentElement?.clientHeight ?? 1;
    el.setPointerCapture(e.pointerId);
    const from = e.clientY;
    let now = share;
    let moved = false;
    const move = (ev: PointerEvent) => {
      moved ||= Math.abs(ev.clientY - from) > 6;
      if (!moved) return;
      now = Math.min(FULL, Math.max(0.05, share - (ev.clientY - from) / room));
      place(now, false);
    };
    const end = (ev: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      if (ev.type === "pointercancel") return place(share);
      if (!moved) return sheet.setState({ share: share > 0.75 ? HALF : FULL });
      if (now < AWAY) return onClose();
      const next = now > (HALF + FULL) / 2 ? FULL : Math.max(0.4, now);
      sheet.setState({ share: next });
      place(next);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the size is only comfort; the button closes
    <div ref={ref} className="sheet-grip" onPointerDown={begin}>
      <i aria-hidden />
      <IconButton icon={X} label="Close panel" onPress={onClose} />
    </div>
  );
}
