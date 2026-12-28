import type { Composition, LayerOf, RuneDocument } from "@rune/document";
import { useEffect, useRef, useState } from "react";
import { useSession, useView } from "../context.tsx";
import { Line, Section, Select, Toggle } from "../inspector/parts.tsx";
import { type Follower, runTrack, type TrackRun } from "./track.ts";

/** Follows a point of the footage and gives its path to a layer. */
export function TrackSection({
  doc,
  comp,
  layer,
}: {
  doc: RuneDocument;
  comp: Composition;
  layer: LayerOf<"video">;
}) {
  const session = useSession();
  const mark = useView((s) => s.track);
  const [follower, setFollower] = useState("null");
  const [turn, setTurn] = useState(false);
  const [share, setShare] = useState<number | null>(null);
  const run = useRef<TrackRun | null>(null);
  const asset = doc.assets[layer.props.assetId];
  // biome-ignore lint/correctness/useExhaustiveDependencies: another layer means another point
  useEffect(
    () => () => {
      run.current?.stop();
      session.view.getState().set({ track: null });
    },
    [session, layer.id],
  );
  if (asset?.kind !== "video") return null;
  const { width, height } = asset.storage;
  const others = Object.values(comp.layers).filter(
    (l) => l.id !== layer.id && l.type !== "audio" && l.type !== "adjustment" && !l.locked,
  );
  const known = follower === "null" || follower === "steady" || comp.layers[follower];
  const chosen = known ? follower : "null";
  const start = () => {
    if (!mark) return;
    const to: Follower = chosen === "null" || chosen === "steady" ? chosen : { layerId: chosen };
    setShare(0);
    const mine = runTrack(session, mark, to, turn, setShare);
    run.current = mine;
    void mine.done.then((problem) => {
      if (run.current !== mine) return;
      run.current = null;
      setShare(null);
      if (problem) session.view.getState().set({ notice: problem });
    });
  };
  const stop = () => {
    run.current?.stop();
    run.current = null;
    setShare(null);
  };
  return (
    <Section label="Tracking" title="Tracking">
      <Line label="Point">
        <button
          type="button"
          className="btn"
          aria-pressed={Boolean(mark)}
          disabled={Boolean(layer.locked) || share !== null}
          onClick={() =>
            session.view.getState().set({
              track: mark
                ? null
                : {
                    layerId: layer.id,
                    at: [0, 0],
                    radius: Math.max(8, Math.round(Math.min(width, height) / 40)),
                  },
            })
          }
        >
          {mark ? "Cancel" : "Pick a point"}
        </button>
      </Line>
      {mark ? (
        <>
          <Select
            label="Moves"
            value={chosen}
            options={[
              ["null", "A new null"],
              ["steady", "The footage, held steady"],
              ...others.map((l) => [l.id, l.name] as const),
            ]}
            onChange={setFollower}
            disabled={share !== null}
          />
          {chosen === "steady" ? null : (
            <Line label="Size, turn">
              <Toggle label="Size and rotation too" value={turn} onChange={setTurn} />
            </Line>
          )}
          <Line label={share === null ? "" : `${Math.round(share * 100)}%`}>
            <button type="button" className="btn" onClick={share === null ? start : stop}>
              {share === null ? "Track" : "Stop"}
            </button>
          </Line>
        </>
      ) : null}
    </Section>
  );
}
