/** Downloads a result, checks it and stores it in the project, on the page or in Assets. */
import { type Asset, createId, type ImageAsset } from "@rune/document";
import { openSession } from "../../composition/open-session.ts";
import { run, styleOp } from "../../editor/commands.ts";
import { centrePlacement, insertNode, placeArtwork } from "../../editor/insert.ts";
import { importFont, importImage } from "../../features/assets/import.ts";
import { importMedia } from "../../features/assets/media-import.ts";
import { importSceneFile, type SceneAsset } from "../../features/assets/scene-import.ts";
import { looksLikeMedia } from "../../features/assets/sniff.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import type { Target } from "../fit/frame.ts";
import { colourMap } from "./ambientcg.ts";
import { checkPicture, checkSvg } from "./check.ts";
import { commonsFile, drawingFile, mediaFile } from "./commons.ts";
import { fontFile } from "./fontsource.ts";
import { metFiles } from "./met.ts";
import { type Ask, getBytes, LIMITS, OnlineError } from "./net.ts";
import { lightFile, modelGlb, textureFile } from "./polyhaven.ts";
import { SOURCES } from "./sources.ts";
import type { Result } from "./types.ts";

/** Film and sound go into the film that is open, and nowhere else. */
export const canPlace = ({ kind }: Result) =>
  kind === "film" || kind === "sound"
    ? openSession() !== null
    : kind === "picture" || kind === "icon" || kind === "drawing";

export function creditOf(result: Result, today = new Date()) {
  const source = SOURCES.find((s) => s.id === result.source)?.name;
  const two = (n: number) => String(n).padStart(2, "0");
  return {
    author: (result.author ? `${result.author} (${source})` : (source as string)).slice(0, 200),
    sourceUrl: encodeURI(decodeSafe(result.page)).slice(0, 2048),
    license: result.licence.name,
    retrieved: `${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}`,
  };
}

