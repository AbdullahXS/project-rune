/** A table of contents: which text styles it lists and how the entries look. */
import type { Contents, RuneNode } from "@rune/document";
import { X } from "lucide-react";
import { run } from "../commands.ts";
import { AddAction, IconAction, NumberField, PanelSection, Row } from "../controls/index.tsx";
import { listTokens } from "../inspector/tokens-list.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Check, Choice, numberInput } from "./parts.tsx";

const INDENT = numberInput({ min: 0, max: 1000 });
const GAP = numberInput({ min: 0, max: 200 });

export default function ContentsSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const dna = useEditor((s) => s.doc.dna);
  if (node.type !== "frame" || !node.props.contents) return null;
  const { contents } = node.props;
  const styles = listTokens(dna, "text").map((t) => ({ id: t.path, label: t.key }));
  const set = (patch: Partial<Contents>, label = "Contents", group?: string) =>
    run(
      store,
      [
        {
          type: "node.updateProps",
          params: { nodeId: node.id, props: { contents: { ...contents, ...patch } } },
        },
      ],
      label,
      group && `contents:${node.id}:${group}`,
    );
  const level = (i: number, patch: Partial<Contents["levels"][number]>, group?: string) =>
    set(
      { levels: contents.levels.map((l, j) => (j === i ? { ...l, ...patch } : l)) },
      "Contents",
      group,
    );
  const free = styles.find((s) => !contents.levels.some((l) => l.style.token === s.id));
  return (
    <PanelSection
      id="contents"
      title="Contents"
      actions={
        free && contents.levels.length < 6 ? (
          <AddAction
            label="Add level"
            onPress={() =>
              set({
                levels: [
                  ...contents.levels,
                  {
                    ...contents.levels.at(-1),
                    style: { token: free.id },
                    indent: contents.levels.length * 16,
                  },
                ],
              })
            }
          />
        ) : null
      }
    >
      {contents.levels.map((l, i) => (
        <div key={l.style.token} className="ed-level">
          <Choice
            label={`Level ${i + 1}`}
            value={l.style.token}
            options={styles}
            onChange={(token) => level(i, { style: { token } })}
          />
          <Choice
            label="Looks like"
            value={l.look?.token ?? ""}
            options={[{ id: "", label: "Frame" }, ...styles]}
            onChange={(token) => {
              const { look: _look, ...rest } = l;
              set({
                levels: contents.levels.map((x, j) =>
                  j === i ? (token ? { ...rest, look: { token } } : rest) : x,
                ),
              });
            }}
          />
          <div className="ed-choice">
            <span className="field-label">Indent</span>
            <NumberField
              label={`Indent of level ${i + 1}`}
              value={l.indent ?? 0}
              {...INDENT}
              onCommit={(v) => v !== undefined && level(i, { indent: v }, `indent${i}`)}
            />
          </div>
          {contents.levels.length > 1 ? (
            <IconAction
              label={`Remove level ${i + 1}`}
              icon={X}
              onPress={() => set({ levels: contents.levels.filter((_, j) => j !== i) })}
            />
          ) : null}
        </div>
      ))}
      <Row>
        <Choice
          label="Leader"
          value={contents.leader ?? "dots"}
          options={[
            { id: "dots", label: "Dots" },
            { id: "line", label: "Line" },
            { id: "none", label: "None" },
          ]}
          onChange={(leader) => set({ leader })}
        />
        <div className="ed-choice">
          <span className="field-label">Gap</span>
          <NumberField
            label="Gap between entries"
            value={contents.gap ?? 0}
            {...GAP}
            onCommit={(v) => v !== undefined && set({ gap: v }, "Contents", "gap")}
          />
        </div>
      </Row>
      <Check
        label="Page numbers"
        isOn={contents.numbers !== false}
        onChange={(numbers) => set({ numbers })}
      />
    </PanelSection>
  );
}
