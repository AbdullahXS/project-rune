/** The user guide, GUIDE.md from the repository root, built into the app so it works offline. */
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, Heading, Input, Modal, ModalOverlay, SearchField } from "react-aria-components";
import guide from "../../../../GUIDE.md?raw";
import { IconButton } from "../ui/primitives.tsx";
import { Markdown } from "./Markdown.tsx";
import { parseMarkdown, searchSections, toSections } from "./markdown.ts";
import "./help.css";

export default function HelpDialog({ onClose }: { onClose: () => void }) {
  const sections = useMemo(() => toSections(parseMarkdown(guide)), []);
  const [query, setQuery] = useState("");
  const [goal, setGoal] = useState<string | null>(null);
  const page = useRef<HTMLElement>(null);
  const shown = useMemo(() => searchSections(sections, query), [sections, query]);
  const contents = shown.filter((s) => s.id !== "top");

  const go = (id: string) => {
    // A link may lead to a section the search is hiding.
    if (!shown.some((s) => s.id === id)) setQuery("");
    setGoal(id);
  };

  useEffect(() => {
    if (!goal) return;
    const target = page.current?.querySelector<HTMLElement>(`[data-anchor="${CSS.escape(goal)}"]`);
    target?.scrollIntoView?.();
    target?.focus({ preventScroll: true });
    setGoal(null);
  }, [goal]);

  return (
    <ModalOverlay className="help-overlay" isOpen isDismissable onOpenChange={() => onClose()}>
      <Modal className="help-modal">
        <Dialog className="help">
          {/* The editor's keys listen on the window: they must not act on the design behind. */}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: only keeps key presses inside */}
          <div
            className="help-frame"
            onKeyDown={(e) => {
              if (e.key !== "Escape" && e.key !== "Tab") e.stopPropagation();
            }}
          >
            <header className="help-head">
              <Heading slot="title">Help</Heading>
              <SearchField
                className="help-search"
                aria-label="Search help"
                autoFocus
                value={query}
                onChange={(v) => {
                  setQuery(v);
                  page.current?.scrollTo?.({ top: 0 });
                }}
              >
                <Search size={15} strokeWidth={1.5} aria-hidden />
                <Input className="input" placeholder="Search" />
              </SearchField>
              <IconButton icon={X} label="Close help" onPress={onClose} />
            </header>
            <nav className="help-contents" aria-label="Contents">
              <ul>
                {contents.map((s) => (
                  <li key={s.id} data-level={s.level}>
                    <button type="button" onClick={() => go(s.id)}>
                      {s.title}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling area needs keyboard focus */}
            <article className="help-page" ref={page} tabIndex={0} aria-label="Guide">
              {shown.length === 0 ? <p role="status">No matches</p> : null}
              {shown.map((s) => (
                <section key={s.id}>
                  <Markdown blocks={s.blocks} onAnchor={go} />
                </section>
              ))}
            </article>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
