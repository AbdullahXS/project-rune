import { commit, createDocument, type StyleProps, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { compilePageCss, compileStyleProps } from "../src/index.ts";

describe("effects and masks", () => {
  it("compiles filter, blend, clip and focal point", () => {
    expect(
      compileStyleProps({
        filter: { blur: 4, grayscale: 0.5 },
        backdropBlur: 8,
        mixBlendMode: "multiply",
        clipShape: {
          type: "polygon",
          points: [
            [50, 0],
            [100, 100],
            [0, 100],
          ],
        },
        objectPosition: { x: 20, y: 80 },
      }),
    ).toEqual([
      "mix-blend-mode:multiply",
      "filter:blur(4px) grayscale(0.5)",
      "-webkit-backdrop-filter:blur(8px)",
      "backdrop-filter:blur(8px)",
      "clip-path:polygon(50% 0%, 100% 100%, 0% 100%)",
      "object-position:20% 80%",
    ]);
  });

  it("drops values that bypassed validation", () => {
    const hostile = {
      mixBlendMode: "normal;}body{display:none",
      filter: { blur: "1px);x:url(" },
      clipShape: { type: "url", value: "javascript:1" },
    } as unknown as StyleProps;
    expect(compileStyleProps(hostile)).toEqual([]);
  });

  it("emits a component's rules once however many instances a page has", () => {
    const ids = sequentialIds("test");
    const doc = createDocument({ name: "T", ids, now: "2026-01-01T00:00:00.000Z" });
    const page = doc.pages[doc.pageOrder[0] ?? ""];
    const r = commit(
      doc,
      [
        {
          type: "node.insert",
          params: {
            parentId: page?.rootId,
            node: {
              type: "section",
              id: "n_section1",
              children: [{ type: "text", id: "n_text0001", style: { base: { opacity: 0.5 } } }],
            },
          },
        },
        {
          type: "component.create",
          params: { nodeId: "n_text0001", name: "T", componentId: "c_text0001" },
        },
        {
          type: "node.insert",
          params: {
            parentId: "n_section1",
            node: { type: "instance", props: { componentId: "c_text0001" } },
          },
        },
      ],
      { actor: "user", ids },
    );
    if (!r.ok) throw new Error(r.error.message);
    const css = compilePageCss(r.doc, page?.id ?? "", { mode: "export" });
    expect(css.match(/\.r-n_text0001\{/g)).toHaveLength(1);
  });
});
