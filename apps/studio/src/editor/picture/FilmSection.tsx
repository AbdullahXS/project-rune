/** In the inspector: the film a picture plays on a website, and the picture that stands for it. */
import type { Operation, RuneNode, VideoAsset } from "@rune/document";
import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useFileUrl } from "../../assets/AssetPreview.tsx";
import { sizeText } from "../../assets/kinds.ts";
import { reportError } from "../../engine/errors.ts";
import { shownPicture } from "../../features/assets/film-still.ts";
import { importMedia } from "../../features/assets/media-import.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { IconAction, Line, PanelSection } from "../controls/index.tsx";
import { SelectInput } from "../dna/inputs.tsx";
import { SwitchRow } from "../inspector/words.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { newFilm, startsBy, withFilm } from "./film-model.ts";
import "./picture.css";

type ImageNode = Extract<RuneNode, { type: "image" }>;

export default function FilmSection({ node }: { node: RuneNode }) {
  return node.type === "image" ? <Fields key={node.id} node={node} /> : null;
}

function Fields({ node }: { node: ImageNode }) {
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { film } = node.props;
  const asset = film && assets[film.assetId];
  const films = Object.values(assets).filter((a): a is VideoAsset => a.kind === "video");

  const set = (props: Record<string, unknown>, label: string, more: Operation[] = []) => {
    setProblem(null);
    run(store, [...more, { type: "node.updateProps", params: { nodeId: node.id, props } }], label);
  };
  const work = async (what: () => Promise<string | null>) => {
    setBusy(true);
    setProblem(await what().catch((e: unknown) => reportError(e, "film on a page").message));
    setBusy(false);
  };
  const play = (id: string, more: Operation[] = []) =>
    set({ film: film ? withFilm(film, { assetId: id }) : newFilm(id) }, "Film", more);
  const upload = () =>
    work(async () => {
      const file = await getPlatform().files.open(["video/mp4", "video/webm", ".mp4", ".webm"]);
      if (!file) return null;
      const made = await importMedia(file);
      if (!made.ok) return made.message;
      if (made.asset.kind !== "video") return `${file.name}: has no picture.`;
      play(made.asset.id, [{ type: "asset.add", params: { asset: made.asset } }]);
      return null;
    });

  return (
    <PanelSection id="film" title="Film" startOpen={Boolean(film)}>
      <Line label="Plays">
        <SelectInput
          label="Film"
          value={film?.assetId ?? ""}
          options={[
            { value: "", label: "No film" },
            ...films.map((a) => ({ value: a.id, label: a.name })),
          ]}
          onChange={(id) => (id ? play(id) : set({ film: undefined }, "Remove film"))}
        />
        <IconAction label="Upload film" icon={Upload} onPress={() => void upload()} />
      </Line>
      {film && asset?.kind === "video" ? (
        <>
          <Player
            asset={asset}
            busy={busy}
            onPicture={(video) =>
              work(async () => {
                const made = await shownPicture(video, asset.name);
                if (!made.ok) return made.message;
                set({ assetId: made.asset.id }, "Picture of the film", [
                  { type: "asset.add", params: { asset: made.asset } },
                ]);
                return null;
              })
            }
          />
          <Line label="Starts">
            <Segmented
              label="Starts"
              value={startsBy(film)}
              options={[
                { id: "itself", label: "By itself" },
                { id: "pressed", label: "When pressed" },
              ]}
              onChange={(starts) => set({ film: withFilm(film, { starts }) }, "Start of the film")}
            />
          </Line>
          <SwitchRow
            label="Repeat"
            isOn={film.loop ?? false}
            onChange={(loop) => set({ film: withFilm(film, { loop }) }, "Repeat film")}
          />
          {film.autoplay ? (
            <SwitchRow
              label="Pause button"
              isOn={film.controls ?? false}
              onChange={(controls) => set({ film: withFilm(film, { controls }) }, "Pause button")}
            />
          ) : null}
        </>
      ) : null}
      {problem ? (
        <p className="ct-error" role="alert">
          {problem}
        </p>
      ) : null}
    </PanelSection>
  );
}

function Player({
  asset,
  busy,
  onPicture,
}: {
  asset: VideoAsset;
  busy: boolean;
  onPicture: (video: HTMLVideoElement) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const url = useFileUrl(asset.storage.sha256);
  const [ready, setReady] = useState(false);
  if (url === "missing") return <p className="ct-error">The film is not on this device.</p>;
  return (
    <>
      {/* biome-ignore lint/a11y/useMediaCaption: a file of one's own, as it is */}
      <video
        ref={video}
        className="picture-film"
        aria-label={asset.name}
        src={url ?? undefined}
        controls
        playsInline
        onLoadedData={() => setReady(true)}
      />
      <div className="picture-film-foot">
        <Button
          isDisabled={!ready || busy}
          onPress={() => video.current && onPicture(video.current)}
        >
          Use this moment as the picture
        </Button>
        <span className="picture-size">{sizeText(asset.storage.bytes)}</span>
      </div>
    </>
  );
}
