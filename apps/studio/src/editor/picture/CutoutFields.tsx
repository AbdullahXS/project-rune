/** Making one colour of a picture transparent. */
import type { PictureAdjust } from "@rune/document";
import { Pipette } from "lucide-react";
import { useState } from "react";
import { Button } from "../../ui/primitives.tsx";
import { Amount } from "../vector/Amount.tsx";

type Cutout = NonNullable<PictureAdjust["cutout"]>;

const hex = (p: ArrayLike<number>) =>
  `#${[0, 1, 2].map((i) => (p[i] ?? 0).toString(16).padStart(2, "0")).join("")}`;

/** Reads one point of a picture, given in shares of its width and height. */
async function colourAt(url: string | undefined, x: number, y: number): Promise<string> {
  const image = new Image();
  image.src = url ?? "";
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d");
  context?.drawImage(
    image,
    Math.min(image.naturalWidth - 1, Math.floor(x * image.naturalWidth)),
    Math.min(image.naturalHeight - 1, Math.floor(y * image.naturalHeight)),
    1,
    1,
    0,
    0,
    1,
    1,
  );
  return hex(context?.getImageData(0, 0, 1, 1).data ?? [255, 255, 255]);
}

/** The colour most corners have, which is usually the background. */
export async function cornerColour(url: string | undefined): Promise<string> {
  try {
    const corners = await Promise.all(
      [
        [0.01, 0.01],
        [0.99, 0.01],
        [0.01, 0.99],
        [0.99, 0.99],
      ].map(([x, y]) => colourAt(url, x as number, y as number)),
    );
    const count = (c: string) => corners.filter((o) => o === c).length;
    return corners.sort((a, b) => count(b) - count(a))[0] ?? "#ffffff";
  } catch {
    return "#ffffff";
  }
}

export function CutoutFields({
  value,
  url,
  guided,
  onPreview,
  onCommit,
  onStart,
}: {
  value: Cutout | undefined;
  url: string | undefined;
  guided: boolean;
  onPreview: (next: Cutout) => void;
  onCommit: (next: Cutout | null) => void;
  onStart: () => Promise<Cutout>;
}) {
  const [picking, setPicking] = useState(false);
  if (!value) {
    return (
      <Button onPress={() => void onStart().then(onCommit)}>
        {guided ? "Remove background colour" : "Remove a colour"}
      </Button>
    );
  }
  let wanted = value;
  const slider = (key: "tolerance" | "soft", label: string, ends: [string, string]) => (
    <Amount
      label={label}
      value={value[key]}
      min={0}
      max={100}
      {...(guided && { ends })}
      onChange={(v) => {
        wanted = { ...value, [key]: v };
        onPreview(wanted);
      }}
      onRelease={() => onCommit(wanted)}
    />
  );
  return (
    <>
      <div className="picture-cutout">
        <button
          type="button"
          className="ct-open"
          aria-pressed={picking}
          onClick={() => setPicking(!picking)}
        >
          <span className="ve-swatch" style={{ background: value.color }} />
          <span>{picking ? "Click the picture" : value.color}</span>
          <Pipette size={14} strokeWidth={1.5} aria-hidden />
        </button>
        <Button variant="ghost" onPress={() => onCommit(null)}>
          Keep it
        </Button>
      </div>
      {picking ? (
        <button
          type="button"
          className="picture-pick"
          aria-label="Colour to remove. Click the picture."
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            // By keyboard there is no point; the corner is the likeliest background.
            const x = e.detail === 0 ? 0.01 : (e.clientX - box.left) / box.width;
            const y = e.detail === 0 ? 0.01 : (e.clientY - box.top) / box.height;
            setPicking(false);
            void colourAt(url, x, y).then((color) => onCommit({ ...value, color }));
          }}
        >
          <img src={url} alt="" draggable={false} />
        </button>
      ) : null}
      {slider("tolerance", guided ? "How much" : "Tolerance", ["Less", "More"])}
      {slider("soft", guided ? "Edge" : "Softness", ["Sharp", "Soft"])}
      <label className="sf-check">
        <input
          type="checkbox"
          checked={Boolean(value.edges)}
          onChange={(e) => {
            const { edges: _, ...rest } = value;
            onCommit(e.target.checked ? { ...rest, edges: true } : rest);
          }}
        />
        Only around the subject
      </label>
    </>
  );
}
