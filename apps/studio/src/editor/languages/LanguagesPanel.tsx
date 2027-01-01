/** The languages of a design: which there are, what is missing in each, and files for translators. */
import {
  languagePath,
  languagesOf,
  type Operation,
  ownLanguageName,
  readMarks,
  type Saying,
  sayings,
  sayOps,
} from "@rune/document";
import { Download, FileUp, Link, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { saveExport } from "../../exports/save.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button, Dialog, IconButton, Menu, MenuItem, Segmented } from "../../ui/primitives.tsx";
import { componentOf, pageOf } from "../quality/model.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import {
  fromCsv,
  fromXliff,
  MAX_FILE,
  marked,
  markSaid,
  type Taken,
  toCsv,
  toXliff,
} from "./exchange.ts";
import { languageName, languageOptions } from "./names.ts";
import "./languages.css";

/** So many are drawn at once; the button below them brings the next ones. */
const STEP = 100;
const PLACE: Record<string, string> = {
  title: "Page title",
  description: "Page description",
  label: "Name for screen readers",
  alt: "Picture in words",
};
const CURRENCIES = Intl.supportedValuesOf("currency");
const currencyNames = new Intl.DisplayNames(["en"], { type: "currency" });

const count = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
const read = ({ texts, unknown, old }: Taken) =>
  [
    `${count(texts.size, "text", "texts")} read.`,
    ...(unknown > 0 ? [`${unknown} not in the design any more.`] : []),
    ...(old > 0 ? [`${old} left out: the design says something else now.`] : []),
  ].join(" ");

function Line({
  saying,
  lang,
  where,
  onGo,
  onType,
  onLeave,
  onKeep,
}: {
  saying: Saying;
  lang: string;
  where: string;
  onGo: (() => void) | undefined;
  onType: (text: string) => void;
  onLeave: () => void;
  /** The translation holds although the design changed. */
  onKeep: () => void;
}) {
  const now = markSaid(saying);
  const source = marked(saying);
  return (
    <li data-state={saying.state}>
      <button type="button" className="lp-source" disabled={!onGo} onClick={onGo}>
        <span dir="auto">{source}</span>
        <small>{[where, PLACE[saying.place]].filter(Boolean).join(" · ")}</small>
      </button>
      <div className="lp-said">
        <textarea
          key={now}
          className="input"
          rows={Math.min(6, Math.ceil(source.length / 44))}
          lang={lang}
          dir="auto"
          aria-label={`${languageName(lang)}: ${source.slice(0, 80)}`}
          defaultValue={now}
          onChange={(e) => onType(e.target.value)}
          onBlur={onLeave}
        />
        {saying.state === "old" ? (
          <span className="lp-old">
            Out of date
            <Button variant="ghost" onPress={onKeep}>
              Still right
            </Button>
          </span>
        ) : null}
      </div>
    </li>
  );
}

