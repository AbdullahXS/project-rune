import { useEffect, useState } from "react";
import { TextField } from "../../ui/primitives.tsx";

/** Local draft + inline error. A rejected commit leaves the document unchanged and shows why. */
export function DraftField({
  label,
  value,
  apply,
  multiline,
  hint,
  placeholder,
}: {
  label: string;
  value: string;
  apply: (next: string) => string | null;
  multiline?: boolean;
  hint?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(value);
    setError(null);
  }, [value]);
  return (
    <TextField
      label={label}
      value={draft}
      multiline={multiline}
      error={error}
      {...(placeholder ? { placeholder } : {})}
      {...(hint ? { hint } : {})}
      onChange={(next) => {
        setDraft(next);
        setError(apply(next));
      }}
    />
  );
}
