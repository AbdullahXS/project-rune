/** The rail of the inspector: one tool per section. Shows where you are and jumps to the rest. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Tooltip, TooltipTrigger } from "react-aria-components";
import { useStore } from "zustand";
import { wantsStillness } from "../../ui/appearance.ts";
import { inStrip, MARKS } from "../controls/marks.ts";
import "./strip.css";
import { openSections, type ShownSection, shownSections } from "./view.ts";

/** Fewer than this fit on the screen without help. */
const FEWEST = 4;

/** What of a section must have passed the header before it counts as the one in view. */
const REACH = 88;

const scroller = (s: ShownSection) => s.element.closest<HTMLElement>(".panel-right");

export function SectionStrip() {
  const all = useStore(shownSections, (s) => s.list);
  const list = all.filter((s) => inStrip(s.id) && scroller(s));
  const strip = useRef<HTMLElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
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
      const rest = panel.scrollHeight - panel.clientHeight - panel.scrollTop;
      const edge = panel.getBoundingClientRect().top + REACH;
      const passed =
        panel.scrollTop > 0 && rest < 2
          ? list
          : list.filter((s) => s.element.getBoundingClientRect().top <= edge);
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

  // One element glides to the section in view; nothing else is laid out again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: other sections move the buttons
  useLayoutEffect(() => {
    const line = marker.current;
    const rail = line?.parentElement;
    if (!line || !rail) return;
    const place = () => {
      const item = rail.querySelector<HTMLElement>(".strip-item[data-at]");
      line.hidden = !item;
      if (!item) return;
      line.style.height = `${item.offsetHeight}px`;
      line.style.transform = `translateY(${item.offsetTop}px)`;
      // Only a short window makes the rail itself scroll.
      const out =
        item.offsetTop < rail.scrollTop ||
        item.offsetTop + item.offsetHeight > rail.scrollTop + rail.clientHeight;
      if (out) rail.scrollTop = item.offsetTop - rail.clientHeight / 2;
    };
    place();
    // Names on icons and large targets change the measure.
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(place);
    for (const item of rail.querySelectorAll(".strip-item")) watch.observe(item);
    return () => watch.disconnect();
  }, [at, ids]);

  if (list.length < FEWEST) return null;
  const jump = ({ id, element }: ShownSection) => {
    openSections([id], true);
    setAt(id);
    chosen.current = performance.now() + 700;
    requestAnimationFrame(() =>
      element.scrollIntoView({ block: "start", behavior: wantsStillness() ? "auto" : "smooth" }),
    );
  };
  return (
    <nav ref={strip} className="strip" aria-label="Sections">
      <div className="strip-rail">
        <span
          ref={marker}
          className="strip-marker"
          data-hue={at ? MARKS[at]?.hue : undefined}
          aria-hidden
          hidden
        />
        {list.map((s, i) => {
          const { icon: Icon, hue } = MARKS[s.id]!;
          const before = list[i - 1];
          return (
            <TooltipTrigger key={s.id} delay={300} closeDelay={0}>
              <Button
                className="strip-item"
                aria-label={`Go to ${s.title}`}
                data-hue={hue}
                data-at={s.id === at ? "" : undefined}
                data-group={before && MARKS[before.id]?.hue !== hue ? "" : undefined}
                onPress={() => jump(s)}
              >
                <Icon strokeWidth={1.5} aria-hidden />
                <span className="ct-name" aria-hidden>
                  {s.title}
                </span>
              </Button>
              <Tooltip className="tooltip" placement="left" offset={10}>
                {s.title}
              </Tooltip>
            </TooltipTrigger>
          );
        })}
      </div>
    </nav>
  );
}
