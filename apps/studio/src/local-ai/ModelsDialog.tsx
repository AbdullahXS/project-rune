/** The models on this computer: what each is for, whose it is, and getting or removing it. */
import { MODELS, type Model, type ModelId, sizeOf } from "@rune/local-ai";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog } from "../ui/primitives.tsx";
import { localAi, useJob } from "./ai.ts";
import { Progress } from "./Progress.tsx";
import { linkTo, published, type Store, shelf } from "./shelf.ts";
import "./local-ai.css";

const mb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

export function useModels(): ReadonlySet<ModelId> | null {
  const [here, setHere] = useState<ReadonlySet<ModelId> | null>(null);
  useEffect(() => {
    let gone = false;
    let off = () => {};
    void shelf().then((store) => {
      if (gone) return;
      const look = async () => {
        const found = new Set<ModelId>();
        for (const m of MODELS) if (await store.has(m)) found.add(m.id);
        if (!gone) setHere(found);
      };
      off = store.onChange(() => void look());
      void look();
    });
    return () => {
      gone = true;
      off();
    };
  }, []);
  return here;
}

/** How a person gets a model here: Rune downloads it, or they do. */
function useOffer() {
  const [offer, setOffer] = useState<{ store: Store; published: boolean } | null>(null);
  useEffect(() => {
    let gone = false;
    void Promise.all([shelf(), published()]).then(([store, isPublished]) => {
      if (!gone) setOffer({ store, published: isPublished });
    });
    return () => {
      gone = true;
    };
  }, []);
  return offer;
}

export function ModelsDialog({
  wanted,
  onClose,
}: {
  /** The model a tool asked for; the dialog closes when it is there. */
  wanted?: ModelId | undefined;
  onClose: (ready: boolean) => void;
}) {
  const here = useModels();
  const input = useRef<HTMLInputElement>(null);
  const { step, working, cancel, problem, setProblem } = useJob();
  const offer = useOffer();
  const canFetch = offer?.store.fetch !== undefined;
  const list = (MODELS as readonly Model[]).filter((m) => !wanted || m.id === wanted);

  const add = async (files: Blob[]) => {
    const result = await step("Checking", async () => (await shelf()).add(files));
    if (!result) return;
    if (result.unknown.length) {
      setProblem(`${result.unknown.join(", ")}: not a model Rune knows, or damaged.`);
    } else if (wanted && result.ready.some((m) => m.id === wanted)) onClose(true);
  };
  const fetchAll = async (model: Model) => {
    const total = sizeOf(model);
    const done = await step("Downloading", async (signal, tell) => {
      await offer?.store.fetch?.(model, { signal, onProgress: (n) => tell(n / total) });
      return true;
    });
    if (done && wanted) onClose(true);
  };
  const remove = async (model: Model) => {
    localAi.release();
    await step("Removing", async () => (await shelf()).remove(model));
  };

  return (
    <Dialog
      title={wanted ? "This needs a model" : "Models on this PC"}
      isOpen
      onOpenChange={(open) => !open && onClose(false)}
    >
      <ul className="lai-models">
        {list.map((m) => (
          <li key={m.id}>
            <div>
              <strong>{m.name}</strong>
              <span>{m.about}</span>
              <span className="lai-small">
                {mb(sizeOf(m))} · {m.credit} ·{" "}
                <a href={m.source} target="_blank" rel="noopener noreferrer">
                  {m.licence}
                </a>
              </span>
              {offer && here && !here.has(m.id as ModelId) && !canFetch ? (
                <ByHand model={m} published={offer.published} />
              ) : null}
            </div>
            {here?.has(m.id as ModelId) ? (
              <Button aria-label={`Remove ${m.name}`} onPress={() => void remove(m)}>
                Remove
              </Button>
            ) : canFetch ? (
              <Button
                isDisabled={working !== null}
                aria-label={`Download ${m.name}`}
                onPress={() => void fetchAll(m)}
              >
                Download
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="lai-small">Models run on this PC. Your work is not sent anywhere.</p>
      {working ? <Progress working={working} onCancel={cancel} /> : null}
      {problem ? (
        <p role="alert" className="field-error">
          {problem}
        </p>
      ) : null}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept=".onnx,.json"
        aria-label="Model files"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) void add(files);
        }}
      />
      <div className="dialog-actions">
        <Button isDisabled={working !== null} onPress={() => input.current?.click()}>
          Choose files…
        </Button>
        <Button variant="primary" onPress={() => onClose(false)}>
          Done
        </Button>
      </div>
    </Dialog>
  );
}

/** The files to download in the browser and then to choose. Any name will do: Rune knows the content. */
function ByHand({ model, published }: { model: Model; published: boolean }) {
  const links = model.files.map((file) => ({ file, to: linkTo(file, published) }));
  if (links.some(({ to }) => to === null)) {
    return <span className="lai-small">Not available for download yet</span>;
  }
  return (
    <span className="lai-small lai-files">
      {links.map(({ file, to }) => (
        <a key={file.name} href={to as string} target="_blank" rel="noopener noreferrer">
          {file.name} ({mb(file.bytes)})
        </a>
      ))}
    </span>
  );
}
