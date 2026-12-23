import { fontFaceCss } from "@rune/compiler";
import { type FontAsset, FontTokenSchema, type VisualDNA } from "@rune/document";
import { TYPE_PAIRINGS } from "@rune/presets";
import { Plus, Trash2, Upload } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { FONT_ACCEPT, importFont } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { DeleteTokenDialog } from "./DeleteTokenDialog.tsx";
import { KEY_RE, uniqueKey } from "./dna-model.ts";
import { cssFamily, fontsHref, useFontLink } from "./fonts-loader.ts";
import { ErrorLine, NameInput, NumInput, SelectInput } from "./inputs.tsx";
import { useDna, useDnaActions } from "./use-dna.ts";

type Font = VisualDNA["font"][string];
type Text = VisualDNA["text"][string];

const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];
const FALLBACKS = ["sans-serif", "serif", "monospace", "system-ui"] as const;
const TRANSFORMS = ["none", "uppercase", "lowercase", "capitalize"] as const;

const FAMILY_SUGGESTIONS = [
  ...new Set(
    TYPE_PAIRINGS.flatMap((p) => [p.display.family, p.body.family, p.mono?.family ?? ""]).filter(
      Boolean,
    ),
  ),
].sort();

function parseWeights(text: string): number[] | null {
  const parts = text
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  return parts.length > 0 && FontTokenSchema.shape.weights.safeParse(parts).success
    ? [...new Set(parts)].sort((a, b) => a - b)
    : null;
}

/** A family name the token accepts, taken from the file's name. */
const familyFor = (asset: FontAsset) =>
  asset.name
    .replace(/[^A-Za-z0-9 -]+/g, " ")
    .trim()
    .slice(0, 80) || "Uploaded font";

function FontRow({ name }: { name: string }) {
  const dna = useDna();
  const actions = useDnaActions();
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const listId = useId();
  const font = dna.font[name] as Font;
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const fontAssets = Object.values(assets).filter((a): a is FontAsset => a.kind === "font");
  const [familyDraft, setFamilyDraft] = useState(font.family);
  const [weightsText, setWeightsText] = useState(font.weights.join(", "));

  const save = (next: Font) => {
    const parsed = FontTokenSchema.safeParse(next);
    setError(
      parsed.success
        ? actions.upsert("font", name, parsed.data)
        : "Family: letters, numbers, spaces and hyphens only (max 80).",
    );
  };

  const applyFile = (asset: FontAsset) => {
    const family = familyFor(asset);
    setFamilyDraft(family);
    save({ ...font, source: "asset", assetId: asset.id, family });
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
    applyFile(result.asset as FontAsset);
  };

  return (
    <li className="dna-row dna-row-font">
      <NameInput
        label={`Font name ${name}`}
        value={name}
        onError={setError}
        validate={(v) =>
          !KEY_RE.test(v)
            ? "Start with a letter; use letters, numbers, - or _."
            : Object.hasOwn(dna.font, v)
              ? `A font named “${v}” already exists.`
              : null
        }
        onCommit={(next) => setError(actions.rename("font", name, next))}
      />
      <input
        className="input dna-family"
        aria-label={`Family of ${name}`}
        list={listId}
        value={familyDraft}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setFamilyDraft(e.target.value);
          if (FontTokenSchema.shape.family.safeParse(e.target.value).success) {
            save({ ...font, family: e.target.value });
          } else setError("Family: letters, numbers, spaces and hyphens only (max 80).");
        }}
        onBlur={() => {
          setFamilyDraft(font.family);
          setError(null);
        }}
      />
      <datalist id={listId}>
        {FAMILY_SUGGESTIONS.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      <SelectInput
        label={`Source of ${name}`}
        value={font.source}
        options={[
          { value: "google", label: "Google Fonts" },
          { value: "system", label: "System" },
          ...(fontAssets.length > 0 || font.source === "asset"
            ? [{ value: "asset" as const, label: "Uploaded" }]
            : []),
        ]}
        onChange={(source) => {
          if (source === "asset") {
            if (fontAssets[0]) applyFile(fontAssets[0]);
          } else {
            const { assetId: _assetId, ...rest } = font;
            save({ ...rest, source });
          }
        }}
      />
      {font.source === "asset" ? (
        <SelectInput
          label={`Font file of ${name}`}
          value={font.assetId ?? ""}
          options={fontAssets.map((a) => ({ value: a.id, label: a.name }))}
          onChange={(id) => {
            const asset = fontAssets.find((a) => a.id === id);
            if (asset) applyFile(asset);
          }}
        />
      ) : null}
      <IconButton
        icon={Upload}
        label={`Upload a font file for ${name}`}
        onPress={() => void upload()}
      />
      <SelectInput
        label={`Fallback of ${name}`}
        value={font.fallback}
        options={FALLBACKS.map((f) => ({ value: f, label: f }))}
        onChange={(fallback) => save({ ...font, fallback })}
      />
      <input
        className="input dna-weights"
        aria-label={`Weights of ${name}`}
        value={weightsText}
        spellCheck={false}
        onChange={(e) => {
          setWeightsText(e.target.value);
          const w = parseWeights(e.target.value);
          if (w) {
            setError(null);
            save({ ...font, weights: w });
          } else setError("Weights: 100–900 in steps of 100, e.g. 400, 700.");
        }}
        onBlur={() => setWeightsText(font.weights.join(", "))}
      />
      <IconButton icon={Trash2} label={`Delete font ${name}`} onPress={() => setDeleting(true)} />
      <ErrorLine message={error} />
      {deleting ? (
        <DeleteTokenDialog group="font" tokenKey={name} onClose={() => setDeleting(false)} />
      ) : null}
    </li>
  );
}

