/** The one window of an import: at work, the password, the pages of a PDF, and the report. */
import { plural } from "@rune/import";
import { Check, Layers, LockKeyhole, Image as Picture } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { ProgressBar } from "react-aria-components";
import { useStore } from "zustand";
import { ReportList } from "../editor/import-report/ReportList.tsx";
import { Button, Dialog, Segmented, TextField } from "../ui/primitives.tsx";
import { importStep, type Step } from "./flow.ts";
import { readRange, writeRange } from "./range.ts";
import type { OpenPdf } from "./reader.ts";
import "./import.css";

type Of<K extends Step["kind"]> = Extract<Step, { kind: K }>;

export function ImportDialog() {
  const step = useStore(importStep, (s) => s.step);
  switch (step?.kind) {
    case "working":
      return <Working step={step} />;
    case "password":
      return <Password step={step} />;
    case "pages":
      return <Pages step={step} />;
    case "report":
      return <Report step={step} />;
    default:
      return null;
  }
}

function Working({ step }: { step: Of<"working"> }) {
  // Most files are read at once; a window that only flashes helps nobody.
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 250);
    return () => clearTimeout(timer);
  }, []);
  const percent = step.share === null ? 0 : Math.round(step.share * 100);
  return (
    <Dialog
      title="Importing"
      isOpen={late}
      onOpenChange={(open) => !open && step.stop()}
      isDismissable={false}
    >
      <p className="imp-name">{step.name}</p>
      <ProgressBar
        aria-label={`Reading ${step.name}`}
        className="imp-bar"
        value={percent}
        isIndeterminate={step.share === null}
      >
        <span style={step.share === null ? undefined : { width: `${percent}%` }} />
      </ProgressBar>
      <div className="dialog-actions">
        <Button onPress={step.stop} isDisabled={(step.share ?? 0) >= 0.9}>
          Stop
        </Button>
      </div>
    </Dialog>
  );
}

function Password({ step }: { step: Of<"password"> }) {
  const [text, setText] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (step.wrong === 0) return;
    setText("");
    form.current?.querySelector("input")?.focus();
  }, [step.wrong]);
  const wrong = step.wrong > 0 && !step.busy && !text;
  return (
    <Dialog title="Locked PDF" isOpen onOpenChange={(open) => !open && step.answer(null)}>
      <form
        ref={form}
        className="imp-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (text && !step.busy) step.answer(text);
        }}
      >
        <p className="imp-name">
          <LockKeyhole size={16} strokeWidth={1.5} aria-hidden /> {step.name}
        </p>
        <TextField
          label="Password"
          type="password"
          autoComplete="off"
          value={text}
          onChange={setText}
          error={wrong ? "This is not the password." : null}
          autoFocus
        />
        <div className="dialog-actions">
          <Button onPress={() => step.answer(null)}>Cancel</Button>
          <Button type="submit" variant="primary" isDisabled={!text || step.busy}>
            Open
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

const MOST = 100;
const AS = {
  objects: "Text, shapes and pictures you can edit. Fonts that are not here are replaced.",
  pictures: "Each page looks exactly as in the file. Its words can be searched and copied.",
};

