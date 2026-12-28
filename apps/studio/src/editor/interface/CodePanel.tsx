/** The selection for developers. Nothing here changes the design. */
import type { RuneNode } from "@rune/document";
import { Check, Copy } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { Segmented } from "../../ui/primitives.tsx";
import { getBridge } from "../bridge.ts";
import { IconAction } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { between, cssOf, measurements, tokensOf, withInside } from "./code-model.ts";
import "./interface.css";

function Block({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch (error) {
      reportError(error, "Copy code");
    }
  };
  return (
    <section aria-label={title}>
      <header className="nf-head">
        <h3>{title}</h3>
        <span role="status" className="nf-note">
          {copied ? "Copied" : ""}
        </span>
        <IconAction
          label={`Copy ${title}`}
          icon={copied ? Check : Copy}
          onPress={() => void copy()}
        />
      </header>
      {children}
    </section>
  );
}

const Facts = ({ facts }: { facts: readonly (readonly [string, string])[] }) => (
  <dl>
    {facts.map(([name, value]) => (
      <div key={name} style={{ display: "contents" }}>
        <dt>{name}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);
const lines = (facts: readonly (readonly [string, string])[]) =>
  facts.map(([name, value]) => `${name}: ${value}`).join("\n");

export default function CodePanel() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const selected = useEditor((s) => s.selected);
  const pageId = useEditor((s) => s.activePageId);
  const viewport = useEditor((s) => s.viewport);
  const [scope, setScope] = useState<"one" | "all">("one");
  const [sizes, setSizes] = useState<[string, string][]>([]);
  const nodes = useMemo(() => {
    const ids = selected.length > 0 ? selected : [doc.pages[pageId]?.rootId ?? ""];
    return ids.map((id) => doc.nodes[id]).filter((n): n is RuneNode => n !== undefined);
  }, [doc, selected, pageId]);
  const shown = useMemo(
    () =>
      scope === "one"
        ? nodes
        : [...new Map(nodes.flatMap((n) => withInside(doc, n.id)).map((n) => [n.id, n])).values()],
    [doc, nodes, scope],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: the canvas lays out again after these change
  useEffect(() => {
    // The canvas draws first; its boxes are read in the frame after.
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const bridge = getBridge(store);
        const [a, b] = nodes;
        const rect = a && (a.type === "root" ? bridge?.pageRect() : bridge?.rect(a.id));
        if (!bridge || !a || !rect) return setSizes([]);
        const other = b && bridge.rect(b.id);
        if (other) {
          const { across, down } = between(rect, other);
          return setSizes([
            ...(across === null
              ? []
              : [["Between, across", `${Math.round(across)}px`] as [string, string]]),
            ...(down === null
              ? []
              : [["Between, down", `${Math.round(down)}px`] as [string, string]]),
          ]);
        }
        const parent = a.parentId ? doc.nodes[a.parentId] : undefined;
        const around =
          parent && (parent.type === "root" ? bridge.pageRect() : bridge.rect(parent.id));
        setSizes(measurements(rect, bridge.box(a.id), around ?? null, bridge.style(a.id)));
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [store, doc, nodes, viewport]);

  const css = useMemo(() => cssOf(doc, shown), [doc, shown]);
  const tokens = useMemo(() => tokensOf(doc, shown), [doc, shown]);
  return (
    <div className="cd">
      <Segmented
        label="Scope"
        value={scope}
        options={[
          { id: "one", label: nodes[0]?.type === "root" ? "Page" : "Selection" },
          { id: "all", label: "With contents" },
        ]}
        onChange={setScope}
      />
      {sizes.length > 0 ? (
        <Block title="Measurements" text={lines(sizes)}>
          <Facts facts={sizes} />
        </Block>
      ) : null}
      {css ? (
        <Block title="CSS" text={css}>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a long block must scroll by keyboard */}
          <pre tabIndex={0}>{css}</pre>
        </Block>
      ) : null}
      {tokens.length > 0 ? (
        <Block title="Tokens" text={tokens.map((t) => `${t.path}: ${t.value}`).join("\n")}>
          <dl>
            {tokens.map((t) => (
              <div key={`${t.path} ${t.value}`} style={{ display: "contents" }}>
                <dt>{t.path}</dt>
                <dd className="cd-token">
                  {t.swatch ? (
                    <span className="md-chip" style={{ background: t.swatch }} aria-hidden />
                  ) : null}
                  {t.value}
                </dd>
              </div>
            ))}
          </dl>
        </Block>
      ) : null}
    </div>
  );
}
