/** The words a design is made from. */
import type { Content } from "@rune/engine/content";

export interface Words {
  eyebrow: string;
  title: string;
  text: string;
  items: string;
  action: string;
}

export const NO_WORDS: Words = { eyebrow: "", title: "", text: "", items: "", action: "" };

export const contentFrom = (w: Words): Content => ({
  eyebrow: w.eyebrow.trim(),
  title: w.title.trim(),
  text: w.text.trim(),
  items: w.items
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20),
  action: w.action.trim(),
});

const FIELDS: { key: keyof Words; label: string; rows?: number; max: number }[] = [
  { key: "title", label: "Title", max: 200 },
  { key: "eyebrow", label: "Above the title", max: 80 },
  { key: "text", label: "Text", rows: 3, max: 600 },
  { key: "items", label: "List, one per line", rows: 4, max: 2000 },
  { key: "action", label: "Button", max: 40 },
];

export function ContentForm({ value, onChange }: { value: Words; onChange: (w: Words) => void }) {
  return (
    <div className="gen-form">
      {FIELDS.map(({ key, label, rows, max }) => {
        const props = {
          className: "input",
          maxLength: max,
          dir: "auto",
          value: value[key],
          onChange: (e: { target: { value: string } }) =>
            onChange({ ...value, [key]: e.target.value }),
        };
        const id = `gen-field-${key}`;
        return (
          <div key={key} className="gen-field">
            <label className="field-label" htmlFor={id}>
              {label}
            </label>
            {rows ? <textarea id={id} rows={rows} {...props} /> : <input id={id} {...props} />}
          </div>
        );
      })}
    </div>
  );
}
