/** Click through the project at device size: links between frames work, nothing is edited. */
import {
  afterMoves,
  freshState,
  interactionData,
  screenMove,
  startInteractions,
} from "@rune/compiler";
import { inLanguage, languagePath, type ScreenTransition } from "@rune/document";
import { ArrowLeft, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal, ModalOverlay, Dialog as RacDialog } from "react-aria-components";
import { useAssetUrls } from "../features/assets/asset-urls.ts";
import { previewHtml } from "../features/projects/doc-html.ts";
import { IconButton } from "../ui/primitives.tsx";
import { DEVICES } from "./frames/layout.ts";
import { pageForHref } from "./frames/links.ts";
import { SelectField, useRun } from "./interface/bits.tsx";
import { previewStart, screenSize, setPrototype } from "./prototype.ts";
import { useEditor, useEditorStore } from "./store-context.tsx";

interface Step {
  /** New for each visit, so that a page that is come back to starts afresh. */
  visit: number;
  pageId: string;
  /** The language it is read in; null for the design's own. */
  lang: string | null;
  /** How it came in. Going back plays it the other way round. */
  came?: ScreenTransition | undefined;
}

/** One page in a frame of its own. */
function Screen({
  pageId,
  lang,
  size,
  scale,
  leaves,
  bind,
}: {
  pageId: string;
  lang: string | null;
  size: { width: number; height: number };
  scale: number;
  leaves: boolean;
  bind: (frame: HTMLIFrameElement) => void;
}) {
  const doc = useEditor((s) => inLanguage(s.doc, lang));
  const urls = useAssetUrls(doc.assets);
  const html = useMemo(() => previewHtml(doc, pageId, (id) => urls.get(id)), [doc, pageId, urls]);
  return (
    <iframe
      title={leaves ? "Last screen" : "Preview screen"}
      aria-hidden={leaves || undefined}
      inert={leaves}
      sandbox="allow-same-origin"
      srcDoc={html}
      width={size.width}
      height={size.height}
      style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}
      onLoad={(e) => bind(e.currentTarget)}
    />
  );
}

const SAME = "";

