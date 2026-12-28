/** Click through the project at device size: links between frames work, nothing is edited. */
import { freshState, interactionData, startInteractions } from "@rune/compiler";
import { ArrowLeft, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal, ModalOverlay, Dialog as RacDialog } from "react-aria-components";
import { useAssetUrls } from "../features/assets/asset-urls.ts";
import { frameSize, previewHtml } from "../features/projects/doc-html.ts";
import { IconButton } from "../ui/primitives.tsx";
import { pageForHref } from "./frames/links.ts";
import { useEditor, useEditorStore } from "./store-context.tsx";

export function Present({ start, onClose }: { start: string; onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const urls = useAssetUrls(doc.assets);
  const [history, setHistory] = useState([start]);
  const pageId = history.at(-1) ?? start;
  // Variables and modes keep their values from page to page until a restart.
  const state = useRef(freshState(doc));
  const [run, setRun] = useState(0);
  const size = frameSize(doc, pageId);
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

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

  const back = () => setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h));

  const follow = (inside: Document, href: string) => {
    if (href.startsWith("#")) {
      inside.getElementById(href.slice(1))?.scrollIntoView();
      return;
    }
    const next = pageForHref(store.getState().doc, href);
    if (next) setHistory((h) => (h.at(-1) === next ? h : [...h, next]));
  };

  /** Page scripts never run here; this window follows links and interactions itself. */
  const bind = (frame: HTMLIFrameElement) => {
    const inside = frame.contentDocument;
    if (!inside) return;
    startInteractions(inside, interactionData(doc), {
      state: state.current,
      go: (href) => follow(inside, href),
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
  };

  const restart = () => {
    state.current = freshState(doc);
    setRun((n) => n + 1);
    setHistory([start]);
  };

  const html = useMemo(() => previewHtml(doc, pageId, (id) => urls.get(id)), [doc, pageId, urls]);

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
            <IconButton icon={X} label="Close preview" autoFocus onPress={onClose} />
          </header>
          <div className="present-stage" ref={stage}>
            <div style={{ width: size.width * scale, height: size.height * scale }}>
              <iframe
                key={`${run}:${pageId}`}
                title="Preview screen"
                sandbox="allow-same-origin"
                srcDoc={html}
                width={size.width}
                height={size.height}
                style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}
                onLoad={(e) => bind(e.currentTarget)}
              />
            </div>
          </div>
        </RacDialog>
      </Modal>
    </ModalOverlay>
  );
}