export function LanguagesPanel({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const shown = useEditor((s) => s.lang);
  const others = doc.languages?.list ?? [];
  const [wanted, setWanted] = useState(shown);
  const lang = others.some((l) => l.lang === wanted) ? (wanted as string) : others[0]?.lang;
  const [only, setOnly] = useState<"missing" | "all">("missing");
  const [limit, setLimit] = useState(STEP);
  const [note, setNote] = useState<{ text: string; problem?: boolean } | null>(null);
  const all = useMemo(() => (lang ? sayings(doc, lang) : []), [doc, lang]);
  const open = all.filter((s) => s.state !== "done");
  const list = only === "all" ? all : open;
  const { currency } = others.find((l) => l.lang === lang) ?? {};
  const priced = useMemo(() => JSON.stringify(doc.nodes).includes("{{price"), [doc.nodes]);

  const dispatch = (ops: Operation[], label: string): boolean => {
    if (ops.length === 0) return true;
    const r = store.getState().dispatch(ops, { label, own: true });
    setNote(r.ok ? null : { text: r.error.message, problem: true });
    return r.ok;
  };

  const say = (at: string, key: string, text: string) => {
    const { doc } = store.getState();
    const saying = sayings(doc, at).find((s) => s.key === key);
    if (!saying) return;
    const said = text.trim() ? readMarks(text, saying.runs) : null;
    dispatch(sayOps(doc, at, new Map([[key, said]])), "Translate");
  };
  /** What is typed counts when the field is left, or the window closes. */
  const typed = useRef<{ lang: string; key: string; text: string } | null>(null);
  const settle = useRef(() => {});
  settle.current = () => {
    const last = typed.current;
    typed.current = null;
    if (last) say(last.lang, last.key, last.text);
  };
  useEffect(() => () => settle.current(), []);

  const choose = (next: string | null) => {
    setWanted(next);
    setLimit(STEP);
    setNote(null);
  };
  const where = ({ nodeId, pageId }: Saying): string => {
    const component = nodeId && componentOf(doc, nodeId);
    if (component) return doc.components?.[component]?.name ?? "";
    const page = pageId ?? (nodeId ? pageOf(doc, nodeId) : null);
    return (page && doc.pages[page]?.name) || "";
  };
  /** Shows a text on the canvas, in this language. */
  const go = (nodeId: string) => {
    const s = store.getState();
    s.setLang(lang ?? null);
    s.openComposition(null);
    const component = componentOf(doc, nodeId);
    const page = pageOf(doc, nodeId);
    if (component) s.editComponent(component);
    else if (page) s.setActivePage(page);
    store.getState().select(nodeId);
    onClose();
  };

  const save = async (kind: "csv" | "xlf") => {
    if (!lang) return;
    const text = kind === "csv" ? toCsv(doc, lang) : toXliff(doc, lang);
    const type = kind === "csv" ? "text/csv" : "application/xliff+xml";
    const name = doc.meta.name.replace(/[\\/:*?"<>|]/g, "-");
    await saveExport(new Blob([text], { type }), `${name} ${lang}.${kind}`, { doc });
  };
  const load = async () => {
    const file = await getPlatform().files.open([".csv", ".xlf", ".xliff"]);
    if (!file || !lang) return;
    if (file.size > MAX_FILE) {
      setNote({ text: "This file is larger than 20 MB.", problem: true });
      return;
    }
    const text = await file.text();
    const { doc } = store.getState();
    const taken = /\.csv$/i.test(file.name) ? fromCsv(doc, lang, text) : fromXliff(doc, lang, text);
    if (typeof taken === "string") setNote({ text: taken, problem: true });
    else if (dispatch(sayOps(doc, lang, taken.texts), `Read ${languageName(lang)}`)) {
      setNote({ text: read(taken) });
    }
  };

  const { kind } = doc.meta;
  const linked = Object.values(doc.nodes).some(
    (n) => n.type === "link" && languagePath(doc, n.props.href),
  );
  /** A row of links on the open page, one to each language. */
  const link = () => {
    const s = store.getState();
    const page = doc.pages[s.activePageId];
    if (!page) return;
    const done = dispatch(
      [
        {
          type: "node.insert",
          params: {
            parentId: page.rootId,
            index: 0,
            node: {
              type: "section",
              name: "Languages",
              style: {
                base: {
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 16,
                  paddingTop: 12,
                  paddingRight: 24,
                  paddingBottom: 12,
                  paddingLeft: 24,
                },
              },
              children: languagesOf(doc).map((tag) => ({
                type: "link",
                props: { text: ownLanguageName(tag), href: `/${tag.toLowerCase()}/${page.slug}` },
              })),
            },
          },
        } as Operation,
      ],
      "Add links to languages",
    );
    if (done) setNote({ text: `Links added to “${page.name}”.` });
  };

  const free = languageOptions([doc.meta.lang]).filter(
    (o) => !others.some((l) => l.lang === o.value),
  );
  return (
    <Dialog title="Languages" isOpen onOpenChange={(open) => !open && onClose()} wide>
      <div className="lp">
        <div className="lp-row">
          <label>
            Language of the design
            <select
              className="input"
              value={doc.meta.lang}
              onChange={(e) =>
                dispatch(
                  [{ type: "meta.update", params: { lang: e.target.value } }],
                  "Language of the design",
                )
              }
            >
              {free.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Add a language
            <select
              className="input"
              value=""
              onChange={(e) => {
                const next = e.target.value;
                if (dispatch([{ type: "language.set", params: { lang: next } }], "Add language")) {
                  choose(next);
                }
              }}
            >
              <option value="" disabled>
                Choose…
              </option>
              {free
                .filter((o) => o.value !== doc.meta.lang)
                .map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
            </select>
          </label>
          {kind === "website" && others.length > 0 && !linked ? (
            <Button onPress={link}>
              <Link size={14} aria-hidden /> Add links for visitors
            </Button>
          ) : null}
        </div>

        {lang ? (
          <>
            <div className="lp-row lp-tools">
              <label>
                <span className="sr-only">Translate into</span>
                <select className="input" value={lang} onChange={(e) => choose(e.target.value)}>
                  {others.map((l) => (
                    <option key={l.lang} value={l.lang}>
                      {languageName(l.lang)}
                    </option>
                  ))}
                </select>
              </label>
              <Segmented
                label="Texts"
                value={only}
                onChange={(v) => {
                  setOnly(v);
                  setLimit(STEP);
                }}
                options={[
                  { id: "missing", label: `To do ${open.length}` },
                  { id: "all", label: `All ${all.length}` },
                ]}
              />
              {priced || currency ? (
                <label>
                  Currency
                  <select
                    className="input"
                    value={currency ?? ""}
                    onChange={(e) =>
                      dispatch(
                        [
                          {
                            type: "language.set",
                            params: { lang, currency: e.target.value || null },
                          },
                        ],
                        "Currency",
                      )
                    }
                  >
                    <option value="">As written</option>
                    {CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code} {currencyNames.of(code)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <span className="lp-files">
                <Menu
                  trigger={
                    <Button>
                      <Download size={14} aria-hidden /> Save for translator
                    </Button>
                  }
                >
                  <MenuItem hint="Spreadsheets" onAction={() => void save("csv")}>
                    CSV
                  </MenuItem>
                  <MenuItem hint="Translation programs" onAction={() => void save("xlf")}>
                    XLIFF
                  </MenuItem>
                </Menu>
                <Button onPress={() => void load()}>
                  <FileUp size={14} aria-hidden /> Read file
                </Button>
                <IconButton
                  icon={Trash2}
                  label={`Remove ${languageName(lang)}`}
                  onPress={() => {
                    const name = languageName(lang);
                    if (
                      dispatch([{ type: "language.remove", params: { lang } }], "Remove language")
                    ) {
                      choose(null);
                      setNote({ text: `${name} removed. Undo brings it back.` });
                    }
                  }}
                />
              </span>
            </div>
            <ul className="lp-list" aria-label={`Texts in ${languageName(lang)}`}>
              {list.slice(0, limit).map((s) => (
                <Line
                  key={`${lang}/${s.key}`}
                  saying={s}
                  lang={lang}
                  where={where(s)}
                  onGo={s.nodeId ? () => go(s.nodeId as string) : undefined}
                  onType={(text) => {
                    typed.current = { lang, key: s.key, text };
                  }}
                  onLeave={() => settle.current()}
                  onKeep={() => say(lang, s.key, markSaid(s))}
                />
              ))}
              {list.length === 0 ? (
                <li className="lp-none">
                  {all.length === 0 ? "No texts yet" : "Everything is translated"}
                </li>
              ) : null}
            </ul>
            {list.length > limit ? (
              <Button onPress={() => setLimit(limit + STEP)}>
                Show more ({list.length - limit})
              </Button>
            ) : null}
          </>
        ) : null}
        <div className="dialog-actions">
          <span
            className={note?.problem ? "field-error lp-note" : "lp-note"}
            role={note?.problem ? "alert" : "status"}
          >
            {note?.text ?? ""}
          </span>
          <Button onPress={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  );
}
