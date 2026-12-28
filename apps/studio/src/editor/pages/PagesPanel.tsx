import { type Operation, outputPages, type Page, parentPages } from "@rune/document";
import { getDevice, getSize } from "@rune/patterns/sizes";
import {
  ArrowDown,
  ArrowUp,
  CopyPlus,
  FileText,
  Frame,
  LayoutTemplate,
  MoreHorizontal,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { useCallback, useState } from "react";
import {
  Form,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
} from "react-aria-components";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { ARTBOARD_PRESETS, MAX_ARTBOARD, validSize } from "../../features/projects/artboards.ts";
import { FrameThumb } from "../../features/projects/FrameThumb.tsx";
import { workspaceOf } from "../../workspaces/registry.ts";
import { setupOf } from "../../workspaces/setup.ts";
import "../../features/projects/projects.css";
import { Button, Dialog, Menu, MenuItem, TextField } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { newParentPage } from "../editorial/commands.ts";
import { DisplayMenu } from "../panels/DisplayMenu.tsx";
import { usePanelView, useSettled } from "../panels/view.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { addPage, deletePage, duplicatePage, movePage, resizeArtboard } from "./page-commands.ts";

function PageSettings({ page, one, onClose }: { page: Page; one: string; onClose: () => void }) {
  const store = useEditorStore();
  const web = useEditor((s) => s.doc.meta.kind === "website");
  const [name, setName] = useState(page.name);
  const [slug, setSlug] = useState(page.slug);
  const [title, setTitle] = useState(page.seo?.title ?? "");
  const [description, setDescription] = useState(page.seo?.description ?? "");
  const [width, setWidth] = useState(String(page.artboard?.width ?? ""));
  const [height, setHeight] = useState(String(page.artboard?.height ?? ""));
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const size = { width: Number(width), height: Number(height) };
    if (page.artboard && !(validSize(size.width) && validSize(size.height))) {
      return setError(`Width and height must be whole numbers from 1 to ${MAX_ARTBOARD}.`);
    }
    const seo = {
      ...page.seo,
      title: title.trim() || undefined,
      description: description.trim() || undefined,
    };
    if (!seo.title) delete seo.title;
    if (!seo.description) delete seo.description;
    const ops: Operation[] = [
      {
        type: "page.update",
        params: {
          pageId: page.id,
          name: name.trim() || page.name,
          slug: slug.trim(),
          seo: Object.keys(seo).length > 0 ? seo : null,
        },
      },
      ...(page.artboard &&
      (size.width !== page.artboard.width || size.height !== page.artboard.height)
        ? resizeArtboard(store, page.id, size)
        : []),
    ];
    const result = store.getState().dispatch(ops, { label: "Page settings" });
    if (!result.ok) return setError(result.error.message);
    onClose();
  };

  return (
    <Dialog title={`${one} settings`} isOpen onOpenChange={(o) => !o && onClose()}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <TextField
          label={`${one} name`}
          value={name}
          onChange={setName}
          autoFocus
          maxLength={120}
        />
        {web ? (
          <>
            <TextField label="Slug" value={slug} onChange={setSlug} />
            <TextField label="Search title" value={title} onChange={setTitle} maxLength={120} />
            <TextField
              label="Search description"
              value={description}
              onChange={setDescription}
              multiline
              maxLength={320}
            />
          </>
        ) : null}
        {page.artboard ? (
          <div className="row">
            <TextField label="Width (px)" value={width} onChange={setWidth} inputMode="numeric" />
            <TextField
              label="Height (px)"
              value={height}
              onChange={setHeight}
              inputMode="numeric"
            />
          </div>
        ) : null}
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit">
            Save
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

/** Pictures of pages follow the design once it rests, never while someone is typing. */
function PagePicture({ pageId }: { pageId: string }) {
  const doc = useSettled(
    useEditor((s) => s.doc),
    700,
  );
  const urls = useAssetUrls(doc.assets);
  const assetUrl = useCallback((id: string) => urls.get(id), [urls]);
  const stored = Object.values(doc.assets).some((a) => "storage" in a);
  if (!doc.pages[pageId]) return null;
  return (
    <FrameThumb
      doc={doc}
      pageId={pageId}
      className="page-picture"
      assetUrl={stored ? assetUrl : undefined}
    />
  );
}

export function PagesPanel() {
  const pictures = usePanelView((v) => v.pages === "pictures");
  const store = useEditorStore();
  const pageOrder = useEditor((s) => s.doc.pageOrder);
  const pages = useEditor((s) => s.doc.pages);
  const web = useEditor((s) => s.doc.meta.kind === "website");
  const activeId = useEditor((s) => (s.compositionId ? "" : s.activePageId));
  const [settings, setSettings] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const setup = setupOf(useEditor((s) => workspaceOf(s.doc).id));
  const { one, many } = setup.page;
  const noun = one.toLowerCase();
  const own = setup.sizes.flatMap((id) => getSize(id) ?? getDevice(id) ?? []);
  const presets = [
    ...own,
    ...ARTBOARD_PRESETS.filter(
      (p) => !own.some((o) => o.width === p.width && o.height === p.height),
    ),
  ];
  const responsive = (
    <MenuItem id="web" icon={FileText} onAction={() => addPage(store)}>
      Responsive page
    </MenuItem>
  );
  const editing = settings ? pages[settings] : undefined;

  return (
    <section className="panel-section pages" aria-label={many}>
      <h2 className="panel-title">
        <span>{many}</span>
        <DisplayMenu />
        <Menu
          trigger={
            <RacButton className="ct-icon" aria-label={`Add ${noun}`}>
              <Plus size={14} aria-hidden />
            </RacButton>
          }
        >
          {web ? responsive : null}
          {presets.map((p) => (
            <MenuItem
              key={p.id}
              id={p.id}
              icon={Frame}
              hint={`${p.width}×${p.height}`}
              onAction={() => addPage(store, { width: p.width, height: p.height })}
            >
              {p.label}
            </MenuItem>
          ))}
          <MenuItem
            id="parent"
            icon={LayoutTemplate}
            onAction={() => {
              const id = newParentPage(store, []);
              if (id) store.getState().setActivePage(id);
            }}
          >
            Parent page
          </MenuItem>
          {web ? null : responsive}
        </Menu>
      </h2>
      <ul className="page-list" data-pictures={pictures ? "" : undefined}>
        {[...outputPages({ pages, pageOrder }), ...parentPages({ pages, pageOrder })].map((id) => {
          const page = pages[id];
          if (!page) return null;
          const index = pageOrder.indexOf(id);
          const parent = page.role === "parent";
          return (
            <li
              key={id}
              className="page-row"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("application/x-rune-page", id);
                setDragged(id);
              }}
              onDragEnd={() => setDragged(null)}
              onDragOver={(e) => dragged && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged) movePage(store, dragged, index);
              }}
            >
              <button
                type="button"
                className="list-item"
                aria-current={id === activeId ? "page" : undefined}
                aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                onClick={() => store.getState().setActivePage(id)}
                onDoubleClick={() => setSettings(id)}
                onKeyDown={(e) => {
                  if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                  e.preventDefault();
                  e.stopPropagation();
                  movePage(store, id, index + (e.key === "ArrowUp" ? -1 : 1));
                }}
              >
                {pictures ? (
                  <PagePicture pageId={id} />
                ) : parent ? (
                  <LayoutTemplate size={14} strokeWidth={1.75} className="tree-icon" aria-hidden />
                ) : page.artboard ? (
                  <Frame size={14} strokeWidth={1.75} className="tree-icon" aria-hidden />
                ) : (
                  <FileText size={14} strokeWidth={1.75} className="tree-icon" aria-hidden />
                )}
                <span className="page-text">
                  <span className="tree-label">{page.name}</span>
                  {parent ? (
                    <span className="page-slug">Parent page</span>
                  ) : page.artboard ? (
                    <span className="page-slug">
                      {page.artboard.width} × {page.artboard.height}
                    </span>
                  ) : web && pageOrder.length > 1 ? (
                    <span className="page-slug">/{page.slug}</span>
                  ) : null}
                </span>
              </button>
              <MenuTrigger>
                <RacButton className="tree-more" aria-label={`${one} actions for ${page.name}`}>
                  <MoreHorizontal size={14} aria-hidden />
                </RacButton>
                <Popover placement="bottom end" offset={4}>
                  <RacMenu
                    className="menu"
                    disabledKeys={[
                      ...(index === 0 ? ["up"] : []),
                      ...(index === pageOrder.length - 1 ? ["down"] : []),
                      ...(!parent && outputPages({ pages, pageOrder }).length === 1
                        ? ["delete", "role"]
                        : []),
                    ]}
                    onAction={(key) => {
                      if (key === "settings") setSettings(id);
                      else if (key === "duplicate") duplicatePage(store, id);
                      else if (key === "role") {
                        run(
                          store,
                          [
                            {
                              type: "page.layout",
                              params: { pageId: id, role: parent ? null : "parent" },
                            },
                          ],
                          "Parent page",
                        );
                      } else if (key === "up") movePage(store, id, index - 1);
                      else if (key === "down") movePage(store, id, index + 1);
                      else if (key === "delete") deletePage(store, id);
                    }}
                  >
                    <MenuItem id="settings" icon={Settings}>
                      Rename and settings
                    </MenuItem>
                    <MenuItem id="duplicate" icon={CopyPlus}>
                      {`Duplicate ${noun}`}
                    </MenuItem>
                    <MenuItem id="role" icon={LayoutTemplate}>
                      {parent ? "Use as a normal page" : "Use as parent page"}
                    </MenuItem>
                    <MenuItem id="up" icon={ArrowUp} hint="Alt+↑">
                      Move up
                    </MenuItem>
                    <MenuItem id="down" icon={ArrowDown} hint="Alt+↓">
                      Move down
                    </MenuItem>
                    <MenuItem id="delete" icon={Trash2}>
                      {`Delete ${noun}`}
                    </MenuItem>
                  </RacMenu>
                </Popover>
              </MenuTrigger>
            </li>
          );
        })}
      </ul>
      {editing ? (
        <PageSettings key={editing.id} page={editing} one={one} onClose={() => setSettings(null)} />
      ) : null}
    </section>
  );
}