/** So that an address that is already encoded is not encoded twice. */
function decodeSafe(url: string) {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

async function picture(result: Result, ask: Ask): Promise<File> {
  if (result.source === "ambientcg") {
    const bytes = await colourMap(result.file as string, ask);
    return new File([bytes], result.name, { type: checkPicture(bytes) });
  }
  const addresses =
    result.source === "commons"
      ? [await commonsFile(result.id, ask)]
      : result.source === "met"
        ? await metFiles(result.id, ask)
        : result.source === "polyhaven"
          ? [await textureFile(result.id, ask)]
          : [result.file, result.preview].filter((url) => url !== undefined);
  let failure: unknown = new OnlineError("The picture is no longer there.");
  for (const address of addresses) {
    try {
      const bytes = await getBytes(result.source, address, LIMITS.picture, ask);
      return new File([bytes], result.name, { type: checkPicture(bytes) });
    } catch (error) {
      failure = error;
      if (!(error instanceof OnlineError && error.reason === "size")) break;
    }
  }
  throw failure;
}

async function assetFor(store: EditorStore, result: Result, ask: Ask): Promise<Asset> {
  const credit = creditOf(result);
  const name = result.name.slice(0, 120);
  const unwrap = <T extends Asset>(
    done: { ok: true; asset: T } | { ok: false; message: string },
  ) => {
    if (!done.ok) throw new OnlineError(done.message);
    return done.asset;
  };
  switch (result.kind) {
    case "picture": {
      const asset = unwrap(await importImage(await picture(result, ask)));
      return { ...asset, name, origin: "library", credit };
    }
    case "film":
    case "sound": {
      const address = await mediaFile(result.id, result.kind, ask);
      const wait = 10 * 60_000;
      const bytes = await getBytes("commons", address, LIMITS[result.kind], { ...ask, wait });
      if (!looksLikeMedia(bytes)) {
        throw new OnlineError("The file is neither film nor sound.", "type");
      }
      const done = await importMedia(
        new File([bytes], name),
        ask.signal ? { signal: ask.signal } : {},
      );
      return { ...unwrap(done), name, origin: "library", credit };
    }
    case "drawing":
    case "icon": {
      const address =
        result.kind === "icon" ? (result.preview as string) : await drawingFile(result.id, ask);
      const bytes = await getBytes(result.source, address, LIMITS.svg, ask);
      const source = checkSvg(bytes);
      const { importSvg } = await import("../../editor/vector/import-svg.ts");
      const colors = Object.entries(store.getState().doc.dna.color);
      const ink = colors.find(([, c]) => c.role === "text")?.[0];
      const drawn = importSvg(source, {
        name,
        ...(ink && { currentColor: { token: `color.${ink}` } }),
      });
      if (!drawn.ok) throw new OnlineError(drawn.reason, "type");
      return { ...drawn.asset, id: createId("a"), credit };
    }
    case "font": {
      const address = await fontFile(result.id, ask);
      const bytes = await getBytes("fontsource", address, LIMITS.font, ask);
      const asset = unwrap(await importFont(new File([bytes], `${result.id}.woff2`)));
      return { ...asset, name, credit };
    }
    case "light": {
      const address = await lightFile(result.id, ask);
      const bytes = await getBytes("polyhaven", address, LIMITS.light, ask);
      const done = await importSceneFile(new File([bytes], `${result.id}.hdr`));
      return { ...unwrap<SceneAsset>(done), name, origin: "library", credit };
    }
    case "model": {
      const bytes = await modelGlb(result.id, ask);
      const done = await importSceneFile(new File([bytes], `${result.id}.glb`));
      return { ...unwrap<SceneAsset>(done), name, origin: "library", credit };
    }
  }
}

/** Puts a picture into the frame that was selected. The crop belonged to the old one. */
function into(store: EditorStore, target: Target, asset: ImageAsset) {
  const add = { type: "asset.add", params: { asset } } as const;
  if (!store.getState().doc.nodes[target.nodeId]) return false;
  const change =
    target.kind === "picture"
      ? ({
          type: "node.updateProps",
          params: { nodeId: target.nodeId, props: { assetId: asset.id }, unset: ["crop"] },
        } as const)
      : styleOp(
          store,
          target.nodeId,
          {
            backgroundAsset: {
              assetId: asset.id,
              size: "cover",
              position: "center",
              repeat: false,
            },
          },
          ["backgroundLayers", "backgroundGradient"],
        );
  return run(store, [add, change], `Place ${asset.name}`.slice(0, 100));
}

/** One undo step, whether it is placed or only kept. */
export function put(
  store: EditorStore,
  asset: Asset,
  how: "place" | "keep",
  target?: Target | null,
): void {
  const add = { type: "asset.add", params: { asset } } as const;
  let done: unknown;
  if (how === "place" && target && asset.kind === "image") {
    done = into(store, target, asset);
  } else if (how === "place" && asset.kind === "vector") {
    done = placeArtwork(store, asset);
  } else if (how === "place" && asset.kind === "image") {
    const { width, height } = asset.storage;
    const k = Math.min(1, 480 / Math.max(width, height));
    const size = { w: Math.round(width * k), h: Math.round(height * k) };
    const at = centrePlacement(store, "image");
    done = insertNode(store, "image", { ...at, size }, { assetId: asset.id, assetOps: [add] });
  } else {
    done = run(store, [add], `Keep ${asset.name}`);
  }
  if (!done) {
    throw new OnlineError(
      how === "place" ? "It could not be placed here." : "It could not be added to Assets.",
    );
  }
}

export async function take(
  store: EditorStore,
  result: Result,
  how: "place" | "keep",
  ask: Ask = {},
  target?: Target | null,
): Promise<void> {
  const asset = await assetFor(store, result, ask);
  ask.signal?.throwIfAborted();
  const film = openSession();
  if (how === "place" && film && (asset.kind === "video" || asset.kind === "audio")) {
    const { placeInFilm } = await import("../../assets/film-place.ts");
    const problem = await placeInFilm(film, asset);
    if (problem) throw new OnlineError(problem);
    return;
  }
  put(store, asset, how, target);
}
