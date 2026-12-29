/** Tags of one or several assets. */
import type { Asset } from "@rune/document";
import { Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { Form } from "react-aria-components";
import { Button, Dialog } from "../ui/primitives.tsx";

export interface TagChange {
  addTags?: string[];
  removeTags?: string[];
}

export function TagDialog({
  assets,
  known,
  onSave,
  onClose,
}: {
  assets: readonly { tags?: Asset["tags"] }[];
  known: readonly string[];
  onSave: (change: TagChange) => void;
  onClose: () => void;
}) {
  const [added, setAdded] = useState<string[]>([]);
  const [removed, setRemoved] = useState<string[]>([]);
  const [text, setText] = useState("");
  const list = useId();
  const counts = new Map<string, number>();
  for (const a of assets) for (const t of a.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  const shown = [...new Set([...counts.keys(), ...added])].filter((t) => !removed.includes(t));
  const add = (typed: string) => {
    const next = typed
      .split(",")
      .map((t) => t.trim().slice(0, 40))
      .filter(Boolean);
    setAdded([...new Set([...added, ...next])]);
    setRemoved(removed.filter((t) => !next.includes(t)));
    setText("");
    return next;
  };
  return (
    <Dialog title="Tags" isOpen onOpenChange={(open) => !open && onClose()}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) return void add(text);
          onSave({
            ...(added.length > 0 && { addTags: added }),
            ...(removed.length > 0 && { removeTags: removed }),
          });
          onClose();
        }}
      >
        <div className="tag-add">
          <input
            className="input"
            aria-label="New tag"
            placeholder="Tag"
            list={list}
            value={text}
            maxLength={200}
            // biome-ignore lint/a11y/noAutofocus: the one thing to do here
            autoFocus
            onChange={(e) => setText(e.target.value)}
          />
          <datalist id={list}>
            {known.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <Button isDisabled={!text.trim()} onPress={() => add(text)}>
            <Plus size={14} strokeWidth={1.5} aria-hidden /> Add
          </Button>
        </div>
        {shown.length > 0 ? (
          <ul className="tag-list" aria-label="Tags">
            {shown.map((t) => {
              const some = !added.includes(t) && (counts.get(t) ?? 0) < assets.length;
              return (
                <li key={t} className="tag" data-some={some || undefined}>
                  {some ? (
                    <button type="button" title="Give it to all" onClick={() => add(t)}>
                      {t}
                      <small>{counts.get(t)}</small>
                    </button>
                  ) : (
                    <span>{t}</span>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${t}`}
                    onClick={() => {
                      setAdded(added.filter((x) => x !== t));
                      if (counts.has(t)) setRemoved([...removed, t]);
                    }}
                  >
                    <X size={12} strokeWidth={2} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button
            variant="primary"
            isDisabled={added.length + removed.length === 0}
            onPress={() => {
              onSave({
                ...(added.length > 0 && { addTags: added }),
                ...(removed.length > 0 && { removeTags: removed }),
              });
              onClose();
            }}
          >
            Save
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
