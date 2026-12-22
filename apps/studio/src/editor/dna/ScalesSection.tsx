import {
  EasingTokenSchema,
  ShadowTokenSchema,
  type TokenGroup,
  type VisualDNA,
} from "@rune/document";
import { Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { DeleteTokenDialog } from "./DeleteTokenDialog.tsx";
import { KEY_RE, sortedByValue, uniqueKey } from "./dna-model.ts";
import { ColorInput, ErrorLine, NameInput, NumInput, SelectInput } from "./inputs.tsx";
import { useDna, useDnaActions } from "./use-dna.ts";

type Shadow = VisualDNA["shadow"][string];
type Easing = VisualDNA["easing"][string];

function useNameValidator(group: TokenGroup) {
  const dna = useDna();
  return (label: string) => (v: string) =>
    !KEY_RE.test(v)
      ? "Start with a letter; use letters, numbers, - or _."
      : Object.hasOwn(dna[group] as Record<string, unknown>, v)
        ? `A ${label} named “${v}” already exists.`
        : null;
}

function Group({
  id,
  title,
  onAdd,
  addLabel,
  children,
}: {
  id: string;
  title: string;
  onAdd: () => void;
  addLabel: string;
  children: ReactNode;
}) {
  return (
    <section className="dna-section" aria-labelledby={id}>
      <header className="dna-section-head">
        <h3 id={id}>{title}</h3>
        <Button onPress={onAdd}>
          <Plus size={14} aria-hidden /> {addLabel}
        </Button>
      </header>
      {children}
    </section>
  );
}

interface NumericConfig {
  group: "space" | "radius" | "duration";
  title: string;
  singular: string;
  unit: string;
  max: number;
  int?: boolean;
  fallback: number;
  preview: (value: number) => ReactNode;
}

function NumericScale({ cfg }: { cfg: NumericConfig }) {
  const dna = useDna();
  const actions = useDnaActions();
  const validate = useNameValidator(cfg.group)(cfg.singular);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const table = dna[cfg.group] as Record<string, number>;

  return (
    <Group
      id={`dna-${cfg.group}`}
      title={cfg.title}
      addLabel={`Add ${cfg.singular}`}
      onAdd={() =>
        setError(actions.upsert(cfg.group, uniqueKey(table, cfg.singular), cfg.fallback, false))
      }
    >
      <ErrorLine message={error} />
      <ul className="dna-rows">
        {sortedByValue(table).map((key) => (
          <li key={key} className="dna-row dna-row-scale">
            <NameInput
              label={`${cfg.singular} name ${key}`}
              value={key}
              onError={setError}
              validate={validate}
              onCommit={(next) => setError(actions.rename(cfg.group, key, next))}
            />
            <NumInput
              label={`${cfg.singular} ${key} (${cfg.unit})`}
              value={table[key] ?? 0}
              min={0}
              max={cfg.max}
              {...(cfg.int && { int: true })}
              onError={setError}
              onChange={(n) => setError(actions.upsert(cfg.group, key, n))}
            />
            <span className="dna-unit">{cfg.unit}</span>
            <span className="dna-preview">{cfg.preview(table[key] ?? 0)}</span>
            <IconButton
              icon={Trash2}
              label={`Delete ${cfg.singular} ${key}`}
              onPress={() => setDeleting(key)}
            />
          </li>
        ))}
      </ul>
      {deleting && Object.hasOwn(table, deleting) ? (
        <DeleteTokenDialog
          group={cfg.group}
          tokenKey={deleting}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </Group>
  );
}

const SPACE: NumericConfig = {
  group: "space",
  title: "Spacing",
  singular: "space",
  unit: "px",
  max: 1000,
  fallback: 16,
  preview: (v) => <span className="dna-bar" style={{ width: Math.min(v, 160) }} />,
};
const RADIUS: NumericConfig = {
  group: "radius",
  title: "Radius",
  singular: "radius",
  unit: "px",
  max: 10000,
  fallback: 8,
  preview: (v) => <span className="dna-radius-box" style={{ borderRadius: Math.min(v, 22) }} />,
};

function ShadowRow({ name }: { name: string }) {
  const dna = useDna();
  const actions = useDnaActions();
  const validate = useNameValidator("shadow")("shadow");
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const layers = dna.shadow[name] as Shadow;
  const save = (next: Shadow) => {
    const ok = ShadowTokenSchema.safeParse(next);
    setError(ok.success ? actions.upsert("shadow", name, ok.data) : "Invalid shadow.");
  };
  const css = layers
    .map((l) => `${l.inset ? "inset " : ""}${l.x}px ${l.y}px ${l.blur}px ${l.spread}px ${l.color}`)
    .join(", ");
  const patch = (i: number, p: Partial<Shadow[number]>) =>
    save(layers.map((l, j) => (j === i ? { ...l, ...p } : l)));

  return (
    <li className="dna-shadow">
      <div className="dna-row dna-row-shadow-head">
        <NameInput
          label={`Shadow name ${name}`}
          value={name}
          onError={setError}
          validate={validate}
          onCommit={(next) => setError(actions.rename("shadow", name, next))}
        />
        <span className="dna-shadow-preview" style={{ boxShadow: css }} aria-hidden />
        <Button
          isDisabled={layers.length >= 6}
          onPress={() => save([...layers, { x: 0, y: 4, blur: 12, spread: 0, color: "#00000033" }])}
        >
          Add layer
        </Button>
        <IconButton
          icon={Trash2}
          label={`Delete shadow ${name}`}
          onPress={() => setDeleting(true)}
        />
      </div>
      {layers.map((l, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: layers have no identity
        <div key={i} className="dna-row dna-row-layer">
          {(["x", "y", "blur", "spread"] as const).map((f) => (
            <NumInput
              key={f}
              label={`${name} layer ${i + 1} ${f}`}
              value={l[f]}
              min={f === "blur" ? 0 : -200}
              max={f === "blur" ? 400 : 200}
              onError={setError}
              onChange={(n) => patch(i, { [f]: n })}
            />
          ))}
          <ColorInput
            label={`${name} layer ${i + 1} colour`}
            value={l.color}
            onError={setError}
            onChange={(color) => patch(i, { color })}
          />
          <label className="dna-check">
            <input
              type="checkbox"
              checked={l.inset === true}
              onChange={(e) => patch(i, { inset: e.target.checked })}
            />
            Inset
          </label>
          <IconButton
            icon={Trash2}
            label={`Remove ${name} layer ${i + 1}`}
            isDisabled={layers.length <= 1}
            onPress={() => save(layers.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      <ErrorLine message={error} />
      {deleting ? (
        <DeleteTokenDialog group="shadow" tokenKey={name} onClose={() => setDeleting(false)} />
      ) : null}
    </li>
  );
}

function Shadows() {
  const dna = useDna();
  const actions = useDnaActions();
  const [error, setError] = useState<string | null>(null);
  return (
    <Group
      id="dna-shadow"
      title="Shadows"
      addLabel="Add shadow"
      onAdd={() =>
        setError(
          actions.upsert(
            "shadow",
            uniqueKey(dna.shadow, "shadow"),
            [{ x: 0, y: 4, blur: 12, spread: 0, color: "#00000033" }],
            false,
          ),
        )
      }
    >
      <ErrorLine message={error} />
      <ul className="dna-rows">
        {Object.keys(dna.shadow).map((k) => (
          <ShadowRow key={k} name={k} />
        ))}
      </ul>
    </Group>
  );
}

function EasingRow({ name }: { name: string }) {
  const dna = useDna();
  const actions = useDnaActions();
  const validate = useNameValidator("easing")("easing");
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const e = dna.easing[name] as Easing;
  const ranges = [
    [0, 1],
    [-2, 3],
    [0, 1],
    [-2, 3],
  ] as const;
  const labels = ["x1", "y1", "x2", "y2"] as const;
  const patch = (i: number, n: number) => {
    const next = e.map((v, j) => (j === i ? n : v));
    const ok = EasingTokenSchema.safeParse(next);
    setError(ok.success ? actions.upsert("easing", name, ok.data) : "Invalid easing.");
  };
  // Curve preview: y is flipped so "up" is progress.
  const y = (v: number) => 40 - v * 36;
  return (
    <li className="dna-row dna-row-easing">
      <NameInput
        label={`Easing name ${name}`}
        value={name}
        onError={setError}
        validate={validate}
        onCommit={(next) => setError(actions.rename("easing", name, next))}
      />
      {labels.map((l, i) => (
        <NumInput
          key={l}
          label={`${name} ${l}`}
          value={e[i] ?? 0}
          min={ranges[i]?.[0] ?? 0}
          max={ranges[i]?.[1] ?? 1}
          step={0.05}
          onError={setError}
          onChange={(n) => patch(i, n)}
        />
      ))}
      <svg className="dna-curve" viewBox="0 0 44 44" aria-hidden>
        <path
          d={`M4 ${y(0)} C ${4 + e[0] * 36} ${y(e[1])}, ${4 + e[2] * 36} ${y(e[3])}, 40 ${y(1)}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
      </svg>
      <IconButton icon={Trash2} label={`Delete easing ${name}`} onPress={() => setDeleting(true)} />
      <ErrorLine message={error} />
      {deleting ? (
        <DeleteTokenDialog group="easing" tokenKey={name} onClose={() => setDeleting(false)} />
      ) : null}
    </li>
  );
}

function Easings() {
  const dna = useDna();
  const actions = useDnaActions();
  const [error, setError] = useState<string | null>(null);
  return (
    <Group
      id="dna-easing"
      title="Easing"
      addLabel="Add easing"
      onAdd={() =>
        setError(actions.upsert("easing", uniqueKey(dna.easing, "easing"), [0.4, 0, 0.2, 1], false))
      }
    >
      <ErrorLine message={error} />
      <ul className="dna-rows">
        {Object.keys(dna.easing).map((k) => (
          <EasingRow key={k} name={k} />
        ))}
      </ul>
    </Group>
  );
}

const DURATION: NumericConfig = {
  group: "duration",
  title: "Durations",
  singular: "duration",
  unit: "ms",
  max: 10000,
  int: true,
  fallback: 200,
  preview: (v) => (
    <span className="dna-track" aria-hidden>
      <span className="dna-dot" style={{ animationDuration: `${Math.max(v, 1)}ms` }} />
    </span>
  ),
};

function MotionIntensity() {
  const dna = useDna();
  const actions = useDnaActions();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="dna-inline">
      <span className="field-label">Motion intensity</span>
      <SelectInput
        label="Motion intensity"
        value={dna.motion.intensity}
        options={[
          { value: "none", label: "None" },
          { value: "subtle", label: "Subtle" },
          { value: "expressive", label: "Expressive" },
        ]}
        onChange={(intensity) =>
          setError(actions.update({ motion: { intensity } }, "Set motion intensity"))
        }
      />
      <ErrorLine message={error} />
    </div>
  );
}

export function ScalesSection() {
  return (
    <>
      <NumericScale cfg={SPACE} />
      <NumericScale cfg={RADIUS} />
      <Shadows />
      <MotionIntensity />
      <NumericScale cfg={DURATION} />
      <Easings />
    </>
  );
}
