import { tokenVar } from "@rune/compiler";
import { type Asset, isMediaAsset } from "@rune/document";
import {
  Aperture,
  Brush,
  ImagePlus,
  MoreHorizontal,
  Pencil,
  PenTool,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Type,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  Form,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
} from "react-aria-components";
import { Region } from "../../engine/Region.tsx";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { FONT_ACCEPT, IMAGE_ACCEPT } from "../../features/assets/import.ts";
import { developRoom } from "../../raw/room.tsx";
import { Button, Dialog, MenuItem, TextField } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { editorExtensions } from "../extensions.ts";
import { centrePlacement, insertNode } from "../insert.ts";
import { FindField } from "../panels/FindField.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { dropOnPage, placedSize, useDragOntoPage } from "../vector/drag-place.ts";
import { ArtPreview } from "../vector/Preview.tsx";
import { addFiles, isMask, removeUnused, replaceAsset, usedAssets } from "./asset-commands.ts";
import { UsesDialog } from "./UsesDialog.tsx";

const GROUPS = [
  { kind: "image", label: "Images" },
  { kind: "vector", label: "Vectors" },
  { kind: "font", label: "Fonts" },
] as const;

function pickMany(accept: string[]): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = accept.join(",");
    input.addEventListener("change", () => resolve([...(input.files ?? [])]), { once: true });
    input.addEventListener("cancel", () => resolve([]), { once: true });
    input.click();
  });
}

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

