/** Pictures and sample footage that come with Rune: templates name them, the files are in the app. */
import type { RuneDocument } from "@rune/document";
import { PICTURE_LIBRARY } from "@rune/patterns/picture-asset";
import { useEffect, useMemo, useState } from "react";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";

/** Footage and sounds of the sample films, next to the pictures. */
const SAMPLE_LIBRARY = "rune-samples";

interface Used {
  id: string;
  /** Path of the file inside the app. */
  key: string;
  sha256: string;
  mime: string;
  picture: boolean;
}

/** The files of a document that come with the app. */
export function bundledFiles(doc: RuneDocument): Used[] {
  return Object.values(doc.assets).flatMap((a) => {
    const picture = a.kind === "image" && a.from?.library === PICTURE_LIBRARY;
    const sample = (a.kind === "video" || a.kind === "audio") && a.from?.library === SAMPLE_LIBRARY;
    if ((!picture && !sample) || !a.from || !("storage" in a)) return [];
    const name = encodeURIComponent(a.from.id);
    const key = picture ? `pictures/${name}.webp` : `samples/${name}`;
    const { sha256, mime } = a.storage;
    return [{ id: a.id, key, sha256, mime, picture }];
  });
}

const files = new Map<string, Promise<Blob>>();
function fileOf(key: string): Promise<Blob> {
  let file = files.get(key);
  if (!file) {
    file = fetch(`${import.meta.env.BASE_URL}${key}`).then((r) => {
      if (!r.ok) throw new Error(`The file "${key}" could not be loaded.`);
      return r.blob();
    });
    files.set(key, file);
    file.catch(() => files.delete(key));
  }
  return file;
}

/** Puts the files where the project looks for them. Keep the store on hold until it is saved. */
export async function storeBundled(doc: RuneDocument): Promise<void> {
  const { blobs } = getPlatform();
  await Promise.all(
    bundledFiles(doc).map(async ({ key, sha256, mime, picture }) => {
      if (await blobs.has(sha256)) return;
      const file = await fileOf(key);
      const stored = picture
        ? await blobs.put(new Uint8Array(await file.arrayBuffer()), mime)
        : await blobs.putFile(file, mime);
      if (stored.sha256 !== sha256) throw new Error(`The file "${key}" is not the right one.`);
    }),
  );
}

/** One address for each picture as long as the app is open; there are only a few dozen. */
const urls = new Map<string, Promise<string>>();
const urlOf = (key: string) => {
  let url = urls.get(key);
  if (!url) {
    url = fileOf(key).then((f) => URL.createObjectURL(f));
    urls.set(key, url);
    url.catch(() => urls.delete(key));
  }
  return url;
};

/** Addresses for a preview of a template that is not stored. Undefined when it needs none. */
export function usePictureUrls(
  doc: RuneDocument,
  wanted: boolean,
): ((assetId: string) => string | undefined) | undefined {
  const used = useMemo(() => bundledFiles(doc).filter((f) => f.picture), [doc]);
  const [known, setKnown] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    if (!wanted || !used.length) return;
    let live = true;
    Promise.all(used.map(async ({ id, key }) => [id, await urlOf(key)] as const)).then(
      (all) => live && setKnown(new Map(all)),
      (error) => reportError(error, "template pictures"),
    );
    return () => {
      live = false;
    };
  }, [used, wanted]);
  return useMemo(() => (used.length ? (id: string) => known.get(id) : undefined), [used, known]);
}
