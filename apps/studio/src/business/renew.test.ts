// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { DeliveryDetail, DeliverySource, OutdatedFile } from "../api/production.ts";
import { queryOf } from "./deliveries/Files.tsx";
import { makeFiles, plan, type Tools, todoOf } from "./deliveries/renew.ts";

const file = (item_id: string, draft_id: string | null = null) =>
  ({ item_id, draft_id }) as OutdatedFile;
const todo = (itemId: string) => ({ draftId: "d", oldDelivery: "o", itemId, name: itemId });

function tools(over: Partial<Tools> = {}) {
  let revision = 7;
  const made = {
    source: vi.fn(async () => ({
      ok: true as const,
      data: { project_id: "p", revision, document: {} } as unknown as DeliverySource,
    })),
    open: vi.fn(async () => ({}) as never),
    render: vi.fn(async () => ({ file: new File(["x"], "a.png"), preview: null })),
    add: vi.fn(async () => ({ ok: true as const, data: undefined })),
    ...over,
  };
  return { made: made as unknown as Tools, move: () => revision++ };
}
const refusal = (code: string) => ({
  ok: false as const,
  error: { kind: "conflict", code, message: code } as never,
});

describe("new versions of sent files", () => {
  it("goes on with drafts that were begun, and begins the others", () => {
    expect(plan([file("a"), file("b", "x"), file("c", "x")])).toEqual({
      start: ["a"],
      drafts: ["x"],
    });
  });

  it("knows what is still to be made", () => {
    const draft = {
      id: "d",
      replaces_id: "o",
      missing: [{ item_id: "a", name: "Card", path: "card.png" }],
    } as DeliveryDetail;
    expect(todoOf([draft])).toEqual([
      { draftId: "d", oldDelivery: "o", itemId: "a", name: "Card" },
    ]);
  });

  it("opens one design once for all its files", async () => {
    const { made } = tools();
    const out = await makeFiles([todo("a"), todo("b")], made, () => {});
    expect(out.map((m) => m.problem)).toEqual([null, null]);
    expect(made.open).toHaveBeenCalledTimes(1);
  });

  it("makes a file again when the design moved meanwhile, but not for ever", async () => {
    const once = tools();
    vi.mocked(once.made.add).mockImplementationOnce(async () => {
      once.move();
      return refusal("design_moved") as never;
    });
    const [good] = await makeFiles([todo("a")], once.made, () => {});
    expect(good?.problem).toBeNull();
    expect(once.made.open).toHaveBeenCalledTimes(2);

    const always = tools({ add: vi.fn(async () => refusal("design_moved")) });
    const [bad] = await makeFiles([todo("a")], always.made, () => {});
    expect(bad?.problem).toContain("changed while");
    expect(always.made.add).toHaveBeenCalledTimes(3);
  });

  it("one file that fails does not stop the others", async () => {
    const { made } = tools();
    vi.mocked(made.render).mockRejectedValueOnce(new Error("No font"));
    const out = await makeFiles([todo("a"), todo("b")], made, () => {});
    expect(out.map((m) => m.problem)).toEqual(["No font", null]);
  });
});

describe("the search", () => {
  const none = {
    q: "",
    colour: "",
    font: "",
    recipient: "",
    client_id: "",
    since: "",
    until: "",
  };
  it("asks only for what is filled in, and not for half a colour", () => {
    expect(queryOf({ ...none, q: " 030 ", colour: "#1a7" }, null)).toEqual({ q: "030" });
    expect(queryOf({ ...none, colour: "#1A7F64" }, "ab")).toEqual({
      colour: "#1A7F64",
      picture: "ab",
    });
  });
});
