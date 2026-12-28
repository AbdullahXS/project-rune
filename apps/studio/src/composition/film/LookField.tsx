import type { Layer } from "@rune/document";
import { ChevronDown, Download, FolderOpen } from "lucide-react";
import { useRef, useState } from "react";
import {
  DialogTrigger,
  Header,
  ListBox,
  ListBoxItem,
  ListBoxSection,
  Popover,
  Button as RacButton,
  Dialog as RacDialog,
} from "react-aria-components";
import { IconButton } from "../../ui/primitives.tsx";
import { useEditor, useSession } from "../context.tsx";
import { Line } from "../inspector/parts.tsx";
import { LOOKS, looksOf, openLook, pickAsset, pickLook, saveLook, swatch } from "./looks.ts";

/** Which look an effect uses: one of the project, one of Rune's, or a .cube file. */
export function LookField({
  layer,
  path,
  assetId,
}: {
  layer: Layer;
  path: string;
  assetId: string | undefined;
}) {
  const session = useSession();
  const assets = useEditor((s) => s.doc.assets);
  const file = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const own = looksOf(assets);
  const now = own.find((a) => a.id === assetId);
  const fits = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase());
  const pick = async (key: string) => {
    const asset = own.find((a) => a.id === key);
    const look = LOOKS.find((l) => l.id === key);
    if (asset) setProblem(pickAsset(session, layer.id, path, asset));
    else if (look) setProblem(await pickLook(session, layer.id, path, look));
  };
  return (
    <>
      <Line label="Look">
        <DialogTrigger onOpenChange={() => setSearch("")}>
          <RacButton
            className="btn btn-small look-now"
            aria-label={`Look: ${now?.name ?? "None"}`}
            isDisabled={Boolean(layer.locked)}
          >
            <span>{now?.name ?? "Choose"}</span>
            <ChevronDown size={12} aria-hidden />
          </RacButton>
          <Popover className="pop comp-popover comp-effects" placement="bottom end" offset={4}>
            <RacDialog aria-label="Looks" className="comp-effects-body">
              {({ close }) => (
                <>
                  <input
                    className="input"
                    type="search"
                    aria-label="Search looks"
                    placeholder="Search"
                    // biome-ignore lint/a11y/noAutofocus: opening the picker is asking to search it
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {/* Stays open, so looks can be tried one after another on the picture. */}
                  <ListBox
                    aria-label="Looks"
                    className="comp-effect-list"
                    onAction={(key) => void pick(String(key))}
                  >
                    {own.some((a) => fits(a.name)) ? (
                      <ListBoxSection id="project">
                        <Header>Project</Header>
                        {own
                          .filter((a) => fits(a.name))
                          .map((a) => (
                            <ListBoxItem key={a.id} id={a.id} className="comp-effect">
                              {a.name}
                            </ListBoxItem>
                          ))}
                      </ListBoxSection>
                    ) : null}
                    <ListBoxSection id="rune">
                      <Header>Rune</Header>
                      {LOOKS.filter((l) => fits(l.name)).map((l) => (
                        <ListBoxItem
                          key={l.id}
                          id={l.id}
                          textValue={l.name}
                          className="comp-effect look-row"
                        >
                          <span>{l.name}</span>
                          <i style={{ background: swatch(l) }} />
                        </ListBoxItem>
                      ))}
                    </ListBoxSection>
                  </ListBox>
                  <RacButton
                    className="btn btn-small look-open"
                    onPress={() => {
                      close();
                      file.current?.click();
                    }}
                  >
                    <FolderOpen size={14} aria-hidden />
                    Open .cube…
                  </RacButton>
                </>
              )}
            </RacDialog>
          </Popover>
        </DialogTrigger>
        {now ? (
          <IconButton icon={Download} label="Save .cube" onPress={() => void saveLook(now)} />
        ) : null}
        <input
          ref={file}
          type="file"
          accept=".cube"
          aria-label="Look file"
          hidden
          onChange={(e) => {
            const [chosen] = e.target.files ?? [];
            e.target.value = "";
            if (chosen) void openLook(session, layer.id, path, chosen).then(setProblem);
          }}
        />
      </Line>
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
    </>
  );
}
