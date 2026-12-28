/** Which packs can be added, what is in them, and which are there. */
import { useRef } from "react";
import type { InstallState } from "../../downloads/installer.ts";
import { Button } from "../../ui/primitives.tsx";
import type { CatalogueEntry } from "./catalogue.ts";
import {
  addPack,
  canDownload,
  type InstalledPack,
  pausePack,
  removePack,
  useLibrary,
} from "./library.ts";
import { PACK_LICENCES, type PackKind } from "./manifest.ts";
import "./packs.css";

const COUNTED: Record<PackKind, [one: string, many: string]> = {
  picture: ["photograph", "photographs"],
  illustration: ["illustration", "illustrations"],
  texture: ["texture", "textures"],
  sound: ["sound", "sounds"],
  model: ["3D model", "3D models"],
  light: ["3D light", "3D lights"],
  font: ["font", "fonts"],
};

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

function describe(contents: Partial<Record<PackKind, number>>) {
  return Object.entries(contents)
    .map(([kind, n]) => `${n} ${COUNTED[kind as PackKind][n === 1 ? 0 : 1]}`)
    .join(", ");
}

function countKinds(pack: InstalledPack) {
  const contents: Partial<Record<PackKind, number>> = {};
  for (const { kind } of pack.manifest.items) contents[kind] = (contents[kind] ?? 0) + 1;
  return contents;
}

function ChooseFile({ entry }: { entry: CatalogueEntry }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <a className="btn" href={entry.url} rel="noreferrer" aria-label={`Download ${entry.name}`}>
        Download
      </a>
      <Button
        aria-label={`Choose the downloaded file of ${entry.name}`}
        onPress={() => input.current?.click()}
      >
        Choose file
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        accept=".runepack"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void addPack(entry, file);
        }}
      />
    </>
  );
}

function Progress({ name, bytes, total }: { name: string; bytes: number; total: number }) {
  return <progress aria-label={`Progress of ${name}`} value={bytes} max={total} />;
}

function Offer({
  entry,
  state,
  older,
}: {
  entry: CatalogueEntry;
  state: InstallState;
  older: boolean;
}) {
  const { name, sha256, bytes: total } = entry;
  const begin = (label: string) =>
    canDownload ? (
      <Button
        variant={label === "Resume" ? "default" : "primary"}
        aria-label={`${label} ${name}`}
        onPress={() => void addPack(entry)}
      >
        {label}
      </Button>
    ) : (
      <ChooseFile entry={entry} />
    );
  switch (state.at) {
    case "absent":
      return begin(older ? "Update" : "Add");
    case "loading":
      return (
        <>
          <Progress name={name} bytes={state.bytes} total={total} />
          <span className="pack-amount">
            {Math.floor(state.bytes / 1e6)} of {mb(total)}
          </span>
          <Button aria-label={`Pause ${name}`} onPress={() => pausePack(sha256)}>
            Pause
          </Button>
        </>
      );
    case "checking":
      return (
        <>
          <Progress name={name} bytes={state.share} total={1} />
          <span className="pack-amount">Checking…</span>
        </>
      );
    case "paused":
      return (
        <>
          {state.bytes > 0 ? (
            <span className="pack-amount">
              {Math.floor(state.bytes / 1e6)} of {mb(total)}
            </span>
          ) : null}
          {begin(state.bytes > 0 ? "Resume" : "Try again")}
          {state.bytes > 0 ? (
            <Button aria-label={`Cancel ${name}`} onPress={() => void removePack(sha256)}>
              Cancel
            </Button>
          ) : null}
        </>
      );
    case "ready":
      return (
        <Button aria-label={`Remove ${name}`} onPress={() => void removePack(sha256)}>
          Remove
        </Button>
      );
  }
}

export default function PacksView() {
  const { offered, installed, states } = useLibrary();
  // Installed before and no longer on offer: still there, and can be removed.
  const others = installed.filter((p) => !offered.some((o) => o.id === p.manifest.id));
  return (
    <div className="stock-main">
      <ul className="packs" aria-label="Packs">
        {offered.map((entry) => {
          const state = states.get(entry.sha256) ?? { at: "absent" };
          const older = installed.some(
            (p) => p.manifest.id === entry.id && p.sha256 !== entry.sha256,
          );
          const pictures = entry.examples.filter((e) => e.picture);
          return (
            <li key={entry.id} className="pack">
              <div className="pack-examples" aria-hidden>
                {pictures.length > 0
                  ? pictures.map((e) => (
                      <img key={e.picture} src={`/packs/${e.picture}`} alt="" loading="lazy" />
                    ))
                  : entry.examples.map((e) => <span key={e.name}>{e.name}</span>)}
              </div>
              <div className="pack-about">
                <h3>{entry.name}</h3>
                <p>
                  {describe(entry.contents)} · {mb(entry.bytes)}
                </p>
                <p>
                  {entry.licences.map((l) => PACK_LICENCES[l]).join(", ")} ·{" "}
                  {entry.sources.join(", ")}
                </p>
                {state.at === "paused" && state.problem ? (
                  <p role="alert" className="pack-problem">
                    {state.problem}
                  </p>
                ) : null}
              </div>
              <div className="pack-actions">
                <Offer entry={entry} state={state} older={older} />
              </div>
            </li>
          );
        })}
        {others.map((pack) => (
          <li key={pack.sha256} className="pack">
            <div className="pack-about">
              <h3>{pack.manifest.name}</h3>
              <p>
                {describe(countKinds(pack))} · {mb(pack.bytes)}
              </p>
            </div>
            <div className="pack-actions">
              <Button
                aria-label={`Remove ${pack.manifest.name}`}
                onPress={() => void removePack(pack.sha256)}
              >
                Remove
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
