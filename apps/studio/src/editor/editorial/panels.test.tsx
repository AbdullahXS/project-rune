// @vitest-environment jsdom
import { composeDocument, renderPage, toHtml } from "@rune/compiler";
import { createId, outputPages } from "@rune/document";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGraphic } from "../../features/projects/artboards.ts";
import { createEditorStore } from "../../store/editor-store.ts";
import { CanvasEnvContext } from "../canvas/env.ts";
import { NodeView } from "../canvas/NodeView.tsx";
import { NodeStyles } from "../canvas/node-styles.ts";
import { EditorStoreContext } from "../store-context.tsx";
import ContentsSection from "./ContentsSection.tsx";
import { insertContents, insertTable, linkNewBox, newParentPage, setData } from "./commands.ts";
import EditorialPanel from "./EditorialPanel.tsx";
import PageSection from "./PageSection.tsx";
import StorySection from "./StorySection.tsx";
import { editorialState, oneCell } from "./state.ts";
import TableSection from "./TableSection.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function setup() {
  const store = createEditorStore({
    doc: createGraphic("Book", { width: 600, height: 800 }),
    save: async () => {},
    autosaveMs: 1_000_000,
    mode: "advanced",
  });
  const show = (ui: ReactNode) =>
    act(() =>
      root.render(<EditorStoreContext.Provider value={store}>{ui}</EditorStoreContext.Provider>),
    );
  const doc = () => store.getState().doc;
  const node = (id: string) => doc().nodes[id]!;
  return { store, show, doc, node, pageId: doc().pageOrder[0]! };
}
const named = (name: string) => {
  const found = [...host.querySelectorAll<HTMLElement>("button, input, select, textarea")].find(
    (el) =>
      (el.getAttribute("aria-label") ?? el.closest("label")?.textContent ?? el.textContent ?? "")
        .trim()
        .startsWith(name),
  );
  if (!found) throw new Error(`No control "${name}" in ${host.textContent}`);
  return found;
};
const click = (name: string) => act(() => named(name).click());

describe("editorial panels", () => {
  it("change a table and its cells", () => {
    const { store, show, node } = setup();
    let id = "";
    act(() => {
      id = insertTable(store, [
        ["A", "B"],
        ["1", "2"],
      ])!;
    });
    show(<TableSection node={node(id)} />);
    click("Header column");
    click("Edit cells");
    expect(editorialState(store).getState().cells).toEqual(oneCell(id, 0, 0));
    click("Italic");
    const { table } = (node(id) as { props: { table: import("@rune/document").Table } }).props;
    expect(table.headerColumn).toBe(true);
    expect(table.rows[0]!.cells[0]!.look).toMatchObject({ italic: true });
    click("New style");
    expect(host.textContent).toContain("Style 1");
  });

  it("show linked text, contents and the page's parent", () => {
    const { store, show, doc, node, pageId } = setup();
    const section = node(doc().pages[pageId]!.rootId).children[0]!;
    const id = createId("n");
    act(() => {
      store.getState().dispatch(
        [
          {
            type: "node.insert",
            params: { parentId: section, node: { id, type: "text", props: { text: "Words" } } },
          },
        ],
        { label: "t" },
      );
      linkNewBox(store, id, pageId, { x: 0, y: 100 });
    });
    show(<StorySection node={node(id)} />);
    expect(host.textContent).toContain("Box 1 of 2");
    click("Hyphenate");
    expect(node(id).props).toMatchObject({ hyphenate: true });
    click("Unlink");
    expect(doc().flows).toBeUndefined();

    let contents = "";
    act(() => {
      contents = insertContents(store)!;
    });
    show(<ContentsSection node={node(contents)} />);
    click("Page numbers");
    expect(node(contents).props).toMatchObject({ contents: { numbers: false } });

    act(() => {
      newParentPage(store, [pageId]);
    });
    show(<PageSection pageIds={[pageId]} />);
    click("Hide Page number");
    expect(Object.values(doc().pages[pageId]!.parent!.overrides!)).toEqual([{ hidden: true }]);
    click("Page number: follow the parent again");
    expect(doc().pages[pageId]!.parent!.overrides).toBeUndefined();
  });

  it("offer the columns of the data", () => {
    const { store, show, doc } = setup();
    act(() => {
      setData(store, { name: "guests.csv", columns: ["Name"], rows: [["Ada"], ["Lin"]] });
    });
    show(<EditorialPanel onClose={() => {}} />);
    click("Next record");
    expect(host.textContent).toContain("Record 1 of 2");
    click("Name");
    expect(JSON.stringify(doc().nodes)).toContain("{{Name}}");
    expect(named("Export 2 designs")).toBeTruthy();
  });
});

it("draws made elements on the canvas as they are published", () => {
  const { store, show, doc, pageId } = setup();
  act(() => {
    insertTable(store, [
      ["Head", "B"],
      ["{{page}}", "2"],
    ]);
    insertContents(store);
    newParentPage(store, [pageId]);
  });
  const env = { styles: new NodeStyles(document), urls: new Map<string, string>() };
  show(
    <CanvasEnvContext.Provider value={env}>
      <NodeView id={doc().pages[pageId]!.rootId} />
    </CanvasEnvContext.Provider>,
  );
  const plain = (html: string) => {
    const box = document.createElement("div");
    box.innerHTML = html;
    return [...box.querySelectorAll("*")]
      .filter((el) => el.localName !== "body")
      .map((el) => `${el.localName}|${el.textContent}`);
  };
  const tree = renderPage(composeDocument(doc()), outputPages(doc())[0]!, { mode: "canvas" });
  const published = plain(toHtml(tree.children));
  const canvas = plain(host.innerHTML);
  expect(published.filter((x) => x.startsWith("t"))).not.toHaveLength(0);
  expect(canvas.slice(-published.length)).toEqual(published);
});
