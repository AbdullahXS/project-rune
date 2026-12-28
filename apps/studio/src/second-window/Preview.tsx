/** The whole page or film, as large as the second window allows, in step with every change. */
import { useEffect, useMemo, useRef, useState } from "react";
import { watchFrames } from "../composition/film/scope-feed.ts";
import { useEditor } from "../editor/store-context.tsx";
import { useAssetUrls } from "../features/assets/asset-urls.ts";
import { frameSize, previewHtml } from "../features/projects/doc-html.ts";

/** A copy of each picture the stage draws. */
function Film() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(
    () =>
      watchFrames((from) => {
        const to = canvas.current;
        if (!to) return;
        if (to.width !== from.width) to.width = from.width;
        if (to.height !== from.height) to.height = from.height;
        const ctx = to.getContext("2d");
        ctx?.clearRect(0, 0, to.width, to.height);
        ctx?.drawImage(from, 0, 0);
      }),
    [],
  );
  return <canvas ref={canvas} className="aside-film" role="img" aria-label="Film preview" />;
}

function Page() {
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const urls = useAssetUrls(doc.assets);
  const size = frameSize(doc, pageId);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const html = useMemo(() => previewHtml(doc, pageId, (id) => urls.get(id)), [doc, pageId, urls]);
  const latest = useRef(html);
  latest.current = html;
  // The first picture; later ones are put into it.
  const [first] = useState(html);

  useEffect(() => {
    const el = stage.current;
    const view = el?.ownerDocument.defaultView;
    if (!el || !view) return;
    const watch = new view.ResizeObserver(() =>
      setRoom({ width: el.clientWidth, height: el.clientHeight }),
    );
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  /** Changes the loaded page in place, so it neither flashes nor loses its scroll position. */
  const show = () => {
    const inside = frame.current?.contentDocument;
    if (!inside?.body) return;
    const next = new DOMParser().parseFromString(latest.current, "text/html");
    const styles = [...inside.querySelectorAll("style")];
    next.querySelectorAll("style").forEach((style, i) => {
      const old = styles[i];
      if (!old) inside.head.append(inside.importNode(style, true));
      else if (old.textContent !== style.textContent) old.textContent = style.textContent;
    });
    inside.body.className = next.body.className;
    inside.body.replaceChildren(
      ...[...next.body.childNodes].map((n) => inside.importNode(n, true)),
    );
    // A preview to look at: links would leave it.
    inside.onclick = (e) => e.preventDefault();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: every new html is shown
  useEffect(show, [html]);

  const fixed = Boolean(doc.pages[pageId]?.artboard);
  const scale = Math.min(1, room.width / size.width, fixed ? room.height / size.height : 1) || 1;
  const height = fixed ? size.height : Math.max(1, room.height / scale);
  return (
    <div className="aside-stage" ref={stage}>
      <div style={{ width: size.width * scale, height: height * scale }}>
        <iframe
          ref={frame}
          title="Full preview"
          sandbox="allow-same-origin"
          srcDoc={first}
          width={size.width}
          height={height}
          style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}
          onLoad={show}
        />
      </div>
    </div>
  );
}

export function Preview() {
  const film = useEditor((s) => Boolean(s.compositionId));
  return (
    <section className="aside-preview-body" aria-label="Preview">
      {film ? <Film /> : <Page />}
    </section>
  );
}
