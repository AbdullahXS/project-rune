// @vitest-environment jsdom
/** The display, with invented findings: what finds them is tested where it is written. */
import { createDocument, type RuneDocument } from "@rune/document";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LicenceFinding } from "../../licences/check.ts";

const found = vi.hoisted(() => ({ list: [] as LicenceFinding[] }));
vi.mock("../../licences/check.ts", async (original) => ({
  ...(await original<object>()),
  licenceFindings: () => found.list,
}));
const { CompositionLicences, LicenceList } = await import("./LicenceList.tsx");
const { findingsFor } = await import("./check.ts");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const ENDED: LicenceFinding = { assetId: "a", name: "Pier", kind: "ended", until: "2026-01-02" };
const ENDING: LicenceFinding = { assetId: "b", name: "Boat", kind: "ending", until: "2027-01-05" };
const unknown = (id: string): LicenceFinding => ({
  assetId: id,
  name: `File ${id}`,
  kind: "unknown",
});

describe("licences before an export", () => {
  it("says nothing when there is nothing to say", () => {
    act(() => root.render(<LicenceList findings={[]} />));
    expect(host.innerHTML).toBe("");
  });

  it("shows what has ended or will, folds away what is only unknown, and leads to each", () => {
    const show = vi.fn();
    const findings = [ENDED, ENDING, unknown("c"), unknown("d")];
    act(() => root.render(<LicenceList findings={findings} onShow={show} />));
    const rows = [...host.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows[0]).toMatch(/^PierEnded on .*2026/);
    expect(rows[1]).toMatch(/^BoatEnds on .*2027/);
    expect(host.querySelector("summary")?.textContent).toBe("2 files without a licence");
    expect(host.querySelector("details")?.open).toBe(false);
    act(() => host.querySelector("button")!.click());
    expect(show).toHaveBeenCalledWith("a");
  });

  it("a film names the files in it, an adjusted picture as its original", () => {
    const start = createDocument({ name: "Film" });
    const image = (id: string, source?: string) => ({
      id,
      kind: "image",
      name: id,
      ...(source && { edit: { source, adjust: {} } }),
    });
    const doc = {
      ...start,
      assets: { a: image("a"), b: image("b", "a"), c: image("c", "b"), other: image("other") },
      compositions: {},
    } as unknown as RuneDocument;
    found.list = [ENDED, unknown("other")];
    expect(findingsFor(doc, ["c"], "2026-12-29").map((f) => f.assetId)).toEqual(["a"]);
    act(() => root.render(<CompositionLicences doc={doc} compositionId="none" />));
    expect(host.textContent).toBe("");
  });
});
