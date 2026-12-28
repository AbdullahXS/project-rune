/**
 * For the person who speaks: this slide, the next one, the notes and the time. The audience sees
 * the slide alone in a second window that can be moved to the projector.
 */

import { outputPages } from "@rune/document";
import { ArrowLeft, ArrowRight, MonitorUp, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal, ModalOverlay, Dialog as RacDialog } from "react-aria-components";
import { createPortal } from "react-dom";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { useAssetUrls } from "../features/assets/asset-urls.ts";
import { FrameThumb } from "../features/projects/FrameThumb.tsx";
import { Button, IconButton } from "../ui/primitives.tsx";

export const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ""}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
};

export function SpeakerView({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const slides = outputPages(doc).filter((id) => doc.pages[id]?.artboard);
  const [index, setIndex] = useState(() =>
    Math.max(0, slides.indexOf(store.getState().activePageId)),
  );
  const [begun, setBegun] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [audience, setAudience] = useState<Window | null>(null);
  const [blocked, setBlocked] = useState(false);
  const urls = useAssetUrls(doc.assets);
  const assetUrl = useCallback((id: string) => urls.get(id), [urls]);
  const at = Math.min(index, slides.length - 1);
  const slide = slides[at] ?? "";
  const next = slides[at + 1];

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const last = slides.length - 1;
  const go = useCallback(
    (by: number) => setIndex((i) => Math.min(last, Math.max(0, i + by))),
    [last],
  );
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if ((e.target as Element | null)?.closest?.("textarea, button") && e.key === " ") return;
      if ((e.target as Element | null)?.closest?.("textarea")) return;
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) go(1);
      else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) go(-1);
      else if (e.key === "Home") go(-last);
      else if (e.key === "End") go(last);
      else return;
      e.preventDefault();
    },
    [go, last],
  );
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  // The window of the audience follows this one, and goes with it.
  const opened = useRef<Window | null>(null);
  useEffect(() => () => opened.current?.close(), []);
  useEffect(() => {
    if (!audience) return;
    audience.addEventListener("keydown", onKey);
    const gone = setInterval(() => audience.closed && setAudience(null), 500);
    return () => {
      audience.removeEventListener("keydown", onKey);
      clearInterval(gone);
    };
  }, [audience, onKey]);
  const show = () => {
    const made = window.open("", "rune-audience", "popup,width=1280,height=720");
    if (!made) return setBlocked(true);
    setBlocked(false);
    made.document.title = doc.meta.name;
    made.document.body.replaceChildren();
    // The page has no styles of its own; these are all it needs.
    const style = made.document.createElement("style");
    style.textContent = `html,body{margin:0;height:100%;background:#000;overflow:hidden}
      .thumb{display:grid;place-items:center;width:100vw;height:100vh;overflow:hidden}
      .thumb-page{position:relative;display:block;overflow:hidden}
      .thumb-frame{position:absolute;top:0;left:0;border:0;transform-origin:0 0;pointer-events:none}`;
    made.document.head.replaceChildren(style);
    opened.current = made;
    setAudience(made);
    made.focus();
  };

  const write = (notes: string) =>
    store.getState().dispatch([{ type: "page.update", params: { pageId: slide, notes } }], {
      label: "Speaker notes",
      coalesceKey: `notes:${slide}`,
    });

  return (
    <ModalOverlay className="present" isOpen onOpenChange={(open) => !open && onClose()}>
      <Modal className="present-modal">
        <RacDialog className="speaker" aria-label="Speaker view">
          <header className="speaker-bar">
            <IconButton
              icon={ArrowLeft}
              label="Previous slide"
              isDisabled={at === 0}
              onPress={() => go(-1)}
            />
            <IconButton
              icon={ArrowRight}
              label="Next slide"
              isDisabled={at >= last}
              onPress={() => go(1)}
            />
            <span role="status">{`Slide ${at + 1} of ${slides.length}`}</span>
            <time className="speaker-time">{clock((now - begun) / 1000)}</time>
            <IconButton
              icon={RotateCcw}
              label="Restart time"
              onPress={() => setBegun(Date.now())}
            />
            <span className="spacer" />
            {blocked ? (
              <span className="field-error" role="alert">
                The window was blocked. Allow pop-ups for Rune.
              </span>
            ) : null}
            <Button
              onPress={() => {
                if (!audience) return show();
                audience.close();
                setAudience(null);
              }}
            >
              <MonitorUp size={15} aria-hidden />
              {audience ? "Close audience window" : "Audience window"}
            </Button>
            <IconButton icon={X} label="Close speaker view" autoFocus onPress={onClose} />
          </header>
          <div className="speaker-now">
            <FrameThumb key={slide} doc={doc} pageId={slide} assetUrl={assetUrl} />
          </div>
          <aside className="speaker-side">
            <div className="speaker-next">
              <span className="field-label">{next ? "Next" : "Last slide"}</span>
              {next ? <FrameThumb key={next} doc={doc} pageId={next} assetUrl={assetUrl} /> : null}
            </div>
            <label className="speaker-notes">
              <span className="field-label">Notes</span>
              <textarea
                key={slide}
                className="input"
                maxLength={20_000}
                defaultValue={doc.pages[slide]?.notes ?? ""}
                onChange={(e) => write(e.target.value)}
              />
            </label>
          </aside>
          {audience
            ? createPortal(
                <FrameThumb key={slide} doc={doc} pageId={slide} assetUrl={assetUrl} />,
                audience.document.body,
              )
            : null}
        </RacDialog>
      </Modal>
    </ModalOverlay>
  );
}
