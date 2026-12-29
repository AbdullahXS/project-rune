import type { Composition, RuneDocument } from "@rune/document";
import { sourceTime } from "@rune/motion";
import { Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getPlatform } from "../../platform/index.ts";
import { IconButton } from "../../ui/primitives.tsx";
import { useComposition, useSession, useView } from "../context.tsx";
import { NumberField } from "../ValueFields.tsx";
import { type Camera, cameras, cutAt, isHeard, zeroOf } from "./multicam.ts";
import { hearCamera, moveCamera, stopSync, switchCamera } from "./multicam-actions.ts";
import "./film.css";

/** Seconds a picture may run beside the playhead before it is moved back to it. */
const SLACK = 0.25;

function useFile(sha: string | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!sha) return;
    let made: string | null = null;
    let gone = false;
    void getPlatform()
      .blobs.getFile(sha)
      .then((file) => {
        if (!file || gone) return;
        made = URL.createObjectURL(file);
        setUrl(made);
      });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [sha]);
  return url;
}

/** One camera's own picture at the playhead, played by the browser's player. */
function Picture({ doc, camera }: { doc: RuneDocument; camera: Camera }) {
  const asset = doc.assets[camera.props.assetId];
  const url = useFile(asset?.kind === "video" ? asset.storage.sha256 : undefined);
  const time = useView((s) => s.time);
  const playing = useView((s) => s.playing);
  const video = useRef<HTMLVideoElement>(null);
  const inside = time >= camera.start && time < camera.end;
  const want = Math.max(0, sourceTime(camera, time));
  useEffect(() => {
    const el = video.current;
    if (!el || !url) return;
    if (playing && inside) {
      if (Math.abs(el.currentTime - want) > SLACK) el.currentTime = want;
      if (el.paused) void el.play()?.catch(() => {});
    } else {
      el.pause();
      if (inside && !el.seeking && Math.abs(el.currentTime - want) > 0.01) el.currentTime = want;
    }
  }, [url, playing, inside, want]);
  return (
    <video
      ref={video}
      src={url}
      muted
      playsInline
      preload="auto"
      data-empty={inside ? undefined : ""}
    />
  );
}

function Tile({
  doc,
  comp,
  camera,
  first,
}: {
  doc: RuneDocument;
  comp: Composition;
  camera: Camera;
  first: Camera;
}) {
  const session = useSession();
  const angle = camera.props.angle as number;
  const shown = useView((s) => cutAt(comp, s.time)?.props.angle === angle);
  const offset = Math.round((zeroOf(camera) - zeroOf(first)) * 1000) / 1000;
  return (
    <li className="angle">
      <button
        type="button"
        className="angle-picture"
        aria-label={`Camera ${angle}`}
        aria-pressed={shown}
        title={`Cut to camera ${angle} (${angle}; Shift changes the whole clip)`}
        onClick={(e) => switchCamera(session, angle, e.shiftKey)}
      >
        <Picture doc={doc} camera={camera} />
        <span className="angle-number">{angle}</span>
      </button>
      <div className="angle-line">
        <IconButton
          icon={isHeard(camera) ? Volume2 : VolumeX}
          label={`Sound of camera ${angle}`}
          aria-pressed={isHeard(camera)}
          onPress={() => hearCamera(session, angle)}
        />
        {camera === first ? (
          <span className="angle-name">{camera.name}</span>
        ) : (
          <NumberField
            label={`Offset of camera ${angle}`}
            value={offset}
            min={-36000}
            max={36000}
            unit="s"
            step={1 / comp.fps}
            onValue={(v) => moveCamera(session, angle, v - offset)}
          />
        )}
      </div>
    </li>
  );
}

/** Every camera side by side; a click or its number cuts to it. */
export function AnglesView() {
  const session = useSession();
  const { doc, comp } = useComposition();
  const syncing = useView((s) => s.syncing);
  const open = useView((s) => s.angles);
  useEffect(() => () => stopSync(session), [session]);
  const all = cameras(comp);
  if (syncing !== null) {
    return (
      <div className="angles angles-wait" role="status">
        <span>Aligning {Math.round(syncing * 100)}%</span>
        <button type="button" className="btn" onClick={() => stopSync(session)}>
          Stop
        </button>
      </div>
    );
  }
  const [first] = all;
  if (!open || !first) return null;
  return (
    <section className="angles" aria-label="Cameras">
      <ul>
        {all.map((camera) => (
          <Tile key={camera.id} doc={doc} comp={comp} camera={camera} first={first} />
        ))}
      </ul>
      <IconButton
        icon={X}
        label="Close cameras"
        onPress={() => session.view.getState().set({ angles: false })}
      />
    </section>
  );
}
