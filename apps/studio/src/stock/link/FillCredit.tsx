/** Who made it and under what licence: the two things an address cannot say. */
import { useState } from "react";
import { useEditorStore } from "../../editor/store-context.tsx";
import { Button } from "../../ui/primitives.tsx";
import { fillIn, UNKNOWN } from "./link.ts";

export function FillCredit({
  assetId,
  name,
  onSaved,
}: {
  assetId: string;
  name: string;
  onSaved?: () => void;
}) {
  const store = useEditorStore();
  const [author, setAuthor] = useState("");
  const [license, setLicense] = useState("");
  return (
    <form
      className="fill-credit"
      aria-label={`Credit of ${name}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (fillIn(store, assetId, { author, license })) onSaved?.();
      }}
    >
      <label>
        Author
        <input value={author} maxLength={200} onChange={(e) => setAuthor(e.target.value)} />
      </label>
      <label>
        Licence
        <input
          value={license}
          maxLength={200}
          placeholder={UNKNOWN}
          onChange={(e) => setLicense(e.target.value)}
        />
      </label>
      <button type="submit" className="btn" disabled={!author.trim() && !license.trim()}>
        Save
      </button>
    </form>
  );
}
