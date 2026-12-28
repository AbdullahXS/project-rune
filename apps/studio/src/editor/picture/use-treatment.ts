/** Corrections and looks of one placed picture: quick previews while dragging, one step after. */
import type { ImageAsset, Operation, PictureAdjust, RuneNode } from "@rune/document";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorStore } from "../../store/editor-store.ts";
import { develop, keep, maskOf, showOps, sourceOf } from "./develop.ts";
import { showDocument, showOnPage } from "./on-page.ts";
import { type Look, type Treatment, tidyAdjust } from "./picture-model.ts";

type ImageNode = Extract<RuneNode, { type: "image" }>;
const PREVIEW = 1000;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

export function useTreatment(store: EditorStore, node: ImageNode, asset: ImageAsset) {
  const assets = store.getState().doc.assets;
  const { source, adjust } = sourceOf(assets, asset);
  const filter = node.style.base.filter;
  const [draft, setDraft] = useState<Treatment | null>(null);
  const [liveUrl, setLiveUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const now: Treatment = draft ?? { filter, adjust };

  const latest = useRef({ node, source, asset });
  latest.current = { node, source, asset };
  // Counts wishes; an answer to an older one is dropped.
  const wish = useRef(0);
  const drawing = useRef(false);
  const next = useRef<PictureAdjust | null>(null);
  const url = useRef<string | null>(null);

  const show = useCallback((blob: Blob | null) => {
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = blob ? URL.createObjectURL(blob) : null;
    setLiveUrl(url.current);
  }, []);

  // A picture that is left while something is still being drawn shows its real state again.
  useEffect(() => {
    const id = node.id;
    return () => {
      wish.current++;
      next.current = null;
      showDocument(id);
      show(null);
      setDraft(null);
      setBusy(false);
      setProblem(null);
    };
  }, [node.id, show]);

  /** While dragging: a small version, always the newest wish, never more than one at a time. */
  const preview = (treatment: Treatment) => {
    setDraft(treatment);
    showOnPage(node.id, null, treatment.filter ?? null);
    next.current = treatment.adjust;
    if (drawing.current) return;
    drawing.current = true;
    void (async () => {
      while (next.current) {
        const wanted = next.current;
        next.current = null;
        const mine = wish.current;
        try {
          const made = await develop(latest.current.source.storage, tidyAdjust(wanted), {
            max: PREVIEW,
            mask: maskOf(store.getState().doc.assets, wanted),
            quality: 0.8,
          });
          if (mine !== wish.current) continue;
          show(made.blob);
          showOnPage(latest.current.node.id, url.current);
        } catch {
          // The full version reports what went wrong.
        }
      }
      drawing.current = false;
    })();
  };

  /** Keeps a treatment: the full-size picture is made first, then everything changes at once. */
  const commit = async (
    treatment: Treatment,
    label: string,
    options: {
      part?: string;
      source?: ImageAsset;
      /** A new mask that `treatment` names. */
      mask?: ImageAsset;
      more?: Operation[];
    } = {},
  ): Promise<void> => {
    const mine = ++wish.current;
    next.current = null;
    setProblem(null);
    const start = store.getState().doc;
    const base = options.source ?? source;
    const wanted = tidyAdjust(treatment.adjust);
    const remake = options.source !== undefined || !same(wanted, adjust);
    const finish = (changed: boolean) => {
      setDraft(null);
      setBusy(false);
      showDocument(node.id, changed);
      show(null);
    };
    let storage: ImageAsset["storage"] | null = null;
    if (remake && Object.keys(wanted).length > 0) {
      setDraft(treatment);
      setBusy(true);
      try {
        const mask = options.mask?.storage ?? maskOf(start.assets, wanted);
        storage = await keep(await develop(base.storage, wanted, { mask }));
      } catch {
        if (mine === wish.current) {
          finish(false);
          setProblem("This picture could not be changed.");
        }
        return;
      }
      if (mine !== wish.current) return;
    }
    const { doc, dispatch } = store.getState();
    const current = doc.nodes[node.id];
    // Undone, replaced or deleted in the meantime: what was made no longer fits.
    const before = start.nodes[node.id];
    if (
      current?.type !== "image" ||
      before?.type !== "image" ||
      current.props.assetId !== before.props.assetId ||
      doc.assets[asset.id] !== start.assets[asset.id]
    ) {
      return finish(true);
    }
    const ops: Operation[] = [
      ...(options.more ?? []),
      ...(options.mask
        ? [{ type: "asset.add", params: { asset: options.mask } } as Operation]
        : []),
      ...(remake ? showOps(doc, current, base, wanted, storage) : []),
    ];
    if (!same(treatment.filter, filter)) {
      ops.push({
        type: "node.updateStyle",
        params: {
          nodeId: node.id,
          target: "base",
          set: treatment.filter ? { filter: treatment.filter } : {},
          unset: treatment.filter ? [] : ["filter"],
        },
      } as Operation);
    }
    if (ops.length === 0) return finish(false);
    const r = dispatch(ops, {
      label,
      ...(options.part && { coalesceKey: `picture:${node.id}:${options.part}` }),
    });
    if (!r.ok) setProblem(r.error.message);
    // Only a new file is set by the page itself.
    finish(r.ok && remake);
  };

  return { now, source, adjust, preview, commit, busy, problem, liveUrl, dragging: draft !== null };
}

/** Small copies of the person's own picture, one for each look. */
export function useLookPictures(
  source: ImageAsset,
  looks: readonly Look[],
  cut: Pick<PictureAdjust, "cutout" | "mask">,
  mask: ImageAsset["storage"] | undefined,
): ReadonlyMap<string, string> {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const key = JSON.stringify([
    source.storage.sha256,
    cut,
    mask?.sha256,
    looks.map((l) => l.adjust ?? 0),
  ]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names everything that counts
  const wanted = useMemo(() => ({ source, looks, cut, mask }), [key]);
  useEffect(() => {
    let stopped = false;
    const made = new Map<string, string>();
    void (async () => {
      for (const look of wanted.looks) {
        const adjust = { ...look.adjust, ...wanted.cut };
        const shared = JSON.stringify(adjust);
        let url = made.get(shared);
        if (!url) {
          const { blob } = await develop(wanted.source.storage, adjust, {
            max: 200,
            quality: 0.8,
            mask: wanted.mask,
          });
          if (stopped) return;
          url = URL.createObjectURL(blob);
          made.set(shared, url);
        }
        setUrls((old) => new Map(old).set(look.id, url));
      }
    })().catch(() => {});
    return () => {
      stopped = true;
      for (const url of made.values()) URL.revokeObjectURL(url);
    };
  }, [wanted]);
  return urls;
}
