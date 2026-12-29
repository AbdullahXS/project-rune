/** Text that runs on: its boxes, what does not fit, fields and footnotes. */
import { compose } from "@rune/compiler";
import { flowOf, type RuneNode } from "@rune/document";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { dayOf } from "../../licences/check.ts";
import { shownDoc } from "../../store/editor-store.ts";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { PanelSection, Row } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { addBox, addPagesToFit, canLink, insertField, kindOf, unlinkBox } from "./commands.ts";
import { Check } from "./parts.tsx";
import { useShown } from "./shown.ts";

export default function StorySection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const flow = useEditor((s) => flowOf(s.doc, node.id));
  const kind = useEditor((s) => kindOf(s.doc, node.id));
  const linkable = useEditor((s) => canLink(s.doc, node.id));
  const head = useEditor((s) => s.doc.nodes[flow?.boxes[0] ?? node.id]);
  const columns = useEditor((s) => s.doc.data?.columns);
  const overset = useShown(() =>
    compose(shownDoc(store.getState())).overset.has(flow?.boxes.at(-1) ?? node.id),
  );
  const [problem, setProblem] = useState<string | null>(null);
  const words = node.type === "text" || node.type === "heading";
  if (!kind && !words) return null;
  const props = (next: Record<string, unknown>, label: string, unset?: string[]) =>
    run(
      store,
      [
        {
          type: "node.updateProps",
          params: { nodeId: head!.id, props: next, ...(unset && { unset }) },
        },
      ],
      label,
    );
  const own = (head?.type === "text" || head?.type === "heading" ? head.props : {}) as {
    onGrid?: boolean;
    hyphenate?: boolean;
  };
  return (
    <PanelSection
      id="story"
      title={words ? "Text flow" : "Table flow"}
      actions={
        words ? (
          <Menu
            trigger={
              <RacButton className="ct-icon" aria-label="Insert field">
                <Plus size={16} strokeWidth={1.5} aria-hidden />
              </RacButton>
            }
          >
            <MenuItem id="page" onAction={() => insertField(store, "page")}>
              Page number
            </MenuItem>
            <MenuItem id="pages" onAction={() => insertField(store, "pages")}>
              Number of pages
            </MenuItem>
            <MenuItem id="heading" onAction={() => insertField(store, "heading")}>
              Heading of the page
            </MenuItem>
            {head?.type === "text" ? (
              <MenuItem id="note" onAction={() => insertField(store, "note: Footnote")}>
                Footnote
              </MenuItem>
            ) : null}
            <MenuItem id="date" onAction={() => insertField(store, `date: ${dayOf(new Date())}`)}>
              Date
            </MenuItem>
            <MenuItem id="number" onAction={() => insertField(store, "number: 1000")}>
              Number
            </MenuItem>
            <MenuItem id="price" onAction={() => insertField(store, "price: 100 EUR")}>
              Price
            </MenuItem>
            {(columns ?? []).map((name) => (
              <MenuItem key={name} id={`column:${name}`} onAction={() => insertField(store, name)}>
                {name}
              </MenuItem>
            ))}
          </Menu>
        ) : null
      }
    >
      {words ? (
        <Row>
          <Check
            label="Baseline grid"
            isOn={own.onGrid ?? false}
            onChange={(on) =>
              on ? props({ onGrid: true }, "Baseline grid") : props({}, "Baseline grid", ["onGrid"])
            }
          />
          {head?.type === "text" ? (
            <Check
              label="Hyphenate"
              isOn={own.hyphenate ?? false}
              onChange={(on) => props({ hyphenate: on }, "Hyphenate")}
            />
          ) : null}
        </Row>
      ) : null}
      {linkable ? (
        <>
          {flow ? (
            <p className="ed-fact">
              Box {flow.boxes.indexOf(node.id) + 1} of {flow.boxes.length}
              {overset ? <strong> Text does not fit</strong> : null}
            </p>
          ) : null}
          <div className="ed-buttons">
            <Button onPress={() => addBox(store, node.id)}>Add box</Button>
            <Button
              onPress={() => {
                const { added, fits } = addPagesToFit(store, node.id);
                setProblem(
                  added === 0 && !overset
                    ? "Everything fits."
                    : fits
                      ? null
                      : "The text is longer than a project can hold.",
                );
              }}
            >
              Add pages to fit
            </Button>
            {flow ? <Button onPress={() => unlinkBox(store, node.id)}>Unlink</Button> : null}
          </div>
        </>
      ) : null}
      {problem ? (
        <p className="ed-fact" role="status">
          {problem}
        </p>
      ) : null}
    </PanelSection>
  );
}
