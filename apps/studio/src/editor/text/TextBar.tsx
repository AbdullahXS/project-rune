/** The small bar above a text while it is edited. It lives beside the canvas, never in the page. */
import { type RuneNode, SafeHrefSchema } from "@rune/document";
import {
  Bold,
  Check,
  Ellipsis,
  Italic,
  Link as LinkIcon,
  RemoveFormatting,
  Strikethrough,
  Subscript,
  Superscript,
  Underline,
  Unlink,
} from "lucide-react";
import { type KeyboardEvent, memo, useEffect, useId, useState } from "react";
import { setTextBar } from "../canvas/text-bar.ts";
import { ColourField } from "../colour/ColourField.tsx";
import { IconAction, IconChoice, IconToggle, PopoverButton } from "../controls/index.tsx";
import { linkTargets } from "../inspector/LinkField.tsx";
import { StyleContext } from "../inspector/style-context.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { ALIGNS, ListToggles, SizeNumber } from "./AdvancedText.tsx";
import { FontButton } from "./FontBrowser.tsx";
import { linkAround } from "./look.ts";
import type { RichEdit, ToggleKind } from "./rich-edit.ts";
import { textSession, toggleFormat, useTextSession } from "./session.ts";
import { useNodeCtx, useTypeCtx } from "./use-type.ts";
import { chosen, one } from "./values.tsx";
import "./text.css";

