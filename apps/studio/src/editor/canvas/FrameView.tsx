/** One page (or the edited component) rendered live in its own locked-down iframe. */

import {
  compilePageCss,
  EDITORIAL_PRELUDE,
  FORM_PRELUDE,
  googleFontsHref,
  nodeClass,
  pageDirection,
  usedAxes,
} from "@rune/compiler";
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { reportError } from "../../engine/errors.ts";
import type { AssetUrls } from "../../features/assets/asset-urls.ts";
import { fontSource } from "../../features/fonts.ts";
import { shownDoc } from "../../store/editor-store.ts";
import { useEditor } from "../store-context.tsx";
import { CanvasEnvContext } from "./env.ts";
import { FRAME_SHELL, upsert } from "./frame.ts";
import { NodeView } from "./NodeView.tsx";
import { NodeStyles } from "./node-styles.ts";

// Appended after the compiled CSS so the page grows with its content inside the iframe.
const CANVAS_OVERRIDES = [
  "html{height:auto}",
  "*{touch-action:none}",
  "body{min-height:0;-webkit-user-select:none;user-select:none}",
  "a{cursor:default}",
  "img{-webkit-user-drag:none}",
  "[data-rune-editing]{outline:2px solid #3556d8;outline-offset:2px;cursor:text;-webkit-user-select:text;user-select:text}",
].join("");

export interface FrameHandle {
  iframe: HTMLIFrameElement;
  doc: Document;
}

export interface FrameViewProps {
  pageId: string;
  /** Root node to render: the page's, or a component's. */
  rootId: string;
  component: boolean;
  title: string;
  width: number;
  height: number;
  urls: AssetUrls;
  /** Attaches the editor's listeners to the frame document. */
  bind(doc: Document): () => void;
  onHandle(pageId: string, handle: FrameHandle | null): void;
  /** Content height of a responsive page. */
  onHeight(pageId: string, height: number): void;
  /** Something that affects element boxes changed. */
  onLayout(pageId: string): void;
}

