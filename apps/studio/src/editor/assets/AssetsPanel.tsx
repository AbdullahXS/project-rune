import { tokenVar } from "@rune/compiler";
import type { Asset, ImageAsset } from "@rune/document";
import {
  ImagePlus,
  MoreHorizontal,
  Pencil,
  PenTool,
  Plus,
  RefreshCw,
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
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { FONT_ACCEPT, IMAGE_ACCEPT } from "../../features/assets/import.ts";
import { Button, Dialog, MenuItem, TextField } from "../../ui/primitives.tsx";
import { VectorSvg } from "../canvas/VectorSvg.tsx";
import { run } from "../commands.ts";
import { editorExtensions } from "../extensions.ts";
import { centrePlacement, insertNode } from "../insert.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { addFiles, removeUnused, replaceAsset, usedAssets } from "./asset-commands.ts";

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
  const used = useMemo(() => usedAssets(doc), [doc]);
  const colors = Object.fromEntries(
    Object.entries(doc.dna.color).map(([key, c]) => [
      tokenVar(`color.${key}`)?.slice(4, -1) ?? "",
      c.value,
    ]),
  ) as React.CSSProperties;
  const list = Object.values(assets).filter((a) =>
    a.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const unused = Object.keys(assets).length - used.size;

  const insert = (asset: Asset) => {
    const kind = asset.kind === "image" ? "image" : "rectangle";
    if (asset.kind === "image") {
      const k = Math.min(1, 480 / Math.max(asset.storage.width, asset.storage.height));
      const size = {
        w: Math.round((asset as ImageAsset).storage.width * k),
        h: Math.round((asset as ImageAsset).storage.height * k),
      };
      insertNode(store, kind, { ...centrePlacement(store, kind), size }, { assetId: asset.id });
    } else {
      insertVector(asset.id);
    }
  };
  const insertVector = (assetId: string) => {
    const before = store.getState().selection;
    const id = insertNode(store, "rectangle", centrePlacement(store, "rectangle"));
    const node = id ? store.getState().doc.nodes[id] : undefined;
    if (!id || node?.type !== "vector") return store.getState().select(before);
    // The placed shape shows the chosen artwork; the placeholder shape's asset is dropped.
    const spare = node.props.assetId;
    run(
      store,
      [
        { type: "node.updateProps", params: { nodeId: id, props: { assetId } } },
        { type: "node.rename", params: { nodeId: id, name: assets[assetId]?.name ?? null } },
        ...(spare ? [{ type: "asset.remove", params: { assetId: spare } }] : []),
      ],
      "Insert vector",
    );
  };

  return (
    <div className="stack">
      <div className="row">
        <Button
          aria-label="Upload images"
          onPress={async () => setErrors(await addFiles(store, await pickMany(IMAGE_ACCEPT)))}
        >
          <ImagePlus size={14} aria-hidden /> Images
        </Button>
        <Button
          aria-label="Upload fonts"
          onPress={async () => setErrors(await addFiles(store, await pickMany(FONT_ACCEPT)))}
        >
          <Type size={14} aria-hidden /> Fonts
        </Button>
      </div>
      {editorExtensions.assets.map(({ id, Component }) => (
        <Component key={id} />
      ))}
      <input
        className="input"
        type="search"
        aria-label="Search assets"
        placeholder="Search assets"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {errors.length > 0 ? (
        <div className="field-error" role="alert">
          {errors.map((m) => (
            <p key={m}>{m}</p>
          ))}
        </div>
      ) : null}
      {Object.keys(assets).length === 0 ? (
        <p className="hint">
          No assets yet. Upload images and fonts, or drop an image onto the canvas.
        </p>
      ) : null}
      {GROUPS.map(({ kind, label }) => {
        const items = list.filter((a) => a.kind === kind);
        if (items.length === 0) return null;
        return (
          <section key={kind} aria-label={label}>
            <h3 className="asset-heading">{label}</h3>
            <ul className={kind === "font" ? "asset-list" : "asset-grid"}>
              {items.map((asset) => (
                <li key={asset.id} className="asset-item">
                  {asset.kind === "font" ? null : (
                    <button
                      type="button"
                      className="asset-thumb"
                      aria-label={`Insert ${asset.name}`}
                      title={`Insert ${asset.name}`}
                      style={colors}
                      onClick={() => insert(asset)}
                    >
                      {asset.kind === "vector" ? (
                        <VectorSvg asset={asset} />
                      ) : urls.get(asset.id) ? (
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
                            else if (key === "rename") setRenaming(asset);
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
                          {asset.kind === "font" ? null : (
                            <MenuItem id="insert" icon={Plus}>
                              Insert
                            </MenuItem>
                          )}
                          {asset.kind === "vector" && editorExtensions.vectorEditor ? (
                            <MenuItem id="edit" icon={PenTool}>
                              Edit shape
                            </MenuItem>
                          ) : null}
                          <MenuItem id="rename" icon={Pencil}>
                            Rename
                          </MenuItem>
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
      {renaming ? <RenameAsset asset={renaming} onClose={() => setRenaming(null)} /> : null}
    </div>
  );
}