function LinkForm({ session, close }: { session: RichEdit; close: () => void }) {
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const around = linkAround(session.value().runs, session.range()[0]);
  const look = session.look().href;
  const now = typeof look === "string" ? look : (around?.href ?? "");
  const [href, setHref] = useState(now);
  const [bad, setBad] = useState(false);
  const id = useId();
  const [from, to] = session.range();
  const nothing = from === to && !around;
  const done = (value: string | null) => {
    session.link(value);
    close();
    session.focus();
  };
  return (
    <form
      className="tx-link"
      onSubmit={(e) => {
        e.preventDefault();
        const text = href.trim();
        if (!text) return done(null);
        // "example.com" means the site of that name.
        const full = /^[\w-]+(\.[\w-]+)+([/?#]|$)/.test(text) ? `https://${text}` : text;
        const parsed = SafeHrefSchema.safeParse(full);
        if (parsed.success) done(parsed.data);
        else setBad(true);
      }}
    >
      <input
        // biome-ignore lint/a11y/noAutofocus: the field appears because an address is wanted
        autoFocus
        className="input"
        aria-label="Link address"
        aria-invalid={bad || undefined}
        aria-describedby={bad ? `${id}-bad` : undefined}
        list={`${id}-pages`}
        placeholder={nothing ? "Select words first" : "https:// or a page"}
        disabled={nothing}
        value={href}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setHref(e.target.value);
          setBad(false);
        }}
      />
      <datalist id={`${id}-pages`}>
        {linkTargets(doc, pageId).map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </datalist>
      {bad ? (
        <span id={`${id}-bad`} role="alert" className="tx-bad">
          Not an address
        </span>
      ) : null}
      <button type="submit" className="ct-icon" aria-label="Apply link" disabled={nothing}>
        <Check size={16} strokeWidth={1.5} aria-hidden />
      </button>
      {now ? <IconAction label="Remove link" icon={Unlink} onPress={() => done(null)} /> : null}
    </form>
  );
}

const FORMATS: { kind: ToggleKind; label: string; hint: string; icon: typeof Bold }[] = [
  { kind: "bold", label: "Bold", hint: "Ctrl+B", icon: Bold },
  { kind: "italic", label: "Italic", hint: "Ctrl+I", icon: Italic },
  { kind: "underline", label: "Underline", hint: "Ctrl+U", icon: Underline },
];

function Bar({ session, node }: { session: RichEdit; node: RuneNode }) {
  const store = useEditorStore();
  const { linking } = useTextSession();
  const ctx = useTypeCtx(useNodeCtx(node));
  const look = session.look();
  const line = ctx.effective("textDecoration") ?? "";
  const on: Record<ToggleKind, boolean> = {
    bold:
      look.weight === "mixed" ? false : Number(look.weight ?? ctx.effective("fontWeight")) >= 600,
    italic:
      look.italic === "mixed" ? false : (look.italic ?? ctx.effective("fontStyle") === "italic"),
    underline: look.underline === true || line.includes("underline"),
    strike: look.strike === true || line.includes("line-through"),
  };
  const setLinking = (linking: boolean) => textSession(store).setState({ linking });
  const act = (fn: () => void) => {
    fn();
    session.focus();
  };
  const highlight = look.highlight === "mixed" ? undefined : look.highlight;
  const onKeyDown = (e: KeyboardEvent) => {
    // Keys pressed here are not commands for the canvas.
    e.stopPropagation();
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === "Escape") {
      setLinking(false);
      session.focus();
    } else if (mod && e.key.toLowerCase() === "z" && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      session.step(e.shiftKey ? 1 : -1);
    }
  };
  return (
    <StyleContext.Provider value={ctx}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: keeps keys of its tools from the canvas */}
      <div className="tx-bar" data-text-tools="" onKeyDown={onKeyDown}>
        {linking ? (
          <LinkForm session={session} close={() => setLinking(false)} />
        ) : (
          <>
            <div className="tx-bar-font">
              <FontButton ctx={ctx} />
            </div>
            <div className="tx-bar-size">
              <SizeNumber ctx={ctx} />
            </div>
            <span className="tx-sep" aria-hidden />
            {FORMATS.map((f) => (
              <IconToggle
                key={f.kind}
                label={f.label}
                hint={f.hint}
                icon={f.icon}
                isOn={on[f.kind]}
                onChange={() => act(() => toggleFormat(store, session, f.kind))}
              />
            ))}
            <div className="tx-bar-colour">
              <ColourField
                label="Text colour"
                value={
                  ctx.mixed("color")
                    ? undefined
                    : (ctx.resolve("color").value as string | undefined)
                }
                effective={ctx.effective("color")}
                none={false}
                onPick={(c) => ctx.apply(one("color", c), "Text colour", "color")}
                onError={() => {}}
              />
            </div>
            <span className="tx-sep" aria-hidden />
            <IconChoice
              label="Align"
              value={chosen<(typeof ALIGNS)[number]["id"]>(ctx, "textAlign")}
              options={ALIGNS.slice(0, 3)}
              onChange={(v) => act(() => ctx.apply(one("textAlign", v), "Align text", "textAlign"))}
            />
            {node.type === "text" ? <ListToggles ctx={ctx} /> : null}
            <span className="tx-sep" aria-hidden />
            <IconToggle
              label="Link"
              hint="Ctrl+K"
              icon={LinkIcon}
              isOn={look.href !== undefined}
              onChange={() => setLinking(true)}
            />
            <PopoverButton
              label="More formatting"
              className="ct-icon"
              width={220}
              button={<Ellipsis size={16} strokeWidth={1.5} aria-hidden />}
            >
              <div className="ct-icons">
                <IconToggle
                  label="Strikethrough"
                  hint="Ctrl+Shift+X"
                  icon={Strikethrough}
                  isOn={on.strike}
                  onChange={() => toggleFormat(store, session, "strike")}
                />
                <IconToggle
                  label="Superscript"
                  icon={Superscript}
                  isOn={look.script === "super"}
                  onChange={(yes) =>
                    session.format({ script: yes ? "super" : null }, "Superscript")
                  }
                />
                <IconToggle
                  label="Subscript"
                  icon={Subscript}
                  isOn={look.script === "sub"}
                  onChange={(yes) => session.format({ script: yes ? "sub" : null }, "Subscript")}
                />
                <IconAction
                  label="Clear formatting"
                  icon={RemoveFormatting}
                  onPress={() => session.clear()}
                />
              </div>
              <div className="ct-row">
                <span className="ct-caption">Highlight</span>
                <ColourField
                  label="Highlight"
                  value={highlight}
                  effective={look.highlight === "mixed" ? "Mixed" : "transparent"}
                  onPick={(c) =>
                    session.format(
                      { highlight: c === "transparent" ? null : c },
                      "Highlight",
                      "highlight",
                    )
                  }
                  onError={() => {}}
                />
              </div>
            </PopoverButton>
          </>
        )}
      </div>
    </StyleContext.Provider>
  );
}

function TextBar({ nodeId }: { nodeId: string }) {
  const { session } = useTextSession();
  const node = useEditor((s) => s.doc.nodes[nodeId]);
  // Undo from a menu or deleting takes the text away under the edit.
  useEffect(() => {
    if (session && !node) session.end(false);
  }, [session, node]);
  return session?.nodeId === nodeId && node ? (
    <Bar key={nodeId} session={session} node={node} />
  ) : null;
}

setTextBar(memo(TextBar) as unknown as typeof TextBar);
