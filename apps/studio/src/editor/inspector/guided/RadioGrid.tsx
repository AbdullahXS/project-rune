/** One choice among pictures. Tab reaches it once; arrow keys walk through it, Space chooses. */
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";

const RADIO = '[role="radio"]';

export function RadioGrid({
  label,
  className = "gd-grid",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const radios = () => [...(box.current?.querySelectorAll<HTMLElement>(RADIO) ?? [])];
  // After every render: which one is chosen may have changed.
  useEffect(() => {
    const all = radios();
    const stop =
      all.find((r) => r === document.activeElement) ??
      all.find((r) => r.ariaChecked === "true" || r.getAttribute("aria-checked") === "true") ??
      all[0];
    for (const r of all) r.tabIndex = r === stop ? 0 : -1;
  });
  const onKeyDown = (e: KeyboardEvent) => {
    const all = radios();
    const at = all.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    const to = {
      ArrowRight: at + 1,
      ArrowDown: at + 1,
      ArrowLeft: at - 1,
      ArrowUp: at - 1,
      Home: 0,
      End: all.length - 1,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const next = all[(to + all.length) % all.length];
    for (const r of all) r.tabIndex = r === next ? 0 : -1;
    next?.focus();
  };
  return (
    <div ref={box} className={className} role="radiogroup" aria-label={label} onKeyDown={onKeyDown}>
      {children}
    </div>
  );
}
