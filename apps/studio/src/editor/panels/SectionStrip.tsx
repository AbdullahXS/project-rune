/** One icon per section of a long inspector: shows where you are and jumps to the rest. */
import {
  Blend,
  Image,
  LayoutGrid,
  type LucideIcon,
  MousePointerClick,
  Move,
  PaintBucket,
  Play,
  Shapes,
  Square,
  TextCursorInput,
  Type,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Tooltip, TooltipTrigger } from "react-aria-components";
import { useStore } from "zustand";
import { openSections, type ShownSection, shownSections } from "./view.ts";

const ICONS: Record<string, LucideIcon> = {
  arrange: Move,
  picture: Image,
  layout: LayoutGrid,
  typography: Type,
  fill: PaintBucket,
  stroke: Square,
  effects: Blend,
  states: MousePointerClick,
  shape: Shapes,
  motion: Play,
  content: TextCursorInput,
};
/** Fewer than this fit on the screen without help. */
const FEWEST = 4;

const scroller = (s: ShownSection) => s.element.closest<HTMLElement>(".panel-right");

export function SectionStrip() {
  const all = useStore(shownSections, (s) => s.list);
  const list = all.filter((s) => ICONS[s.id] && scroller(s));
  const strip = useRef<HTMLElement>(null);
  const [at, setAt] = useState<string | null>(null);
  /** After a jump the chosen one stays marked, even if the panel ends before it reaches the top. */
  const chosen = useRef(0);
  const ids = list.map((s) => s.id).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new set of sections starts over
  useEffect(() => {
    const panel = strip.current?.closest<HTMLElement>(".panel-right");
    if (!panel) return;
    let frame = 0;
    const read = () => {
      if (performance.now() < chosen.current) return;
      const edge = (strip.current?.getBoundingClientRect().bottom ?? 0) + 24;
      const passed = list.filter((s) => s.element.getBoundingClientRect().top <= edge);
      setAt((passed.at(-1) ?? list[0])?.id ?? null);
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    onScroll();
    panel.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      panel.removeEventListener("scroll", onScroll);
    };
  }, [ids]);

  if (list.length < FEWEST) return null;
  const jump = ({ id, element }: ShownSection) => {
    openSections([id], true);
    setAt(id);
    chosen.current = performance.now() + 700;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() =>
      element.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" }),
    );
  };
  return (
    <nav ref={strip} className="strip" aria-label="Sections">
      {list.map((s) => {
        const Icon = ICONS[s.id]!;
        return (
          <TooltipTrigger key={s.id} delay={300} closeDelay={0}>
            <Button
              className="strip-item"
              aria-label={`Go to ${s.title}`}
              data-at={s.id === at ? "" : undefined}
              onPress={() => jump(s)}
            >
              <Icon size={15} strokeWidth={1.5} aria-hidden />
            </Button>
            <Tooltip className="tooltip" offset={6}>
              {s.title}
            </Tooltip>
          </TooltipTrigger>
        );
      })}
    </nav>
  );
}
