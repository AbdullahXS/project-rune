/**
 * Crop, flip and turn of a placed picture. The same geometry drives the page's CSS and the SVG
 * export. A plain `<img>` is kept whenever there is nothing to do.
 */
import {
  type Asset,
  createId,
  type NodeProps,
  type RuneDocument,
  type StyleProps,
} from "@rune/document";
import { formatNumber as n } from "@rune/graphics";

export interface PictureGeometry {
  crop: { x: number; y: number; width: number; height: number };
  turn: 0 | 90 | 180 | 270;
  flipX: boolean;
  flipY: boolean;
  /** Degrees the source is turned inside its crop, and how much it grows to leave no empty corner. */
  tilt: number;
  grow: number;
  /** Natural size of what is shown: cropped, then turned. */
  width: number;
  height: number;
}

export function pictureGeometry(
  props: NodeProps<"image">,
  source: { width: number; height: number },
): PictureGeometry | null {
  const crop = props.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const turn = props.turn ?? 0;
  const flipX = props.flip?.horizontal === true;
  const flipY = props.flip?.vertical === true;
  const whole = crop.x === 0 && crop.y === 0 && crop.width === 1 && crop.height === 1;
  if (whole && !turn && !flipX && !flipY && !props.straighten) return null;
  const width = crop.width * source.width;
  const height = crop.height * source.height;
  const sideways = turn === 90 || turn === 270;
  const tilt = props.straighten ?? 0;
  const angle = (Math.abs(tilt) * Math.PI) / 180;
  const longer = Math.max(width / height, height / width);
  return {
    crop,
    turn,
    flipX,
    flipY,
    tilt,
    grow: Math.cos(angle) + longer * Math.sin(angle),
    width: sideways ? height : width,
    height: sideways ? width : height,
  };
}

/** `object-fit` and `object-position` for the wrapper, which is not a replaced element. */
export function pictureFit(style: StyleProps | undefined, picture: PictureGeometry): string[] {
  const out: string[] = [];
  // A variable, so that an instance showing another picture can give its own shape.
  const ratio = `var(--rp-r, ${n(picture.width / picture.height)})`;
  const fit = style?.objectFit;
  if (fit === "cover" || fit === "contain") {
    const pick = fit === "cover" ? "max" : "min";
    out.push(
      `--rp-pw:${pick}(100cqw, 100cqh * ${ratio})`,
      `--rp-ph:${pick}(100cqh, 100cqw / ${ratio})`,
    );
  } else if (fit === "none") {
    const [width, height] = [n(picture.width), n(picture.height)];
    out.push(`--rp-pw:var(--rp-nw, ${width}px)`, `--rp-ph:var(--rp-nh, ${height}px)`);
  } else if (fit === "fill") out.push("--rp-pw:100cqw", "--rp-ph:100cqh");
  const at = style?.objectPosition;
  if (at) out.push(`--rp-x:${n(at.x / 100)}`, `--rp-y:${n(at.y / 100)}`);
  return out;
}

/** Declarations that make the wrapper size itself like the picture it shows. */
export const pictureBox = (picture: PictureGeometry): string[] => [
  "display:block",
  "position:relative",
  "overflow:hidden",
  "container-type:size",
  `width:var(--rp-nw, ${n(picture.width)}px)`,
  "max-width:100%",
  `aspect-ratio:var(--rp-r, ${n(picture.width / picture.height)})`,
  "--rp-pw:100cqw",
  "--rp-ph:100cqh",
  "--rp-x:0.5",
  "--rp-y:0.5",
];

