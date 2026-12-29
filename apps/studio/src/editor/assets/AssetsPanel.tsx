/** Every file of the project, of every kind: seen, sorted, put into the design, tidied up. */
import type { Asset } from "@rune/document";
import {
  Check,
  FileKey,
  FilePlus2,
  ImagePlus,
  LibraryBig,
  ListFilter,
  Tag,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { type DragEvent, lazy, Suspense, useContext, useMemo, useState } from "react";
import {
  Form,
  Header,
  MenuSection,
  MenuTrigger,
  Popover,
  Menu as RacMenu,
} from "react-aria-components";
import { AssetPicture } from "../../assets/AssetPicture.tsx";
import { keepOneOps } from "../../assets/duplicates.ts";
import { goesInFilm, placeInFilm } from "../../assets/film-place.ts";
import { KIND_NAMES, measureText, sizeText } from "../../assets/kinds.ts";
import { useMissing } from "../../assets/missing.ts";
import { outgoing } from "../../assets/outgoing.ts";
import { TagDialog } from "../../assets/TagDialog.tsx";
import { useAssetDrag } from "../../assets/use-drag.ts";
import { type Group, type ItemProps, WindowGrid } from "../../assets/WindowGrid.tsx";
import { SessionContext } from "../../composition/context.tsx";
import { tokenColour } from "../../create/svg.ts";
import { Region } from "../../engine/Region.tsx";
import { FONT_ACCEPT, IMAGE_ACCEPT } from "../../features/assets/import.ts";
import { dayOf } from "../../licences/check.ts";
import { chooseFiles } from "../../platform/web.ts";
import { developRoom } from "../../raw/room.tsx";
import { useSession } from "../../sync/hooks.ts";
import { Button, Dialog, IconButton, MenuItem, TextField } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { editorExtensions } from "../extensions.ts";
import { centrePlacement, insertNode } from "../insert.ts";
import { FindField } from "../panels/FindField.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { placedSize } from "../vector/drag-place.ts";
import { type Action, AssetMenu } from "./AssetMenu.tsx";
import { ANY_FILE, addFiles, removeAssets, replaceAsset } from "./asset-commands.ts";
import {
  arrange,
  type Item,
  panelItems,
  SORT_NAMES,
  type Sort,
  TROUBLE_NAMES,
  type Trouble,
  tagsOf,
  type View,
} from "./panel-list.ts";
import { UsesDialog } from "./UsesDialog.tsx";

const LicenceDialog = lazy(() =>
  import("../../licences/LicenceDialog.tsx").then((m) => ({ default: m.LicenceDialog })),
);
const AssetPreview = lazy(() =>
  import("../../assets/AssetPreview.tsx").then((m) => ({ default: m.AssetPreview })),
);

const SaveToLibrary = lazy(() => import("../../business/library/SaveToLibrary.tsx"));

const SIZES = { tile: 96, ratio: 0.75, foot: 42, gap: 10, line: 44, heading: 34 };
/** The panel has less room beside a timeline. */
const IN_FILM = { ...SIZES, tile: 76 };
const MORE = ["drafting", "speech", "material", "library", "matches"];
const START: View = { query: "", trouble: null, tag: null, sort: "new" };

function RenameAsset({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const store = useEditorStore();
  const [name, setName] = useState(asset.name);
  return (
    <Dialog title="Rename asset" isOpen onOpenChange={(o) => !o && onClose()}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            store,
            [{ type: "asset.rename", params: { assetId: asset.id, name: name.trim() } }],
            "Rename asset",
          );
          onClose();
        }}
      >
        <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={120} />
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!name.trim()}>
            Save
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

type Open =
  | { what: "rename" | "uses" | "show"; id: string }
  | { what: "tags" | "licence" | "delete" | "library"; ids: string[] }
  | null;

