/**
 * Every page of a snapshot, with comment pins. Pins are buttons; placing one works by pointer,
 * touch or keyboard (arrows move the marker, Enter places it). The comment list beside the viewer
 * is the same information without positions.
 */
import { outputPages, type RuneDocument } from "@rune/document";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { pageSize, reviewHtml } from "./page-html.ts";
import "./viewer.css";

export interface Spot {
  page_id: string;
  node_id: string | null;
  /** Percent of the page's width and height. */
  x: number;
  y: number;
}

export interface Pin {
  id: string;
  label: number;
  page_id: string | null;
  x: number | null;
  y: number | null;
  resolved: boolean;
}

const clamp = (n: number) => Math.round(Math.min(100, Math.max(0, n)) * 100) / 100;

export function DesignViewer({
  doc,
  assetUrl,
  pins = [],
  activeId = null,
  onSelect,
  onPlace,
  draft = null,
  label = "Design",
}: {
  doc: RuneDocument;
  assetUrl: (assetId: string) => string | undefined;
  pins?: Pin[];
  activeId?: string | null;
  onSelect?: (id: string) => void;
  onPlace?: ((spot: Spot) => void) | undefined;
  draft?: Spot | null;
  label?: string;
}) {
  const [pageId, setPageId] = useState(outputPages(doc)[0] as string);
  const current = doc.pages[pageId] ? pageId : (outputPages(doc)[0] as string);
  const [placing, setPlacing] = useState(false);
  const [marker, setMarker] = useState({ x: 50, y: 50 });
  const [full, setFull] = useState(false);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(pageSize(doc, current).height);
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const layer = useRef<HTMLButtonElement>(null);
  const size = pageSize(doc, current);
  const html = useMemo(() => reviewHtml(doc, current, assetUrl), [doc, current, assetUrl]);
  const scale = full ? 1 : Math.min(1, width / size.width) || 0.25;

  // A pin chosen in the list brings its page forward.
  const active = pins.find((p) => p.id === activeId);
  const activePage = active?.page_id;
  useEffect(() => {
    if (activePage) setPageId(activePage);
  }, [activePage]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => setHeight(size.height), [size.height]);
  const measure = () => {
    if (doc.pages[current]?.artboard) return;
    const tall = frame.current?.contentDocument?.body.scrollHeight;
    if (tall) setHeight(Math.max(200, tall));
  };

  useEffect(() => {
    if (placing) layer.current?.focus();
  }, [placing]);

  const place = (x: number, y: number) => {
    const hit = frame.current?.contentDocument
      ?.elementFromPoint((x / 100) * size.width, (y / 100) * height)
      ?.closest("[data-rune-id]");
    setPlacing(false);
    onPlace?.({
      page_id: current,
      node_id: hit?.getAttribute("data-rune-id") ?? null,
      x: clamp(x),
      y: clamp(y),
    });
  };

  const onKey = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const by = move[e.key];
    if (by) {
      e.preventDefault();
      setMarker((m) => ({ x: clamp(m.x + by[0]), y: clamp(m.y + by[1]) }));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      place(marker.x, marker.y);
    } else if (e.key === "Escape") {
      setPlacing(false);
    }
  };

  const here = pins.filter((p) => p.page_id === current && p.x !== null && p.y !== null);

  return (
    <section className="dv" aria-label={label}>
      <div className="dv-bar">
        {outputPages(doc).length > 1 ? (
          <nav className="dv-pages" aria-label={`${label}: pages`}>
            {outputPages(doc).map((id) => (
              <button
                type="button"
                key={id}
                aria-current={id === current ? "page" : undefined}
                onClick={() => setPageId(id)}
              >
                {doc.pages[id]?.name}
              </button>
            ))}
          </nav>
        ) : (
          <span className="dv-name">{doc.pages[current]?.name}</span>
        )}
        <span className="dv-tools">
          {width < size.width ? (
            <button type="button" aria-pressed={full} onClick={() => setFull(!full)}>
              Actual size
            </button>
          ) : null}
          {onPlace ? (
            <button
              type="button"
              aria-pressed={placing}
              onClick={() => {
                setMarker({ x: 50, y: 50 });
                setPlacing(!placing);
              }}
            >
              Pin a comment
            </button>
          ) : null}
        </span>
      </div>
      {placing ? (
        <p className="dv-hint" role="status">
          Click or tap the spot. With a keyboard, move the marker with the arrow keys and press
          Enter.
        </p>
      ) : null}
      <div className="dv-scroll" ref={box}>
        <div className="dv-page" style={{ width: size.width * scale, height: height * scale }}>
          <iframe
            ref={frame}
            title={`${label}: ${doc.pages[current]?.name}`}
            tabIndex={-1}
            // Same origin so the parent can see what is under a pin; scripts stay off.
            sandbox="allow-same-origin"
            srcDoc={html}
            onLoad={measure}
            style={{ width: size.width, height, transform: `scale(${scale})` }}
          />
          {placing ? (
            <button
              type="button"
              ref={layer}
              className="dv-layer"
              aria-label="Choose where the comment goes"
              onKeyDown={onKey}
              onClick={(e) => {
                if (e.detail === 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                place(
                  ((e.clientX - rect.left) / rect.width) * 100,
                  ((e.clientY - rect.top) / rect.height) * 100,
                );
              }}
            >
              <span
                className="dv-pin dv-marker"
                style={{ left: `${marker.x}%`, top: `${marker.y}%` }}
              >
                +
              </span>
            </button>
          ) : null}
          {here.map((p) => (
            <button
              type="button"
              key={p.id}
              className="dv-pin"
              data-resolved={p.resolved || undefined}
              data-active={p.id === activeId || undefined}
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
              aria-label={`Comment ${p.label}${p.resolved ? ", resolved" : ""}`}
              onClick={() => onSelect?.(p.id)}
            >
              {p.label}
            </button>
          ))}
          {draft && draft.page_id === current ? (
            <span className="dv-pin dv-marker" style={{ left: `${draft.x}%`, top: `${draft.y}%` }}>
              +
            </span>
          ) : null}
        </div>
      </div>
    </section>
  );
}