/** Rules for the parts inside the wrapper: the placed picture, its turn and the crop. */
/** `plays`: a film may stand in the place of the picture. */
export function pictureRules(selector: string, picture: PictureGeometry, plays = false): string {
  const { crop, turn } = picture;
  const sideways = turn === 90 || turn === 270;
  const percent = (value: number) => `${n(value * 100)}%`;
  const tilted = picture.tilt
    ? `transform-origin:${percent(crop.x + crop.width / 2)} ${percent(crop.y + crop.height / 2)};transform:rotate(${n(picture.tilt)}deg) scale(${n(picture.grow)});`
    : "";
  const transform = [
    "translate(-50%,-50%)",
    turn ? `rotate(${turn}deg)` : "",
    picture.flipX || picture.flipY
      ? `scale(${picture.flipX ? -1 : 1},${picture.flipY ? -1 : 1})`
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return [
    `${selector} .rp-v{position:absolute;overflow:hidden;container-type:size;width:var(--rp-pw);height:var(--rp-ph);left:calc((100cqw - var(--rp-pw)) * var(--rp-x));top:calc((100cqh - var(--rp-ph)) * var(--rp-y));}`,
    `${selector} .rp-t{position:absolute;overflow:hidden;left:50%;top:50%;${sideways ? "width:100cqh;height:100cqw" : "width:100%;height:100%"};transform:${transform};}`,
    `${selector} ${plays ? ":is(img,video)" : "img"}{position:absolute;max-width:none;width:${percent(1 / crop.width)};height:${percent(1 / crop.height)};left:${percent(-crop.x / crop.width)};top:${percent(-crop.y / crop.height)};${tilted}}`,
  ].join("\n");
}

/**
 * The shape of another picture shown in the same frame: an instance that swaps the picture keeps
 * the component's crop and turn, but not the component picture's size.
 */
export const pictureShape = (picture: PictureGeometry): string[] => [
  `--rp-nw:${n(picture.width)}px`,
  `--rp-nh:${n(picture.height)}px`,
  `--rp-r:${n(picture.width / picture.height)}`,
];

/** The part of a picture that is seen, to be made into a picture of its own. */
export interface PictureCut {
  /** The same for the same part of the same file. */
  key: string;
  assetId: string;
  /** Whole pixels of the source. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees to turn the source about the middle of the cut, and how much to enlarge it. */
  tilt: number;
  grow: number;
}

type Storage = Extract<Asset, { kind: "image" }>["storage"];

function cutOf(props: NodeProps<"image">, assetId: string, source: Storage): PictureCut | null {
  const crop = props.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const tilt = props.straighten ?? 0;
  const x = Math.min(source.width - 1, Math.round(crop.x * source.width));
  const y = Math.min(source.height - 1, Math.round(crop.y * source.height));
  const right = Math.min(source.width, Math.round((crop.x + crop.width) * source.width));
  const bottom = Math.min(source.height, Math.round((crop.y + crop.height) * source.height));
  const width = Math.max(1, right - x);
  const height = Math.max(1, bottom - y);
  if (!tilt && width === source.width && height === source.height) return null;
  const grow = pictureGeometry(props, source)?.grow ?? 1;
  const key = [assetId, x, y, width, height, tilt].join(" ");
  return { key, assetId, x, y, width, height, tilt, grow };
}

/**
 * The document with every cropped picture replaced by one that holds nothing but what is seen, so
 * that no file made from it can give away the rest. `make` cuts the pixels; where it cannot, the
 * picture is left out rather than sent whole.
 */
export async function withCutPictures(
  source: RuneDocument,
  make: (cut: PictureCut) => Promise<Storage | null>,
): Promise<{ doc: RuneDocument; failed: string[] }> {
  const failed = new Set<string>();
  const cropped = Object.values(source.nodes).filter(
    (node) => node.type === "image" && (node.props.crop || node.props.straighten),
  );
  if (!cropped.length) return { doc: source, failed: [] };
  const doc = structuredClone(source);
  const made = new Map<string, string | null>();
  const replace = async (props: NodeProps<"image">, assetId: string): Promise<string | null> => {
    const asset = source.assets[assetId];
    if (asset?.kind !== "image") return assetId;
    const cut = cutOf(props, assetId, asset.storage);
    if (!cut) return assetId;
    let id = made.get(cut.key);
    if (id === undefined) {
      const storage = await make(cut);
      if (storage) {
        id = createId("a");
        doc.assets[id] = {
          id,
          kind: "image",
          name: asset.name,
          origin: asset.origin,
          storage,
          ...(asset.wide && { wide: true as const }),
          ...(asset.credit && { credit: asset.credit }),
        };
      } else {
        id = null;
        failed.add(asset.name);
      }
      made.set(cut.key, id);
    }
    return id;
  };
  type Override = { assetId?: string | undefined; hidden?: boolean | undefined };
  /** Another picture shown in the same frame keeps the frame's crop. */
  const override = async (nodeId: string, holder: Override) => {
    const node = source.nodes[nodeId];
    if (node?.type !== "image" || !holder.assetId) return;
    const id = await replace(node.props, holder.assetId);
    if (id) holder.assetId = id;
    else {
      // Without it the frame would show the component's own picture instead.
      delete holder.assetId;
      holder.hidden = true;
    }
  };
  for (const node of Object.values(doc.nodes)) {
    if (node.type === "instance") {
      for (const [nodeId, o] of Object.entries(node.props.overrides ?? {})) {
        await override(nodeId, o);
        for (const [partId, part] of Object.entries(o.parts ?? {})) await override(partId, part);
      }
    }
    if (node.type !== "image" || !(node.props.crop || node.props.straighten)) continue;
    if (node.props.assetId) node.props.assetId = await replace(node.props, node.props.assetId);
    delete node.props.crop;
    delete node.props.straighten;
  }
  for (const page of Object.values(doc.pages)) {
    for (const [nodeId, o] of Object.entries(page.parent?.overrides ?? {})) {
      await override(nodeId, o);
    }
  }
  return { doc, failed: [...failed] };
}