function TextRow({ name }: { name: string }) {
  const dna = useDna();
  const actions = useDnaActions();
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const t = dna.text[name] as Text;
  const font = dna.font[t.font];

  const save = (next: Text) => setError(actions.upsert("text", name, next));
  const patch = (p: Partial<Text>) => save({ ...t, ...p });

  return (
    <li className="dna-text-row">
      <div className="dna-row dna-row-text">
        <NameInput
          label={`Text style name ${name}`}
          value={name}
          onError={setError}
          validate={(v) =>
            !KEY_RE.test(v)
              ? "Start with a letter; use letters, numbers, - or _."
              : Object.hasOwn(dna.text, v)
                ? `A text style named “${v}” already exists.`
                : null
          }
          onCommit={(next) => setError(actions.rename("text", name, next))}
        />
        <SelectInput
          label={`Font of ${name}`}
          value={t.font}
          options={Object.keys(dna.font).map((k) => ({ value: k, label: k }))}
          onChange={(f) => patch({ font: f })}
        />
        <NumInput
          label={`Size of ${name}`}
          value={t.size}
          min={6}
          max={400}
          onError={setError}
          onChange={(size) => patch({ size })}
        />
        <NumInput
          label={`Line height of ${name}`}
          value={t.lineHeight}
          min={0.5}
          max={4}
          step={0.05}
          onError={setError}
          onChange={(lineHeight) => patch({ lineHeight })}
        />
        <SelectInput
          label={`Weight of ${name}`}
          value={t.weight}
          options={WEIGHTS.map((w) => ({ value: w, label: String(w) }))}
          onChange={(weight) => patch({ weight })}
        />
        <NumInput
          label={`Letter spacing of ${name} (em)`}
          value={t.letterSpacing ?? 0}
          min={-0.2}
          max={1}
          step={0.01}
          onError={setError}
          onChange={(letterSpacing) => patch({ letterSpacing })}
        />
        <SelectInput
          label={`Transform of ${name}`}
          value={t.transform ?? "none"}
          options={TRANSFORMS.map((x) => ({ value: x, label: x }))}
          onChange={(transform) => patch({ transform })}
        />
        <IconButton
          icon={Trash2}
          label={`Delete text style ${name}`}
          onPress={() => setDeleting(true)}
        />
      </div>
      <p
        className="dna-specimen"
        data-testid={`specimen-${name}`}
        style={{
          fontFamily: font ? cssFamily(font.family, font.fallback) : undefined,
          fontSize: Math.min(t.size, 56),
          lineHeight: t.lineHeight,
          fontWeight: t.weight,
          letterSpacing: `${t.letterSpacing ?? 0}em`,
          textTransform: t.transform ?? "none",
        }}
      >
        The quick brown fox jumps over the lazy dog
        {t.size > 56 ? <small> (shown at 56px)</small> : null}
      </p>
      <ErrorLine message={error} />
      {deleting ? (
        <DeleteTokenDialog group="text" tokenKey={name} onClose={() => setDeleting(false)} />
      ) : null}
    </li>
  );
}

export function TypographySection() {
  const dna = useDna();
  const actions = useDnaActions();
  const [error, setError] = useState<string | null>(null);
  const href = useMemo(
    () =>
      fontsHref(
        Object.values(dna.font)
          .filter((f) => f.source === "google")
          .map((f) => ({ family: f.family, weights: f.weights })),
      ),
    [dna.font],
  );
  useFontLink(href);
  // Specimens live in this document, so uploaded faces are declared here too.
  const doc = useEditor((s) => s.doc);
  const urls = useAssetUrls(doc.assets);
  const faces = fontFaceCss(doc, (id) => urls.get(id));

  const addFont = () => {
    const key = uniqueKey(dna.font, "font");
    setError(
      actions.upsert(
        "font",
        key,
        { family: "Inter", source: "google", weights: [400, 700], fallback: "sans-serif" },
        false,
      ),
    );
  };
  const addText = () => {
    const font = Object.keys(dna.font)[0];
    if (!font) {
      setError("Add a font first.");
      return;
    }
    const key = uniqueKey(dna.text, "style");
    setError(actions.upsert("text", key, { font, size: 16, lineHeight: 1.5, weight: 400 }, false));
  };

  return (
    <section className="dna-section" aria-labelledby="dna-type">
      <header className="dna-section-head">
        <h3 id="dna-type">Fonts</h3>
        <Button onPress={addFont}>
          <Plus size={14} aria-hidden /> Add font
        </Button>
      </header>
      <ErrorLine message={error} />
      {faces ? <style>{faces}</style> : null}
      <ul className="dna-rows">
        {Object.keys(dna.font).map((k) => (
          <FontRow key={k} name={k} />
        ))}
      </ul>
      <header className="dna-section-head">
        <h3>Text styles</h3>
        <Button onPress={addText}>
          <Plus size={14} aria-hidden /> Add style
        </Button>
      </header>
      <ul className="dna-rows">
        {Object.keys(dna.text).map((k) => (
          <TextRow key={k} name={k} />
        ))}
      </ul>
    </section>
  );
}