export function AssetsPanel() {
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const doc = useEditor((s) => s.doc);
  const urls = useAssetUrls(assets);
  const [query, setQuery] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<Asset | null>(null);
  const [uses, setUses] = useState<string | null>(null);
  const used = useMemo(() => usedAssets(doc), [doc]);
  const colors = Object.fromEntries(
    Object.entries(doc.dna.color).map(([key, c]) => [
      tokenVar(`color.${key}`)?.slice(4, -1) ?? "",
      c.value,
    ]),
  ) as React.CSSProperties;
  // Footage and sound belong to compositions, which list their own.
  const own = Object.values(assets).filter((a) => !isMediaAsset(a));
  const list = own.filter(
    (a) =>
      // An adjusted picture is shown once, as the file it was made from.
      !(a.kind === "image" && a.edit && assets[a.edit.source]) &&
      !isMask(a.id, assets) &&
      a.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const unused = own.filter((a) => !used.has(a.id)).length;

  const insert = (asset: Asset) => {
    if (asset.kind === "image") {
      const place = { ...centrePlacement(store, "image"), size: placedSize(asset) };
      insertNode(store, "image", place, { assetId: asset.id });
    } else if (asset.kind === "vector") {
      const place = { ...centrePlacement(store, "rectangle"), size: placedSize(asset) };
      insertNode(store, "rectangle", place, { vector: asset });
    }
  };
  const drag = useDragOntoPage(() => {});

  return (
    <div className="stack">
      <div className="asset-add">
        <Button
          aria-label="Upload images"
          onPress={async () => setErrors(await addFiles(store, await pickMany(IMAGE_ACCEPT)))}
        >
          <ImagePlus size={18} strokeWidth={1.5} aria-hidden /> Images
        </Button>
        <Button
          aria-label="Upload fonts"
          onPress={async () => setErrors(await addFiles(store, await pickMany(FONT_ACCEPT)))}
        >
          <Type size={18} strokeWidth={1.5} aria-hidden /> Fonts
        </Button>
        {editorExtensions.assets
          .filter(({ id }) => id === "vector")
          .map(({ id, Component }) => (
            <Region key={id} name={id}>
              <Component />
            </Region>
          ))}
      </div>
      <FindField label="Search assets" value={query} onChange={setQuery} />
      {editorExtensions.assets
        .filter(({ id }) => id !== "vector")
        .map(({ id, Component }) => (
          <Region key={id} name={id}>
            <Component />
          </Region>
        ))}
      {errors.length > 0 ? (
        <div className="field-error" role="alert">
          {errors.map((m) => (
            <p key={m}>{m}</p>
          ))}
        </div>
      ) : null}
      {own.length === 0 ? <p className="hint">No assets</p> : null}
      {GROUPS.map(({ kind, label }) => {
        const items = list.filter((a) => a.kind === kind);
        if (items.length === 0) return null;
        return (
          <section key={kind} aria-label={label}>
            <h3 className="asset-heading">
              {label}
              <span>{items.length}</span>
            </h3>
            <ul className={kind === "font" ? "asset-list" : "asset-grid"}>
              {items.map((asset) => (
                <li key={asset.id} className="asset-item">
                  {asset.kind !== "image" && asset.kind !== "vector" ? null : (
                    <button
                      type="button"
                      className="asset-thumb"
                      aria-label={`Insert ${asset.name}`}
                      title={`Insert ${asset.name}`}
                      style={colors}
                      onClick={() => {
                        if (!drag.wasDrag()) insert(asset);
                      }}
                      onPointerDown={(e) => drag.begin(e, (at) => dropOnPage(store, at, asset))}
                      onDragStart={(e) => e.preventDefault()}
                    >
                      {asset.kind === "vector" ? (
                        <ArtPreview asset={asset} />
                      ) : asset.kind === "image" && urls.get(asset.id) ? (
                        <img src={urls.get(asset.id)} alt="" />
                      ) : null}
                    </button>
                  )}
                  <div className="asset-meta">
                    <span className="tree-label" title={asset.name}>
                      {asset.name}
                    </span>
                    <MenuTrigger>
                      <RacButton
                        className="tree-more"
                        aria-label={`Asset actions for ${asset.name}`}
                      >
                        <MoreHorizontal size={14} aria-hidden />
                      </RacButton>
                      <Popover placement="bottom end" offset={4}>
                        <RacMenu
                          className="menu"
                          disabledKeys={used.has(asset.id) ? ["delete"] : []}
                          onAction={async (key) => {
                            if (key === "insert") insert(asset);
                            else if (key === "edit") store.getState().editVector(asset.id);
                            else if (key === "photo") store.getState().editPhoto(asset.id);
                            else if (key === "develop") developRoom.setState({ assetId: asset.id });
                            else if (key === "rename") setRenaming(asset);
                            else if (key === "uses") setUses(asset.id);
                            else if (key === "replace") {
                              const message = await replaceAsset(store, asset);
                              setErrors(message ? [message] : []);
                            } else if (key === "delete") {
                              run(
                                store,
                                [{ type: "asset.remove", params: { assetId: asset.id } }],
                                "Delete asset",
                              );
                            }
                          }}
                        >
                          {asset.kind !== "image" && asset.kind !== "vector" ? null : (
                            <MenuItem id="insert" icon={Plus}>
                              Insert
                            </MenuItem>
                          )}
                          {asset.kind === "vector" && editorExtensions.vectorEditor ? (
                            <MenuItem id="edit" icon={PenTool}>
                              Edit shape
                            </MenuItem>
                          ) : null}
                          {asset.kind === "image" && asset.storage.mime !== "image/gif" ? (
                            <MenuItem id="photo" icon={Brush}>
                              Edit photo
                            </MenuItem>
                          ) : null}
                          {asset.kind === "image" && asset.raw ? (
                            <MenuItem id="develop" icon={Aperture}>
                              Develop
                            </MenuItem>
                          ) : null}
                          <MenuItem id="rename" icon={Pencil}>
                            Rename
                          </MenuItem>
                          {used.has(asset.id) ? (
                            <MenuItem id="uses" icon={Search}>
                              {asset.kind === "font" ? "Where used" : "Where used, replace"}
                            </MenuItem>
                          ) : null}
                          {asset.kind === "vector" ? null : (
                            <MenuItem id="replace" icon={RefreshCw}>
                              Replace file
                            </MenuItem>
                          )}
                          <MenuItem
                            id="delete"
                            icon={Trash2}
                            {...(used.has(asset.id) ? { hint: "In use" } : {})}
                          >
                            Delete
                          </MenuItem>
                        </RacMenu>
                      </Popover>
                    </MenuTrigger>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {unused > 0 ? (
        <Button onPress={() => removeUnused(store)}>
          <Trash2 size={14} aria-hidden /> Delete {unused} unused
        </Button>
      ) : null}
      {uses ? <UsesDialog assetId={uses} onClose={() => setUses(null)} /> : null}
      {renaming ? <RenameAsset asset={renaming} onClose={() => setRenaming(null)} /> : null}
    </div>
  );
}