export const FrameView = memo(function FrameView({
  pageId,
  rootId,
  component,
  title,
  width,
  height,
  urls,
  bind,
  onHandle,
  onHeight,
  onLayout,
}: FrameViewProps): ReactNode {
  const dna = useEditor((s) => s.doc.dna);
  const modeGroups = useEditor((s) => s.doc.modeGroups);
  const settings = useEditor((s) => s.doc.settings);
  const page = useEditor((s) => s.doc.pages[pageId]);
  const pageRoot = useEditor((s) => s.doc.nodes[s.doc.pages[pageId]?.rootId ?? ""]);
  const [iframe, setIframe] = useState<HTMLIFrameElement | null>(null);
  const [frameDoc, setFrameDoc] = useState<Document | null>(null);
  // Changes whenever a fresh shell is written so that style and listener effects re-run.
  const [generation, setGeneration] = useState(0);

  // The shell comes as `srcdoc`, because such a document belongs to the service worker of the app:
  // it keeps the fonts for working offline. One written into the empty document at once does not.
  // If the browser ever puts another document there, the shell is written into that.
  useLayoutEffect(() => {
    if (!iframe) return;
    let ready: Document | null = null;
    const ensureShell = () => {
      const next = iframe.contentDocument;
      if (!next) return;
      const ours = () => next.documentElement?.dataset.runeShell === "1";
      if (ready === next && ours()) return;
      if (!ours()) {
        next.open();
        next.write(FRAME_SHELL);
        next.close();
      }
      ready = next;
      // Base styles first; each node appends its own after them.
      upsert(next, "style", "rune-css");
      upsert(next, "style", "rune-canvas");
      setGeneration((g) => g + 1);
      setFrameDoc(next);
    };
    // The first document is the empty one that makes way for the shell.
    if (iframe.contentDocument?.documentElement?.dataset.runeShell === "1") ensureShell();
    iframe.addEventListener("load", ensureShell);
    return () => iframe.removeEventListener("load", ensureShell);
  }, [iframe]);

  const assets = useEditor((s) => s.doc.assets);
  // Tokens, fonts, reset, body defaults and artboard size; node rules are written per element.
  const baseCss = useMemo(() => {
    if (!page || !pageRoot) return "";
    const { artboard: _artboard, ...responsive } = page;
    try {
      return compilePageCss(
        {
          schemaVersion: 1,
          dna,
          modeGroups,
          settings,
          pages: { [pageId]: component ? responsive : page },
          pageOrder: [pageId],
          nodes: { [page.rootId]: { ...pageRoot, children: [] } },
          assets,
        } as unknown as Parameters<typeof compilePageCss>[0],
        pageId,
        { mode: "canvas", assetUrl: (id) => urls.get(id) },
      );
    } catch (error) {
      reportError(error, "Canvas styles");
      return "";
    }
  }, [dna, modeGroups, settings, assets, page, pageRoot, pageId, component, urls]);
  const axes = useEditor((s) => usedAxes(s.doc));
  const fontsHref = useMemo(() => fontSource(googleFontsHref(dna, axes)), [dna, axes]);
  const sizeCss = component ? "body{padding:32px}" : "";
  // The page root is not an element of its own: its class belongs on the body.
  const bodyClass = component || !page ? "" : nodeClass(page.rootId);
  const bodyDir = useEditor((s) =>
    component || !page ? undefined : pageDirection(shownDoc(s), page.rootId),
  );
  const lang = useEditor((s) => s.lang ?? s.doc.meta.lang);

  // biome-ignore lint/correctness/useExhaustiveDependencies: generation re-runs this after the shell is rewritten
  useLayoutEffect(() => {
    if (!frameDoc) return;
    upsert(frameDoc, "style", "rune-css").textContent = [
      baseCss,
      ...EDITORIAL_PRELUDE,
      ...FORM_PRELUDE,
    ].join("\n");
    upsert(frameDoc, "style", "rune-canvas").textContent = CANVAS_OVERRIDES + sizeCss;
    frameDoc.body.className = bodyClass;
    frameDoc.body.dir = bodyDir ?? "";
    // Hyphens, quotes and the shapes of some letters follow the language.
    frameDoc.documentElement.lang = lang;
    const link = upsert(frameDoc, "link", "rune-fonts");
    link.rel = "stylesheet";
    if (fontsHref) link.href = fontsHref;
    else link.removeAttribute("href");
    onLayout(pageId);
  }, [
    frameDoc,
    generation,
    baseCss,
    sizeCss,
    bodyClass,
    bodyDir,
    lang,
    fontsHref,
    pageId,
    onLayout,
  ]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a rewritten shell needs a new registry
  const styles = useMemo(
    () => (frameDoc ? new NodeStyles(frameDoc) : null),
    [frameDoc, generation],
  );
  const env = useMemo(() => (styles ? { urls, styles } : null), [urls, styles]);

  useLayoutEffect(() => {
    if (!iframe || !frameDoc) return;
    onHandle(pageId, { iframe, doc: frameDoc });
    return () => onHandle(pageId, null);
  }, [iframe, frameDoc, pageId, onHandle]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: generation re-binds after a rewrite
  useEffect(() => (frameDoc ? bind(frameDoc) : undefined), [frameDoc, generation, bind]);

  const artboard = !component && Boolean(page?.artboard);
  useEffect(() => {
    if (!frameDoc) return;
    // Measuring resizes the iframe, which would re-trigger the observer in the same frame
    // ("ResizeObserver loop completed…"); defer to the next animation frame instead.
    let raf = 0;
    const measure = () => {
      if (!artboard) {
        onHeight(pageId, Math.max(480, Math.ceil(frameDoc.body.getBoundingClientRect().height)));
      }
      onLayout(pageId);
    };
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    later();
    const ro = new ResizeObserver(later);
    ro.observe(frameDoc.body);
    const fonts = frameDoc.fonts;
    fonts?.addEventListener("loadingdone", later);
    // Images settle their size after they load.
    frameDoc.addEventListener("load", later, true);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      fonts?.removeEventListener("loadingdone", later);
      frameDoc.removeEventListener("load", later, true);
    };
  }, [frameDoc, pageId, artboard, onHeight, onLayout]);

  const attach = useCallback((el: HTMLIFrameElement | null) => setIframe(el), []);
  return (
    <>
      <iframe
        ref={attach}
        title={title}
        className="canvas-frame"
        srcDoc={FRAME_SHELL}
        style={{ width, height }}
      />
      {frameDoc && env
        ? createPortal(
            <CanvasEnvContext.Provider value={env}>
              <NodeView key={`${generation}:${rootId}`} id={rootId} />
            </CanvasEnvContext.Provider>,
            frameDoc.body,
          )
        : null}
    </>
  );
});
