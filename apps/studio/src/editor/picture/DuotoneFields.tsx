/** Two project colours in place of dark and light. */
import type { PictureAdjust, RuneDocument } from "@rune/document";
import { useState } from "react";
import { Button } from "../../ui/primitives.tsx";
import { ColourPanel } from "../colour/ColourPanel.tsx";
import { PopoverButton } from "../controls/index.tsx";
import { StyleContext, type StyleCtx } from "../inspector/style-context.tsx";
import "../inspector/inspector.css";
import { useEditor } from "../store-context.tsx";
import { Amount } from "../vector/Amount.tsx";
import { colorOf } from "../vector/Artwork.tsx";
import "../vector/vector.css";
import { brandLooks } from "./picture-model.ts";

type Duotone = NonNullable<PictureAdjust["duotone"]>;

export function DuotoneFields({
  value,
  colours,
  onPreview,
  onCommit,
}: {
  value: Duotone | undefined;
  colours: RuneDocument["dna"]["color"];
  onPreview: (next: Duotone) => void;
  onCommit: (next: Duotone | null) => void;
}) {
  const dna = useEditor((s) => s.doc.dna);
  const [error, setError] = useState<string | null>(null);
  if (!value) {
    const start = brandLooks(colours)[0]?.adjust?.duotone ?? {
      dark: "#1b1b3a",
      light: "#ffd9a0",
      amount: 100,
    };
    return <Button onPress={() => onCommit(start)}>Two colours</Button>;
  }
  let wanted = value;
  const end = (key: "dark" | "light", label: string) => (
    <PopoverButton
      label={label}
      button={
        <>
          <span className="ve-swatch" style={{ background: value[key] }} />
          <span className="sf-paint-name">{key === "dark" ? "Dark" : "Light"}</span>
        </>
      }
    >
      <ColourPanel
        none={false}
        label={label}
        value={value[key] as never}
        // Pixels cannot follow a token, so its present colour is taken.
        onPick={(v) =>
          onCommit({ ...value, [key]: colorOf(dna, v as never, value[key]).slice(0, 7) })
        }
        onError={setError}
      />
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </PopoverButton>
  );
  return (
    <StyleContext.Provider value={{ dna } as StyleCtx}>
      <div className="picture-duotone">
        {end("dark", "Dark colour")}
        {end("light", "Light colour")}
        <Button variant="ghost" onPress={() => onCommit(null)}>
          Off
        </Button>
      </div>
      <Amount
        label="Two colours"
        value={value.amount}
        min={1}
        max={100}
        unit="%"
        onChange={(amount) => {
          wanted = { ...value, amount };
          onPreview(wanted);
        }}
        onRelease={() => onCommit(wanted)}
      />
    </StyleContext.Provider>
  );
}