function Pages({ step }: { step: Of<"pages"> }) {
  const { pdf } = step;
  const count = pdf.pages.length;
  const [chosen, setChosen] = useState<number[]>(() => pdf.pages.slice(0, 20).map((p) => p.number));
  const [text, setText] = useState(() => writeRange(chosen));
  const [as, setAs] = useState<"objects" | "pictures">("objects");
  const set = (pages: number[]) => {
    setChosen(pages);
    setText(writeRange(pages));
  };
  const typed = readRange(text, pdf.count);
  const problem =
    typed === null
      ? `Write page numbers from 1 to ${pdf.count}, such as 1-3, 7.`
      : typed.length > MOST
        ? `Up to ${MOST} pages at once.`
        : null;
  const ready = !problem && chosen.length > 0;
  return (
    <Dialog title={step.name} isOpen onOpenChange={(open) => !open && step.answer(null)}>
      <form
        className="imp-form"
        data-pages={count > 12 ? "many" : count > 3 ? "some" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) step.answer({ pages: chosen, as });
        }}
      >
        <div className="imp-as">
          <Segmented
            label="Import as"
            value={as}
            onChange={setAs}
            options={[
              { id: "objects", label: "Editable", icon: Layers },
              { id: "pictures", label: "Pictures", icon: Picture },
            ]}
          />
          <p>{AS[as]}</p>
        </div>
        {count > 1 ? (
          <>
            <fieldset className="imp-pages">
              <legend className="sr-only">Pages</legend>
              {pdf.pages.map((page) => (
                <Thumb
                  key={page.number}
                  pdf={pdf}
                  page={page}
                  on={chosen.includes(page.number)}
                  onChange={(on) =>
                    set(
                      on
                        ? [...chosen, page.number].sort((a, b) => a - b)
                        : chosen.filter((n) => n !== page.number),
                    )
                  }
                />
              ))}
            </fieldset>
            <div className="imp-range">
              <TextField
                label="Pages"
                value={text}
                onChange={(value) => {
                  setText(value);
                  const pages = readRange(value, pdf.count);
                  if (pages) setChosen(pages);
                }}
                error={problem}
              />
              <Button onPress={() => set(pdf.pages.slice(0, MOST).map((p) => p.number))}>
                {count > MOST ? `First ${MOST}` : "All"}
              </Button>
              <Button onPress={() => set([])}>None</Button>
            </div>
          </>
        ) : pdf.pages[0] ? (
          <div className="imp-pages imp-single">
            <Preview pdf={pdf} page={pdf.pages[0]} />
          </div>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={() => step.answer(null)}>Cancel</Button>
          <Button type="submit" variant="primary" isDisabled={!ready}>
            {count > 1 ? `Import ${plural(chosen.length, "page")}` : "Import"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

type PageOf = OpenPdf["pages"][number];

/** Drawn when it comes into view, because a long file would keep the reader busy for minutes. */
function Preview({ pdf, page }: { pdf: OpenPdf; page: PageOf }) {
  const box = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let [gone, made] = [false, ""];
    const watch = new IntersectionObserver((seen) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      watch.disconnect();
      pdf.preview(page.number, 320).then(
        (blob) => {
          if (!blob || gone) return;
          made = URL.createObjectURL(blob);
          setUrl(made);
        },
        // The page is still listed with its number; reading it says what is wrong.
        () => {},
      );
    });
    if (box.current) watch.observe(box.current);
    return () => {
      gone = true;
      watch.disconnect();
      if (made) URL.revokeObjectURL(made);
    };
  }, [pdf, page]);
  return (
    <span
      ref={box}
      className="imp-sheet"
      style={
        {
          "--shape": page.width / page.height,
          aspectRatio: `${page.width} / ${page.height}`,
        } as CSSProperties
      }
    >
      {url ? <img src={url} alt="" draggable={false} /> : null}
    </span>
  );
}

function Thumb({
  pdf,
  page,
  on,
  onChange,
}: {
  pdf: OpenPdf;
  page: PageOf;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="imp-thumb">
      <input
        type="checkbox"
        className="sr-only"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={`Page ${page.label}`}
      />
      <span className="imp-frame">
        <Preview pdf={pdf} page={page} />
        <span className="imp-tick" aria-hidden>
          <Check size={12} strokeWidth={2.5} />
        </span>
      </span>
      <span aria-hidden>{page.label}</span>
    </label>
  );
}

function Report({ step }: { step: Of<"report"> }) {
  const { title, reason, changes, onShow } = step.report;
  const clean = changes && changes.changed.length + changes.dropped.length === 0;
  const entries = (list: readonly string[]) => [...new Set(list)].map((text) => ({ text }));
  return (
    <Dialog title={title} isOpen onOpenChange={(open) => !open && step.close()}>
      {reason ? <p role="alert">{reason}</p> : null}
      {clean ? <p>Everything was kept.</p> : null}
      {changes ? (
        <ReportList
          kept={entries(changes.kept)}
          changed={entries(changes.changed)}
          dropped={entries(changes.dropped)}
        />
      ) : null}
      <div className="dialog-actions">
        {onShow ? (
          <Button
            onPress={() => {
              step.close();
              onShow();
            }}
          >
            Show
          </Button>
        ) : null}
        <Button variant="primary" onPress={step.close} autoFocus>
          Done
        </Button>
      </div>
    </Dialog>
  );
}
