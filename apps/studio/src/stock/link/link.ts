/**
 * From a link: a picture, or a spreadsheet published as CSV. Read here when the address allows
 * it; a signed-in person's server reads the others (POST /links/file, ADR-0033). A picture brings
 * no licence with it and says so until somebody fills it in.
 */
import { type Asset, type ImageAsset, parseTable, type TableText } from "@rune/document";
import { api } from "../../api/client.ts";
import { offersServer } from "../../api/server.ts";
import { run } from "../../editor/commands.ts";
import { importImage } from "../../features/assets/import.ts";
import { UNKNOWN } from "../../licences/check.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { checkPicture } from "../online/check.ts";
import { LIMITS, OnlineError, readCapped } from "../online/net.ts";

export type LinkKind = "picture" | "sheet";
export { UNKNOWN };

const MAX = { picture: LIMITS.picture, sheet: 5 * 1024 * 1024 } as const;

export function addressOf(typed: string): string {
  let url: URL;
  try {
    url = new URL(typed.trim());
  } catch {
    throw new OnlineError("That is not an address.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new OnlineError("Only https addresses can be used.");
  }
  if (url.href.length > 2048) throw new OnlineError("The address is too long.");
  return url.href;
}

export async function fetchLink(
  address: string,
  kind: LinkKind,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>> {
  let response: Response | null = null;
  try {
    response = await fetch(address, {
      ...(signal && { signal }),
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  } catch {
    signal?.throwIfAborted();
    // The address or the app's content policy does not let the page read it.
  }
  if (response) {
    if (!response.ok) {
      throw new OnlineError(`The address answered with an error (${response.status}).`);
    }
    return readCapped(response, MAX[kind]);
  }
  if (!api.isSignedIn()) {
    throw new OnlineError(
      offersServer()
        ? "This address cannot be read from here. Sign in to fetch it."
        : "This address cannot be read from here. Download the file and open it instead.",
    );
  }
  const got = await api.http.call(() =>
    api.http.client.POST("/links/file", {
      body: { url: address, kind },
      parseAs: "arrayBuffer",
      ...(signal && { signal }),
    }),
  );
  if (!got.ok) throw new OnlineError(got.error.message);
  return new Uint8Array(got.data as unknown as ArrayBuffer);
}

export function creditOf(address: string, today = new Date()) {
  const two = (n: number) => String(n).padStart(2, "0");
  return {
    ...(/^https:\/\/[^\s<>"']+$/.test(address) && { sourceUrl: address }),
    license: UNKNOWN,
    retrieved: `${today.getFullYear()}-${two(today.getMonth() + 1)}-${two(today.getDate())}`,
  };
}

export async function pictureFrom(address: string, signal?: AbortSignal): Promise<ImageAsset> {
  const bytes = await fetchLink(address, "picture", signal);
  const type = checkPicture(bytes);
  const last = new URL(address).pathname.split("/").pop() ?? "";
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // Kept as it is written.
  }
  const done = await importImage(new File([bytes], name || "Picture", { type }));
  if (!done.ok) throw new OnlineError(done.message);
  return { ...done.asset, origin: "library", credit: creditOf(address) };
}

/** The rows of a published sheet. Published sheets are UTF-8. */
export async function tableFrom(address: string, signal?: AbortSignal): Promise<TableText> {
  const bytes = await fetchLink(address, "sheet", signal);
  const text = new TextDecoder(
    bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : "utf-8",
  ).decode(bytes);
  if (text.slice(0, 4096).includes("\0") || text.trimStart().startsWith("<")) {
    throw new OnlineError("That address does not give a CSV file.");
  }
  const table = parseTable(text);
  if (table.rows.length === 0) throw new OnlineError("The sheet is empty.");
  return table;
}

/** Fills in what the address could not say. One undo step. */
export function fillIn(
  store: EditorStore,
  assetId: string,
  given: { author: string; license: string },
): boolean {
  const asset: Asset | undefined = store.getState().doc.assets[assetId];
  if (!asset || !("credit" in asset || asset.kind !== "vector")) return false;
  const credit = { ...("credit" in asset ? asset.credit : undefined) };
  const author = given.author.trim().slice(0, 200);
  if (author) credit.author = author;
  else delete credit.author;
  credit.license = given.license.trim().slice(0, 200) || UNKNOWN;
  return run(
    store,
    [{ type: "asset.replace", params: { asset: { ...asset, credit } as Asset } }],
    "Credit",
  );
}
