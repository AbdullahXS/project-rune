/** Which language the canvas shows and typing goes into. Not there in a design with only one. */
import { languagesOf } from "@rune/document";
import { Check, Languages } from "lucide-react";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { languageName } from "./names.ts";

export function LanguageSwitch() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const lang = useEditor((s) => s.lang) ?? doc.meta.lang;
  if (!doc.languages) return null;
  return (
    <>
      <Menu
        trigger={
          <Button variant="ghost" aria-label={`Language: ${languageName(lang)}, ${lang}`}>
            <Languages size={16} strokeWidth={1.5} aria-hidden /> {lang}
          </Button>
        }
      >
        {[
          ...languagesOf(doc).map((tag) => (
            <MenuItem
              key={tag}
              {...(tag === lang && { icon: Check, hint: "Shown" })}
              onAction={() => store.getState().setLang(tag)}
            >
              {languageName(tag)}
            </MenuItem>
          )),
          <MenuItem key="…" onAction={() => store.getState().openPanel("languages")}>
            Translate…
          </MenuItem>,
        ]}
      </Menu>
      <span className="zoom-sep" aria-hidden />
    </>
  );
}