export function Present({ start, onClose }: { start: string; onClose: () => void }) {
  const store = useEditorStore();
  const run = useRun();
  const doc = useEditor((s) => s.doc);
  const visits = useRef(0);
  const visit = useCallback(
    (pageId: string, lang: string | null, came?: ScreenTransition): Step => ({
      visit: ++visits.current,
      pageId,
      lang,
      came,
    }),
    [],
  );
  const [history, setHistory] = useState<Step[]>(() => [visit(start, store.getState().lang)]);
  const step = history.at(-1) as Step;
  const { pageId, lang } = step;
  /** The screen that stays in sight until the next one is there and has come in. */
  const [last, setLast] = useState<{ step: Step; move?: ScreenTransition; back: boolean } | null>(
    null,
  );
  /** The change of screens whose movement has begun. */
  const moving = useRef<typeof last>(null);
  // Variables and modes keep their values from page to page until a restart.
  const state = useRef(freshState(doc));
  const size = screenSize(doc, pageId);
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const stop = useRef<() => void>(() => {});

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const fit = () =>
      setScale(Math.min(1, el.clientWidth / size.width, el.clientHeight / size.height) || 1);
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [size.width, size.height]);

  // A button that disables itself drops focus to the page, out of the dialog's reach.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => () => stop.current(), []);

  const change = (next: Step[], move?: ScreenTransition, reverse = false) => {
    // What still waits on the screen that is left no longer counts.
    stop.current();
    stop.current = () => {};
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    setLast({ step, back: reverse, ...(move && !calm && { move }) });
    setHistory(next);
  };
  const back = () => {
    const to = history.at(-2);
    if (!to) return;
    // A visit of its own, in a frame of its own: while the last movement runs, the old frame is
    // still there and would change its place in the page, after which it answers to no click.
    change([...history.slice(0, -2), visit(to.pageId, to.lang, to.came)], step.came, true);
  };

  const follow = (inside: Document, href: string, move?: ScreenTransition) => {
    if (href.startsWith("#")) {
      inside.getElementById(href.slice(1))?.scrollIntoView();
      return;
    }
    const { doc } = store.getState();
    // As on the published site, `/de/about` is the page "about" in German.
    const other = languagePath(doc, href);
    const next = pageForHref(doc, other?.href ?? href);
    const said = other ? (other.lang === doc.meta.lang ? null : other.lang) : lang;
    if (next && (next !== pageId || said !== lang)) {
      change([...history, visit(next, said, move)], move);
    }
  };

  /** Page scripts never run here; this window follows links and interactions itself. */
  const bind = (frame: HTMLIFrameElement) => {
    const inside = frame.contentDocument;
    if (!inside) return;
    stop.current();
    stop.current = startInteractions(inside, interactionData(doc), {
      state: state.current,
      go: (href, _newTab, move) => follow(inside, href, move),
      back,
    });
    inside.addEventListener("click", (e) => {
      const link = (e.target as Element).closest?.("a[href]");
      if (!link || e.defaultPrevented) return;
      e.preventDefault();
      follow(inside, link.getAttribute("href") ?? "");
    });
    inside.addEventListener("keydown", (e) => {
      // The key belongs to an open overlay first.
      if (e.key === "Escape" && !inside.querySelector("dialog[open]")) onClose();
    });
    // Asked again, as the frame may have loaded a second time with its pictures.
    if (moving.current === last) return;
    /** A click that comes quickly has already put another screen into this place. */
    const gone = () => setLast((now) => (now === last ? null : now));
    const { parentElement: next } = frame;
    const old = next?.parentElement?.querySelector<HTMLElement>("[data-leaves]");
    if (!last?.move || !next || !old) return gone();
    moving.current = last;
    // It may still be on its own way in.
    for (const earlier of old.getAnimations()) earlier.cancel();
    const move = screenMove(last.move, last.back);
    old.style.zIndex = move.lastOnTop ? "1" : "0";
    old.animate(move.last, move.timing);
    const coming = next.animate(move.next, { ...move.timing, fill: "backwards" });
    afterMoves([coming], last.move.duration, gone);
  };

  const restart = () => {
    state.current = freshState(doc);
    change([visit(previewStart(doc, start), store.getState().lang)]);
  };

  const { device } = doc.settings.prototype ?? {};
  const known = DEVICES.find((d) => d.width === device?.width && d.height === device.height);
  const shown = last && last.step.visit !== step.visit ? [last.step, step] : [step];

  return (
    <ModalOverlay className="present" isOpen onOpenChange={(open) => !open && onClose()}>
      <Modal className="present-modal">
        <RacDialog className="present-dialog" aria-label="Preview">
          <header className="present-bar">
            <IconButton
              icon={ArrowLeft}
              label="Previous screen"
              isDisabled={history.length < 2}
              onPress={back}
            />
            <IconButton icon={RotateCcw} label="Restart" onPress={restart} />
            <span className="present-name">{doc.pages[pageId]?.name}</span>
            <SelectField
              label="Device"
              value={device ? (known?.id ?? "own") : SAME}
              options={[
                { value: SAME, label: "Page size" },
                ...DEVICES.map((d) => ({ value: d.id, label: d.label })),
                ...(device && !known
                  ? [{ value: "own", label: device.name ?? `${device.width} × ${device.height}` }]
                  : []),
              ]}
              onChange={(id) => {
                const chosen = DEVICES.find((d) => d.id === id);
                if (!chosen && id !== SAME) return;
                run(
                  [
                    setPrototype(doc, {
                      device: chosen && {
                        name: chosen.label,
                        width: chosen.width,
                        height: chosen.height,
                      },
                    }),
                  ],
                  "Change device",
                );
              }}
            />
            <IconButton icon={X} label="Close preview" autoFocus onPress={onClose} />
          </header>
          <div className="present-stage" ref={stage}>
            <div
              className="present-screen"
              style={{ width: size.width * scale, height: size.height * scale }}
            >
              {shown.map((s) => (
                <div
                  key={s.visit}
                  className="present-page"
                  data-leaves={s === step ? undefined : ""}
                >
                  <Screen
                    pageId={s.pageId}
                    lang={s.lang}
                    size={s === step ? size : screenSize(doc, s.pageId)}
                    scale={scale}
                    leaves={s !== step}
                    bind={s === step ? bind : () => {}}
                  />
                </div>
              ))}
            </div>
          </div>
        </RacDialog>
      </Modal>
    </ModalOverlay>
  );
}
