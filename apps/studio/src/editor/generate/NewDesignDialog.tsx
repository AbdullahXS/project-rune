import { addFrame, versionsOf } from "@rune/engine/add-frame";
import type { GenerateRequest } from "@rune/engine/generate";
import { Shuffle } from "lucide-react";
import { useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { addedFrame } from "./apply.ts";
import { Cards } from "./Cards.tsx";
import { ContentForm, contentFrom, NO_WORDS } from "./ContentForm.tsx";
import { docKey } from "./keys.ts";
import { Progress } from "./Progress.tsx";
import { useJob } from "./use-job.ts";

/** A new frame composed from words and the project's pictures, in the project's own look. */
export default function NewDesignDialog({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const [words, setWords] = useState(NO_WORDS);
  const [pictures, setPictures] = useState<string[]>([]);
  const [seed, setSeed] = useState(0);
  const [picked, setPicked] = useState("");
  const images = Object.values(doc.assets).filter((a) => a.kind === "image");
  const content = { ...contentFrom(words), pictures };
  const ready = Boolean(content.title || content.text || content.items?.length);
  const job = useJob<"generate">(
    ready ? `new:${docKey(doc)}:${pageId}:${seed}:${JSON.stringify(content)}` : null,
    () => {
      // The frame's own size and kind, with these words instead of its words.
      const { purpose: _, ...like } = versionsOf(doc, pageId, seed);
      const request: GenerateRequest = {
        ...like,
        purpose: `${doc.meta.name} ${words.title}`,
        content,
      };
      return { type: "generate", request };
    },
  );
  const found = job.result ?? [];
  const chosen = found.find((c) => c.id === picked) ?? found[0];
  const add = () => {
    if (!chosen) return;
    const name = (content.title || chosen.name).slice(0, 120);
    addedFrame(store, addFrame(store.getState().doc, chosen.doc, name), "Add design");
    onClose();
  };
  return (
    <Dialog title="New design" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <div className="gen-split gen-split-form">
        <div className="gen-side">
          <ContentForm value={words} onChange={setWords} />
          {images.length ? (
            <fieldset className="gen-pictures">
              <legend className="field-label">Pictures</legend>
              {images.map((a) => (
                <label key={a.id}>
                  <input
                    type="checkbox"
                    checked={pictures.includes(a.id)}
                    onChange={(e) =>
                      setPictures((p) =>
                        e.target.checked ? [...p, a.id] : p.filter((id) => id !== a.id),
                      )
                    }
                  />
                  {a.name}
                </label>
              ))}
            </fieldset>
          ) : null}
        </div>
        <div className="gen-main">
          <Progress job={job} of={8} />
          <Cards found={found} value={chosen?.id ?? ""} onChange={setPicked} />
        </div>
      </div>
      <div className="dialog-actions">
        <Button onPress={() => setSeed((s) => s + 1)} isDisabled={!ready || job.busy}>
          <Shuffle size={14} aria-hidden /> Shuffle
        </Button>
        <Button onPress={onClose}>Cancel</Button>
        <Button variant="primary" onPress={add} isDisabled={!chosen}>
          Add as new frame
        </Button>
      </div>
    </Dialog>
  );
}
