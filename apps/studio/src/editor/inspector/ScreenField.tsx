/** Where a click leads in an app: a screen by its name and picture, or an address outside. */
import { publishedPages } from "@rune/document";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import {
  ListBox,
  ListBoxItem,
  Popover,
  Button as RacButton,
  Select,
  SelectValue,
} from "react-aria-components";
import { Named } from "../controls/index.tsx";
import { hrefForPage } from "../frames/links.ts";
import { PagePicture } from "../pages/PagePicture.tsx";
import { useEditor } from "../store-context.tsx";
import { WordField } from "./words.tsx";
import "./screen-field.css";

const NONE = "none";
const ADDRESS = "address";

export function ScreenField({
  label,
  value,
  empty,
  apply,
}: {
  label: string;
  value: string;
  /** What it means to choose nothing, where that is possible. */
  empty?: string | undefined;
  apply: (next: string) => string | null;
}) {
  const doc = useEditor((s) => s.doc);
  const [typing, setTyping] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // An overlay opens on top of a screen; nobody goes to it.
  const screens = publishedPages(doc);
  const shown = screens.find((id) => hrefForPage(doc, id) === value);
  const outside = typing || (!shown && value !== "");
  const chosen = outside ? ADDRESS : (shown ?? (empty ? NONE : null));
  return (
    <>
      <Named label={label}>
        <Select
          className="sf"
          aria-label={label}
          placeholder="Choose…"
          value={chosen}
          onChange={(key) => {
            setTyping(key === ADDRESS);
            if (key === ADDRESS) return;
            const id = String(key);
            setProblem(apply(id === NONE ? "" : hrefForPage(doc, id)));
          }}
        >
          <RacButton className="ct-field sf-button">
            <SelectValue className="sf-value">
              {({ defaultChildren, isPlaceholder }) =>
                isPlaceholder
                  ? defaultChildren
                  : outside
                    ? "Address"
                    : shown
                      ? doc.pages[shown]?.name
                      : empty
              }
            </SelectValue>
            <ChevronDown size={14} strokeWidth={1.5} aria-hidden />
          </RacButton>
          <Popover placement="bottom end" offset={4}>
            <ListBox className="menu sf-list">
              {empty ? (
                <ListBoxItem id={NONE} className="menu-item">
                  {empty}
                </ListBoxItem>
              ) : null}
              {screens.map((id) => (
                <ListBoxItem
                  key={id}
                  id={id}
                  className="menu-item sf-screen"
                  textValue={doc.pages[id]?.name ?? id}
                >
                  <PagePicture pageId={id} />
                  <span>{doc.pages[id]?.name}</span>
                </ListBoxItem>
              ))}
              <ListBoxItem id={ADDRESS} className="menu-item">
                Address…
              </ListBoxItem>
            </ListBox>
          </Popover>
        </Select>
      </Named>
      {problem ? (
        <p className="ct-error" role="alert">
          {problem}
        </p>
      ) : null}
      {outside ? (
        <WordField
          label="Address"
          value={shown ? "" : value}
          placeholder="https://"
          apply={apply}
          hint="https://, mailto: or tel:"
        />
      ) : null}
    </>
  );
}
