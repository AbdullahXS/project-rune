/** The shape builder: which areas there are, which are chosen, and what is made of them. */
import type { VectorAsset } from "@rune/document";
import type { Region } from "@rune/graphics/regions";
import { useEffect, useRef, useState } from "react";
import { childrenOf } from "./model.ts";

type Module = typeof import("@rune/graphics/regions");

export interface Builder {
  regions: Region[];
  chosen: number[];
  /** Areas the pointer is being dragged across, and whether they will be taken away. */
  swept: { list: number[]; remove: boolean } | null;
  setChosen(list: number[]): void;
  sweep(next: { list: number[]; remove: boolean } | null): void;
  build(mode: "unite" | "remove", list?: readonly number[]): void;
}

export function useBuild({
  on,
  asset,
  scopeId,
  selected,
  commit,
  onPick,
  onNotice,
}: {
  on: boolean;
  asset: VectorAsset | undefined;
  scopeId: string | null;
  selected: readonly string[];
  commit: (next: VectorAsset, label: string) => void;
  onPick: (ids: string[]) => void;
  onNotice: (text: string | null) => void;
}): Builder {
  const [found, setFound] = useState<{
    asset: VectorAsset;
    ids: string[];
    regions: Region[];
  } | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const [swept, sweep] = useState<Builder["swept"]>(null);
  const module = useRef<Module | null>(null);
  // With one shape or none selected, everything that is there takes part.
  const ids = !asset
    ? []
    : (selected.length > 1 ? selected : childrenOf(asset, scopeId)).filter(
        (id) => !asset.nodes[id]?.hidden,
      );
  const key = ids.join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the ids
  useEffect(() => {
    setChosen([]);
    sweep(null);
    if (!on || !asset) return setFound(null);
    let stale = false;
    void (async () => {
      module.current ??= await import("@rune/graphics/regions");
      if (stale) return;
      const result = module.current.regionsOf(asset, ids);
      onNotice(result.ok ? null : result.reason);
      setFound(result.ok ? { asset, ids, regions: result.regions } : null);
    })();
    return () => {
      stale = true;
    };
  }, [on, asset, key]);

  const regions = found && found.asset === asset ? found.regions : [];
  return {
    regions,
    chosen,
    swept,
    setChosen,
    sweep,
    build(mode, list = chosen) {
      sweep(null);
      if (!module.current || !found || found.asset !== asset) return;
      const made = module.current.buildFrom(
        found.asset,
        found.ids,
        list.flatMap((i) => found.regions[i] ?? []),
        mode,
      );
      if (!made.ok) return onNotice(made.reason);
      commit(made.asset, mode === "unite" ? "Unite areas" : "Remove area");
      onPick(made.ids);
    },
  };
}
