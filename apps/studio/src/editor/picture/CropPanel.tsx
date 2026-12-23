/** Crop, ratio and level of a placed picture. */
import { type PictureGeometry, pictureGeometry } from "@rune/compiler";
import type { ImageAsset, RuneNode, StyleProps } from "@rune/document";
import { ArrowLeftRight } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { Amount } from "../vector/Amount.tsx";
import { CropFrame } from "./CropFrame.tsx";
import { type Crop, cropTo, isWhole, setCrop, WHOLE } from "./picture-model.ts";

const FIELDS = [
  ["x", "Left"],
  ["y", "Top"],
  ["width", "Width"],
  ["height", "Height"],
] as const;
const RATIOS: [string, number | "own" | null][] = [
  ["Free", null],
  ["Original", "own"],
  ["1:1", 1],
  ["5:4", 5 / 4],
  ["4:3", 4 / 3],
  ["3:2", 3 / 2],
  ["16:9", 16 / 9],
  ["2:1", 2],
];

export function CropPanel({
  url,
  node,
  asset,
  picture,
  onProps,
  onDone,
}: {
  url: string | undefined;
  node: Extract<RuneNode, { type: "image" }>;
  asset: ImageAsset;
  picture: PictureGeometry | null;
  onProps: (set: Record<string, unknown>, label: string, part?: string, look?: StyleProps) => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("Free");
  const [upright, setUpright] = useState(false);
  const { crop, turn, flip, straighten = 0 } = node.props;
  const source = asset.storage.width / asset.storage.height;
  const sideways = turn === 90 || turn === 270;
  // One flip turns the other way round on screen.
  const mirror = Boolean(flip?.horizontal) !== Boolean(flip?.vertical) ? -1 : 1;
  const share = (id: string, tall: boolean): number | null => {
    const value = RATIOS.find(([n]) => n === id)?.[1] ?? null;
    if (value === null) return null;
    if (value === "own") return 1;
    const wanted = tall ? 1 / value : value;
    // The frame lies on the unturned source and is measured in shares of it.
    return (sideways ? 1 / wanted : wanted) / source;
  };
  /** A frame of fixed size takes the shape of the crop, so that what is kept is what is seen. */
  const frameFor = (next: Crop): StyleProps | undefined => {
    const { width, height, objectFit } = node.style.base;
    if (typeof width !== "number" || typeof height !== "number" || objectFit === "contain") {
      return undefined;
    }
    const shown = pictureGeometry({ ...node.props, crop: next }, asset.storage) ?? asset.storage;
    return { height: Math.max(1, Math.round((width * shown.height) / shown.width)) };
  };
  const change = (next: Crop, part?: string) =>
    onProps({ crop: isWhole(next) ? undefined : next }, "Crop picture", part, frameFor(next));
  const choose = (id: string, tall: boolean) => {
    setName(id);
    setUpright(tall);
    const ratio = share(id, tall);
    if (ratio) change(cropTo(crop ?? WHOLE, ratio));
  };
  return (
    <>
      <CropFrame
        url={url}
        crop={crop ?? WHOLE}
        picture={picture}
        ratio={share(name, upright)}
        onChange={(next) => change(next, "crop")}
      />
      <div className="picture-ratios">
        <fieldset>
          <legend className="sr-only">Ratio</legend>
          {RATIOS.map(([id]) => (
            <button
              key={id}
              type="button"
              aria-pressed={name === id}
              onClick={() => choose(id, upright)}
            >
              {upright && id.includes(":") ? id.split(":").reverse().join(":") : id}
            </button>
          ))}
        </fieldset>
        <IconButton
          icon={ArrowLeftRight}
          label="Swap width and height"
          aria-pressed={upright}
          onPress={() => choose(name, !upright)}
        />
      </div>
      <Amount
        label="Straighten"
        value={straighten * mirror}
        min={-45}
        max={45}
        step={0.5}
        unit="°"
        neutral={0}
        onChange={(v) =>
          onProps(
            { straighten: v === 0 ? undefined : v * mirror },
            "Straighten picture",
            "straighten",
            // Stretching would bend the horizon again.
            (node.style.base.objectFit ?? "fill") === "fill" ? { objectFit: "cover" } : undefined,
          )
        }
      />
      <div className="picture-numbers">
        {FIELDS.map(([key, label]) => (
          <label key={key}>
            <span>{label}</span>
            <input
              type="number"
              className="input"
              aria-label={`Crop ${label.toLowerCase()} %`}
              min={key === "width" || key === "height" ? 5 : 0}
              max={key === "width" || key === "height" ? 100 : 95}
              value={Math.round((crop ?? WHOLE)[key] * 100)}
              onChange={(e) => {
                const value = e.target.valueAsNumber;
                if (!Number.isFinite(value)) return;
                // A typed number is meant exactly, whatever shape was held before.
                setName("Free");
                change(setCrop(crop ?? WHOLE, key, value), "crop");
              }}
            />
          </label>
        ))}
      </div>
      <div className="picture-actions">
        <Button
          isDisabled={!crop && !straighten}
          onPress={() => {
            setName("Free");
            onProps(
              { crop: undefined, straighten: undefined },
              "Uncrop picture",
              undefined,
              frameFor(WHOLE),
            );
          }}
        >
          Uncrop
        </Button>
        <Button variant="primary" onPress={onDone}>
          Done
        </Button>
      </div>
    </>
  );
}
