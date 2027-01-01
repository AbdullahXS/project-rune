import { createDocument } from "@rune/document";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api/client.ts";
import { createEditorStore } from "../../store/editor-store.ts";
import { put } from "../online/take.ts";
import { addressOf, creditOf, fetchLink, fillIn, tableFrom, UNKNOWN } from "./link.ts";

const ADDRESS = "https://pictures.example.com/a.csv";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("from a link", () => {
  it("takes only https addresses and calls a new picture's licence unknown", () => {
    expect(addressOf(" https://a.example/x.png ")).toBe("https://a.example/x.png");
    for (const bad of ["http://a.example/x", "file:///x", "https://u:p@a.example/", "nothing"]) {
      expect(() => addressOf(bad)).toThrow();
    }
    expect(creditOf(ADDRESS, new Date(2026, 11, 28))).toEqual({
      sourceUrl: ADDRESS,
      license: UNKNOWN,
      retrieved: "2026-12-28",
    });
  });

  it("reads a published sheet, sending no cookies and no referrer", async () => {
    const asked: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      asked.push(init);
      return new Response("name,price\nBread,2\n");
    });
    expect((await tableFrom(ADDRESS)).rows).toEqual([
      ["name", "price"],
      ["Bread", "2"],
    ]);
    expect(asked[0]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
    vi.stubGlobal("fetch", async () => new Response("<html>sign in</html>"));
    await expect(tableFrom(ADDRESS)).rejects.toThrow("does not give a CSV");
  });

  it("says what helps where the page may not read the address", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    vi.spyOn(api, "isSignedIn").mockReturnValue(false);
    await expect(fetchLink(ADDRESS, "sheet")).rejects.toThrow("Download the file");
    vi.stubEnv("VITE_RUNE_SERVER", "1");
    await expect(fetchLink(ADDRESS, "sheet")).rejects.toThrow("Sign in");
  });

  it("fills in the licence later, as one undo step", () => {
    const store = createEditorStore({
      doc: createDocument({ name: "Test", kind: "website" }),
      save: async () => {},
      mode: "advanced",
    });
    const sha256 = "a".repeat(64);
    put(
      store,
      {
        id: "a_picture01",
        kind: "image",
        name: "a",
        origin: "library",
        storage: {
          key: `local/${sha256}`,
          mime: "image/png",
          bytes: 9,
          width: 2,
          height: 2,
          sha256,
        },
        credit: creditOf(ADDRESS),
      },
      "keep",
    );
    const credit = () => {
      const asset = store.getState().doc.assets.a_picture01;
      return asset && "credit" in asset ? asset.credit : undefined;
    };
    expect(fillIn(store, "a_picture01", { author: "Ada", license: "CC BY 4.0" })).toBe(true);
    expect(credit()).toMatchObject({ author: "Ada", license: "CC BY 4.0", sourceUrl: ADDRESS });
    store.getState().undo();
    expect(credit()?.license).toBe(UNKNOWN);
  });
});
