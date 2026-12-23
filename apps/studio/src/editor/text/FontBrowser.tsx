/** Every family set in itself; pointing at one tries it on the canvas. */
import type { FontAsset } from "@rune/document";
import { Check, ChevronDown, Search, Upload } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { FONT_ACCEPT, importFont } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import { IconAction, PopoverButton } from "../controls/index.tsx";
import { cssFamily } from "../dna/fonts-loader.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { endPreview, previewFamily } from "./canvas-preview.ts";
import { loadFamily } from "./font-preview.ts";
import {
  type Family,
  type FontKind,
  familyOfAsset,
  fontFor,
  fontGroups,
  KINDS,
  nearestWeight,
  recentFonts,
  rememberFont,
} from "./fonts.ts";
import { fontKeyOf, numberOf, type TypeCtx } from "./use-type.ts";

const nameOf = (f: Family) => `${f.source}:${f.family}`;

function FamilyRow({
  family,
  id,
  current,
  active,
  onPick,
  onPoint,
}: {
  family: Family;
  id: string;
  current: boolean;
  active: boolean;
  onPick: () => void;
  onPoint: () => void;
}) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      loadFamily(family);
      watch.disconnect();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [family]);
  useEffect(() => {
    if (active) row.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the search field keeps the keyboard
    // biome-ignore lint/a11y/useFocusableInteractive: the search field points here with aria-activedescendant
    <div
      ref={row}
      id={id}
      role="option"
      aria-selected={current}
      aria-label={family.family}
      data-active={active ? "" : undefined}
      className="tx-family"
      onClick={onPick}
      onPointerMove={() => !active && onPoint()}
    >
      <span style={{ fontFamily: cssFamily(family.family, family.fallback) }}>{family.family}</span>
      {current ? (
        <Check size={14} strokeWidth={1.75} aria-hidden />
      ) : (
        <small>{family.weights.length > 1 ? family.weights.length : ""}</small>
      )}
    </div>
  );
}

function FontList({ ctx, close }: { ctx: TypeCtx; close: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<FontKind | null>(null);
  const [recent] = useState(recentFonts);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const groups = useMemo(() => fontGroups(doc, recent, search, kind), [doc, recent, search, kind]);
  const flat = groups.flatMap((g) => g.families);
  const now = ctx.dna.font[fontKeyOf(ctx) ?? ""];
  const ids = ctx.nodes.map((n) => n.id);

  useEffect(() => endPreview, []);

  const pick = (family: Family) => {
    endPreview();
    const { ref, ops, key } = fontFor(ctx.dna, family);
    const weight = numberOf(ctx, "fontWeight");
    const fits = weight === undefined || family.weights.includes(weight);
    // A weight the new family does not have would be drawn as a fake one.
    const next = fits ? undefined : nearestWeight(family.weights, weight);
    const font = ctx.dna.font[key];
    const needed = next ?? weight;
    const load =
      font && needed && !font.weights.includes(needed) && family.weights.includes(needed)
        ? [
            {
              type: "token.upsert",
              params: {
                group: "font",
                key,
                value: { ...font, weights: [...font.weights, needed].sort((a, b) => a - b) },
              },
            },
          ]
        : [];
    const problem = ctx.applyWith(
      [...ops, ...load],
      { set: { fontFamily: ref, ...(next && { fontWeight: next }) } },
      "Font",
      "font",
    );
    setError(problem);
    if (problem) return;
    rememberFont(family);
    close();
  };
  const point = (at: number) => {
    setActive(at);
    const family = flat[at];
    if (family && !ctx.ranged) previewFamily(ids, family);
  };
  const upload = async () => {
    const file = await getPlatform().files.open(FONT_ACCEPT);
    if (!file) return;
    const result = await importFont(file);
    if (!result.ok) return setError(result.message);
    const added = store
      .getState()
      .dispatch([{ type: "asset.add", params: { asset: result.asset } }], { label: "Add font" });
    if (!added.ok) return setError(added.error.message);
    pick(familyOfAsset(result.asset as FontAsset));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step && flat.length > 0) {
      e.preventDefault();
      point(Math.min(flat.length - 1, Math.max(0, active + step)));
    } else if (e.key === "Enter") {
      const family = flat[Math.max(active, 0)];
      if (family) pick(family);
    }
  };

  let index = -1;
  return (
    <>
      <div className="tx-search">
        <Search size={14} strokeWidth={1.5} aria-hidden />
        <input
          // biome-ignore lint/a11y/noAutofocus: opening the list is the wish to search it
          autoFocus
          className="input"
          role="combobox"
          aria-label="Search fonts"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          placeholder="Search"
          value={search}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setSearch(e.target.value);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
        />
        <IconAction label="Upload a font" icon={Upload} onPress={() => void upload()} />
      </div>
      <div className="tx-kinds" role="radiogroup" aria-label="Kind">
        {[{ id: null, label: "All" }, ...KINDS].map((k) => (
          // biome-ignore lint/a11y/useSemanticElements: one word in a single choice
          <button
            key={k.label}
            type="button"
            role="radio"
            aria-checked={kind === k.id}
            onClick={() => {
              setKind(k.id);
              setActive(-1);
            }}
          >
            {k.label}
          </button>
        ))}
      </div>
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
      <div
        className="tx-families"
        role="listbox"
        aria-label="Fonts"
        id={listId}
        tabIndex={-1}
        onPointerLeave={() => {
          setActive(-1);
          endPreview();
        }}
      >
        {groups.map((g) => (
          // biome-ignore lint/a11y/useSemanticElements: a group inside a listbox
          <div key={g.id} role="group" aria-label={g.label}>
            <p className="tx-group">{g.label}</p>
            {g.families.map((f) => {
              index += 1;
              const at = index;
              return (
                <FamilyRow
                  key={nameOf(f)}
                  id={`${listId}-${at}`}
                  family={f}
                  active={active === at}
                  current={now?.family === f.family && now.source === f.source}
                  onPick={() => pick(f)}
                  onPoint={() => point(at)}
                />
              );
            })}
          </div>
        ))}
        {flat.length === 0 ? <p className="tx-none">No fonts</p> : null}
      </div>
    </>
  );
}

export function FontButton({ ctx }: { ctx: TypeCtx }) {
  const font = ctx.dna.font[fontKeyOf(ctx) ?? ""];
  const [open, setOpen] = useState(0);
  useEffect(() => {
    if (font) loadFamily({ ...font, weights: font.weights });
  }, [font]);
  return (
    <PopoverButton
      key={open}
      label="Font"
      shows={ctx.mixed("fontFamily") ? "Mixed" : font?.family}
      width={300}
      button={
        <>
          <span className="tx-font-name">
            {ctx.mixed("fontFamily") ? "Mixed" : (font?.family ?? "Font")}
          </span>
          <ChevronDown size={12} aria-hidden />
        </>
      }
    >
      <FontList ctx={ctx} close={() => setOpen((n) => n + 1)} />
    </PopoverButton>
  );
}
