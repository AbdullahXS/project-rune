/** New project from the person's own words: fill in, compare, pick. */
import type { RuneDocument } from "@rune/document";
import type { GenerateRequest } from "@rune/engine/generate";
import { Shuffle } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../ui/primitives.tsx";
import { Cards } from "./Cards.tsx";
import { ContentForm, contentFrom, type Words } from "./ContentForm.tsx";
import { Progress } from "./Progress.tsx";
import { useJob } from "./use-job.ts";

export default function FromWords({
  words,
  onWords,
  options,
  onChosen,
}: {
  words: Words;
  onWords: (words: Words) => void;
  /** Everything about the request but the words. */
  options: Omit<GenerateRequest, "content" | "seed">;
  onChosen: (doc: RuneDocument | null) => void;
}) {
  const [seed, setSeed] = useState(0);
  const [picked, setPicked] = useState("");
  const content = contentFrom(words);
  const ready = Boolean(content.title || content.text || content.items?.length);
  const request: GenerateRequest = {
    ...options,
    purpose: words.title,
    content,
    seed,
  };
  const job = useJob<"generate">(ready ? `project:${JSON.stringify(request)}` : null, () => ({
    type: "generate",
    request,
  }));
  const found = job.result ?? [];
  const chosen = found.find((c) => c.id === picked) ?? found[0];
  const doc = chosen?.doc ?? null;
  useEffect(() => onChosen(doc), [doc, onChosen]);
  return (
    <div className="gen-from-words">
      <ContentForm value={words} onChange={onWords} />
      <div className="gen-main">
        <div className="row">
          <Button onPress={() => setSeed((s) => s + 1)} isDisabled={!ready || job.busy}>
            <Shuffle size={14} aria-hidden /> Shuffle
          </Button>
        </div>
        <Progress job={job} of={8} />
        <Cards found={found} value={chosen?.id ?? ""} onChange={setPicked} />
      </div>
    </div>
  );
}