export function AssetsPanel() {
  const store = useEditorStore();
  // Inside a film the same panel feeds its timeline, its picture and its 3D scene.
  const session = useContext(SessionContext);
  const doc = useEditor((s) => s.doc);
  const signedIn = useSession().status === "signedIn";
  const [view, setView] = useState(START);
  const [messages, setMessages] = useState<string[]>([]);
  const [open, setOpen] = useState<Open>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [over, setOver] = useState(false);
  const { missing } = useMissing(doc.assets);
  const today = dayOf(new Date());
  const items = useMemo(() => panelItems(doc, { missing, today }), [doc, missing, today]);
  const groups = useMemo(() => arrange(items, view) as Group<Item>[], [items, view]);
  const tags = useMemo(() => tagsOf(Object.values(doc.assets)), [doc.assets]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the colours count
  const resolve = useMemo(() => tokenColour(doc), [doc.dna.color]);
  const drag = useAssetDrag(store, session);
  const unused = items.filter((i) => i.troubles.has("unused"));
  const chosen = items.filter((i) => picked.has(i.asset.id));
  const count = (t: Trouble) => items.filter((i) => i.troubles.has(t)).length;

  const insertable = (asset: Asset) =>
    session ? goesInFilm(asset) : asset.kind === "image" || asset.kind === "vector";
  const say = (...text: (string | null)[]) => setMessages(text.filter((t) => t !== null));

  const insert = (asset: Asset) => {
    if (session) return void placeInFilm(session, asset).then((refused) => say(refused));
    if (asset.kind === "image") {
      const place = { ...centrePlacement(store, "image"), size: placedSize(asset) };
      insertNode(store, "image", place, { assetId: asset.id });
    } else if (asset.kind === "vector") {
      const place = { ...centrePlacement(store, "rectangle"), size: placedSize(asset) };
      insertNode(store, "rectangle", place, { vector: asset });
    }
  };
  const press = (asset: Asset) => {
    if (insertable(asset)) insert(asset);
    else setOpen({ what: "show", id: asset.id });
  };
  const pick = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  const act = async (action: Action, asset: Asset) => {
    const { id } = asset;
    const state = store.getState();
    if (action === "insert") insert(asset);
    else if (action === "edit") state.editVector(id);
    else if (action === "photo") state.editPhoto(id);
    else if (action === "develop") developRoom.setState({ assetId: id });
    else if (action === "rename" || action === "uses" || action === "show") {
      setOpen({ what: action, id });
    } else if (action === "tags" || action === "licence" || action === "library")
      setOpen({ what: action, ids: [id] });
    else if (action === "replace") say(await replaceAsset(store, asset));
    else if (action === "keep-one") {
      if (!run(store, keepOneOps(state.doc, id), "Keep one")) say("It could not be changed.");
    } else if (removeAssets(store, [id]).length === 0) say(`${asset.name} is in use.`);
  };
  const upload = async (accept: string[]) => {
    say(...(await addFiles(store, await chooseFiles(accept, true))));
  };
  const dropped = (e: DragEvent) => {
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    void addFiles(store, files).then((errors) => say(...errors));
  };

  const tile = (item: Item, cell: ItemProps) => {
    const { asset, uses, bytes, troubles } = item;
    const lines = asset.kind === "font" || asset.kind === "audio";
    const gone = troubles.has("missing");
    const [verb, on] = [insertable(asset) ? "Insert" : "Preview", picked.has(asset.id)];
    const facts = [
      bytes > 0 ? sizeText(bytes) : null,
      // Beside a timeline there is room for one fact; the name read aloud has them all.
      session ? null : uses > 0 ? `${uses}×` : troubles.has("unused") ? "Unused" : null,
    ].filter(Boolean);
    const about = [
      asset.name,
      measureText(asset),
      bytes > 0 ? sizeText(bytes) : null,
      uses > 0 ? `Used in ${uses} ${uses === 1 ? "place" : "places"}` : "Unused",
      asset.credit?.license,
      gone && "The file is missing",
    ].filter(Boolean);
    return (
      <div className="as-item" data-lines={lines || undefined} data-picked={on || undefined}>
        <button
          type="button"
          className="asset-thumb"
          data-kind={asset.kind}
          aria-label={`${verb} ${asset.name}`}
          title={about.join("\n")}
          {...cell}
          onClick={(e) => {
            if (drag.wasDrag()) return;
            if (e.ctrlKey || e.metaKey || e.shiftKey || picked.size > 0) pick(asset.id);
            else press(asset);
          }}
          onKeyDown={(e) => {
            if (e.key === "Delete" && troubles.has("unused")) void act("delete", asset);
          }}
          onPointerDown={(e) => drag.begin(e, asset)}
          onDragStart={(e) => e.preventDefault()}
        >
          <AssetPicture asset={asset} resolve={resolve} missing={gone} />
        </button>
        <input
          type="checkbox"
          className="as-check"
          tabIndex={cell.tabIndex}
          aria-label={`Select ${asset.name}`}
          checked={on}
          onChange={() => pick(asset.id)}
        />
        <div className="asset-meta">
          <span className="as-words">
            <span className="as-name">{asset.name}</span>
            <small data-warn={gone || item.licence?.kind === "ended" || undefined}>
              {gone
                ? "Missing"
                : item.licence?.kind === "ended"
                  ? "Licence ended"
                  : facts.join(" · ")}
            </small>
          </span>
          <AssetMenu
            item={item}
            insertable={insertable(asset)}
            shares={signedIn}
            tabIndex={cell.tabIndex}
            onAction={(action) => void act(action, asset)}
          />
        </div>
      </div>
    );
  };

  const shownAsset = open && "id" in open ? doc.assets[open.id] : undefined;
  const several = open && "ids" in open ? open.ids.flatMap((id) => doc.assets[id] ?? []) : [];
  const filters = (Object.keys(TROUBLE_NAMES) as Trouble[]).filter(
    (t) => count(t) > 0 || view.trouble === t,
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the buttons do the same without a drop
    <div
      className="stack as-panel"
      data-over={over || undefined}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={dropped}
    >
      {session ? null : (
        <div className="asset-add">
          <Button aria-label="Upload images" onPress={() => void upload(IMAGE_ACCEPT)}>
            <ImagePlus size={18} strokeWidth={1.5} aria-hidden /> Images
          </Button>
          <Button aria-label="Upload fonts" onPress={() => void upload(FONT_ACCEPT)}>
            <Type size={18} strokeWidth={1.5} aria-hidden /> Fonts
          </Button>
          {editorExtensions.assets
            .filter(({ id }) => id === "vector")
            .map(({ id, Component }) => (
              <Region key={id} name={id}>
                <Component />
              </Region>
            ))}
          <Button aria-label="Upload files" onPress={() => void upload(ANY_FILE)}>
            <FilePlus2 size={18} strokeWidth={1.5} aria-hidden /> Files
          </Button>
        </div>
      )}
      <div className="as-tools">
        <FindField
          label="Search assets"
          value={view.query}
          onChange={(query) => setView({ ...view, query })}
        />
        <MenuTrigger>
          <IconButton
            icon={ListFilter}
            label="Sort and filter"
            aria-pressed={Boolean(view.trouble || view.tag)}
          />
          <Popover placement="bottom end" offset={4}>
            <RacMenu
              className="menu as-filter"
              onAction={(key) => {
                const [what, value] = String(key).split(/:(.*)/s) as [string, string];
                if (what === "sort") setView({ ...view, sort: value as Sort });
                else if (what === "all") setView({ ...view, trouble: null, tag: null });
                else if (what === "tag")
                  setView({ ...view, tag: view.tag === value ? null : value });
                else
                  setView({
                    ...view,
                    trouble: view.trouble === value ? null : (value as Trouble),
                  });
              }}
            >
              <MenuSection>
                <Header>Sort by</Header>
                {(Object.keys(SORT_NAMES) as Sort[]).map((s) => (
                  <MenuItem key={s} id={`sort:${s}`} {...(view.sort === s && { icon: Check })}>
                    {SORT_NAMES[s]}
                  </MenuItem>
                ))}
              </MenuSection>
              <MenuSection>
                <Header>Show</Header>
                <MenuItem
                  id="all"
                  {...(!view.trouble && !view.tag && { icon: Check })}
                  hint={String(items.length)}
                >
                  All
                </MenuItem>
                {filters.map((t) => (
                  <MenuItem
                    key={t}
                    id={`show:${t}`}
                    hint={String(count(t))}
                    {...(view.trouble === t && { icon: Check })}
                  >
                    {t === "licence" ? "Licence unknown or ending" : TROUBLE_NAMES[t]}
                  </MenuItem>
                ))}
              </MenuSection>
              {tags.length > 0 ? (
                <MenuSection>
                  <Header>Tags</Header>
                  {tags.map((t) => (
                    <MenuItem key={t} id={`tag:${t}`} {...(view.tag === t && { icon: Check })}>
                      {t}
                    </MenuItem>
                  ))}
                </MenuSection>
              ) : null}
            </RacMenu>
          </Popover>
        </MenuTrigger>
        {session ? (
          <IconButton icon={FilePlus2} label="Upload files" onPress={() => void upload(ANY_FILE)} />
        ) : null}
      </div>
      {view.trouble || view.tag ? (
        <div className="tag-list">
          {view.trouble ? (
            <FilterPill
              text={TROUBLE_NAMES[view.trouble]}
              onClear={() => setView({ ...view, trouble: null })}
            />
          ) : null}
          {view.tag ? (
            <FilterPill text={view.tag} onClear={() => setView({ ...view, tag: null })} />
          ) : null}
        </div>
      ) : null}
      <div className="as-more">
        {editorExtensions.assets
          .filter(({ id }) => id === "library" || (id !== "vector" && !session))
          // The one that opens downwards comes last.
          .sort((a, b) => MORE.indexOf(a.id) - MORE.indexOf(b.id))
          .map(({ id, Component }) => (
            <Region key={id} name={id}>
              <Component />
            </Region>
          ))}
      </div>
      {messages.length > 0 ? (
        <div className="field-error" role="alert">
          {messages.map((m) => (
            <p key={m}>{m}</p>
          ))}
        </div>
      ) : null}
      {items.length === 0 ? (
        <p className="hint">No assets</p>
      ) : groups.length === 0 ? (
        <p className="hint">Nothing found</p>
      ) : (
        <WindowGrid
          groups={groups}
          sizes={session ? IN_FILM : SIZES}
          label="Assets"
          keyOf={(i) => i.asset.id}
        >
          {tile}
        </WindowGrid>
      )}
      {chosen.length > 0 ? (
        <div className="as-bar" role="toolbar" aria-label="Selected assets">
          <span>
            {chosen.length} · {sizeText(chosen.reduce((sum, i) => sum + i.bytes, 0))}
          </span>
          <IconButton
            icon={Tag}
            label="Tags"
            onPress={() => setOpen({ what: "tags", ids: chosen.map((i) => i.asset.id) })}
          />
          <IconButton
            icon={FileKey}
            label="Licence"
            onPress={() => setOpen({ what: "licence", ids: chosen.map((i) => i.asset.id) })}
          />
          {signedIn ? (
            <IconButton
              icon={LibraryBig}
              label="Save to library"
              onPress={() => setOpen({ what: "library", ids: chosen.map((i) => i.asset.id) })}
            />
          ) : null}
          <IconButton
            icon={Trash2}
            label="Delete"
            isDisabled={!chosen.some((i) => i.troubles.has("unused"))}
            onPress={() => setOpen({ what: "delete", ids: chosen.map((i) => i.asset.id) })}
          />
          <IconButton icon={X} label="Clear selection" onPress={() => setPicked(new Set())} />
        </div>
      ) : unused.length > 0 ? (
        <Button onPress={() => setOpen({ what: "delete", ids: unused.map((i) => i.asset.id) })}>
          <Trash2 size={14} aria-hidden /> Delete {unused.length} unused
        </Button>
      ) : null}

      {open?.what === "uses" ? (
        <UsesDialog assetId={open.id} onClose={() => setOpen(null)} />
      ) : null}
      {open?.what === "rename" && shownAsset ? (
        <RenameAsset asset={shownAsset} onClose={() => setOpen(null)} />
      ) : null}
      {open?.what === "show" && shownAsset ? (
        <Dialog
          title={shownAsset.name}
          isOpen
          wide
          onOpenChange={(isOpen) => !isOpen && setOpen(null)}
        >
          <Suspense fallback={null}>
            <AssetPreview asset={shownAsset} resolve={resolve} />
          </Suspense>
        </Dialog>
      ) : null}
      {open?.what === "tags" ? (
        <TagDialog
          assets={several}
          known={tags}
          onClose={() => setOpen(null)}
          onSave={(change) =>
            run(
              store,
              [{ type: "asset.describe", params: { assetIds: open.ids, ...change } }],
              "Tags",
            )
          }
        />
      ) : null}
      {open?.what === "licence" ? (
        <Suspense fallback={null}>
          <LicenceDialog
            assets={several}
            onClose={() => setOpen(null)}
            onSave={(change) => {
              const result = store
                .getState()
                .dispatch([{ type: "asset.describe", params: { assetIds: open.ids, ...change } }], {
                  label: "Licence",
                });
              return result.ok ? null : result.error.message;
            }}
          />
        </Suspense>
      ) : null}
      {open?.what === "library" ? (
        <Suspense fallback={null}>
          <SaveToLibrary
            files={several.map((a) => outgoing(a, resolve))}
            onClose={() => setOpen(null)}
          />
        </Suspense>
      ) : null}
      {open?.what === "delete" ? (
        <DeleteDialog
          items={items.filter((i) => open.ids.includes(i.asset.id))}
          onClose={() => setOpen(null)}
          onDelete={(ids) => {
            removeAssets(store, ids);
            setPicked(new Set());
            setOpen(null);
          }}
        />
      ) : null}
    </div>
  );
}

function FilterPill({ text, onClear }: { text: string; onClear: () => void }) {
  return (
    <span className="tag">
      <span>{text}</span>
      <button type="button" aria-label={`Clear ${text}`} onClick={onClear}>
        <X size={12} strokeWidth={2} aria-hidden />
      </button>
    </span>
  );
}

function DeleteDialog({
  items,
  onDelete,
  onClose,
}: {
  items: readonly Item[];
  onDelete: (ids: string[]) => void;
  onClose: () => void;
}) {
  const free = items.filter((i) => i.troubles.has("unused"));
  const kept = items.length - free.length;
  const bytes = free.reduce((sum, i) => sum + i.bytes, 0);
  return (
    <Dialog
      title={free.length === 1 ? "Delete 1 asset" : `Delete ${free.length} assets`}
      isOpen
      onOpenChange={(open) => !open && onClose()}
    >
      <ul className="as-names">
        {free.slice(0, 200).map(({ asset, bytes: size }) => (
          <li key={asset.id}>
            <span>{asset.name}</span>
            <small>{size > 0 ? sizeText(size) : KIND_NAMES[asset.kind]}</small>
          </li>
        ))}
      </ul>
      {free.length > 200 ? <p className="hint">{`And ${free.length - 200} more`}</p> : null}
      <p className="as-note">
        {bytes > 0
          ? `Frees ${sizeText(bytes)}, unless another project or an earlier version uses the files too.`
          : "They take no space of their own."}
        {kept > 0 ? ` ${kept} in use will stay.` : ""}
      </p>
      <div className="dialog-actions">
        <Button onPress={onClose}>Cancel</Button>
        <Button
          variant="danger"
          isDisabled={free.length === 0}
          onPress={() => onDelete(free.map((i) => i.asset.id))}
        >
          Delete
        </Button>
      </div>
    </Dialog>
  );
}
