/**
 * All files of all projects on this device: as a screen of its own, and inside the editor to take
 * something from (`onPick`).
 */
import { type Asset, createId, type VectorAsset } from "@rune/document";
import {
  ArrowDownToLine,
  Brush,
  Check,
  ChevronLeft,
  Clock3,
  FileKey,
  Folder,
  FolderInput,
  FolderOutput,
  FolderPlus,
  Inbox,
  LayoutGrid,
  LayoutTemplate,
  LibraryBig,
  ListFilter,
  Maximize2,
  MoreHorizontal,
  Plus,
  Star,
  Tag,
  X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Form,
  Header,
  Menu,
  MenuSection,
  MenuTrigger,
  Popover,
  Button as RacButton,
} from "react-aria-components";
import type { Resource } from "../api/endpoints.ts";
import { localChosen } from "../api/local.ts";
import { navigate } from "../app/router.ts";
import { ANY_FILE } from "../editor/assets/asset-commands.ts";
import { tagsOf } from "../editor/assets/panel-list.ts";
import { reportError } from "../engine/errors.ts";
import { dayOf, licenceFindings } from "../licences/check.ts";
import { getPlatform } from "../platform/index.ts";
import { chooseFiles } from "../platform/web.ts";
import { useSession } from "../sync/hooks.ts";
import { Button, Dialog, IconButton, MenuItem, TextField } from "../ui/primitives.tsx";
import { markFresh } from "../workspaces/fresh.ts";
import { AssetPicture } from "./AssetPicture.tsx";
import {
  type Entry,
  find,
  inSource,
  type LicenceState,
  type Order,
  type Query,
  SIZE_STEPS,
  type SizeStep,
  type Source,
} from "./catalogue.ts";
import { COLOUR_NAMES, type ColourName } from "./colours.ts";
import { changeProjects } from "./in-projects.ts";
import { recall, recallLooks } from "./index-db.ts";
import {
  dayText,
  kindName,
  measureText,
  SHELF_ICONS,
  SHELF_NAMES,
  SHELVES,
  type Shelf,
  sizeText,
} from "./kinds.ts";
import {
  addToMine,
  type Collection,
  describeOwn,
  forget,
  noteUse,
  type Patch,
  PLAIN_ACCEPT,
  recent as recentKeys,
  removeCollection,
  saveCollection,
} from "./mine.ts";
import { outgoing } from "./outgoing.ts";
import { hasPlace } from "./place.ts";
import { TagDialog } from "./TagDialog.tsx";
import { TemplateShelf } from "./TemplateShelf.tsx";
import type { Template } from "./templates.ts";
import { makeThumbs } from "./thumbs.ts";
import { useCatalogue } from "./use-catalogue.ts";
import { refreshTemplates, useTemplates } from "./use-templates.ts";
import { type ItemProps, WindowGrid } from "./WindowGrid.tsx";
import "../features/projects/projects.css";
import "../editor/panels/panels.css";
import "./assets.css";

const AssetPreview = lazy(() =>
  import("./AssetPreview.tsx").then((m) => ({ default: m.AssetPreview })),
);
const SaveToLibrary = lazy(() => import("../business/library/SaveToLibrary.tsx"));
const LibraryShelf = lazy(() =>
  import("../business/library/ResourcePicker.tsx").then((m) => ({ default: m.LibraryShelf })),
);
const LicenceDialog = lazy(() =>
  import("../licences/LicenceDialog.tsx").then((m) => ({ default: m.LicenceDialog })),
);
const CleanUpDialog = lazy(() =>
  import("./CleanUpDialog.tsx").then((m) => ({ default: m.CleanUpDialog })),
);

const SIZES = { tile: 168, ratio: 0.75, foot: 44, gap: 20, line: 48, heading: 34 };
const SMALL = { tile: 128, ratio: 0.75, foot: 44, gap: 14, line: 48, heading: 34 };
const START: Query = {
  source: { at: "all" },
  text: "",
  size: null,
  colour: null,
  licence: null,
  order: "new",
};
const ORDER_NAMES: Record<Order, string> = {
  new: "Newest",
  name: "Name",
  size: "Size",
  uses: "Uses",
};
const LICENCE_NAMES: Record<LicenceState, string> = {
  known: "Licence known",
  unknown: "Licence unknown",
  ending: "Licence ended or ending",
};
const sameSource = (a: Source, b: Source) => JSON.stringify(a) === JSON.stringify(b);

function licenceState(e: Entry, today: string): LicenceState {
  if (!e.asset) return "known";
  const [first] = licenceFindings({ assets: { [e.asset.id]: e.asset } }, today);
  return !first ? "known" : first.kind === "unknown" ? "unknown" : "ending";
}

/** A large drawing comes from its own place when it is seen. */
export function EntryPicture({ entry, ask }: { entry: Entry; ask?: boolean }) {
  const [drawing, setDrawing] = useState<VectorAsset | null>(null);
  useEffect(() => {
    if (!entry.apart) return;
    let live = true;
    void recall("drawings", entry.key).then((d) => live && d && setDrawing(d));
    return () => {
      live = false;
    };
  }, [entry.apart, entry.key]);
  const resolve = useCallback(
    (path: string) => entry.colours?.[path.replace(/^color\./, "")],
    [entry.colours],
  );
  if (!entry.asset) {
    const Icon = SHELF_ICONS.document;
    const kind = entry.name.split(".").pop() ?? "";
    return (
      <span className="ap-none">
        <span className="ap-file">
          <Icon size={30} strokeWidth={1} aria-hidden />
          {kind.length <= 5 ? <small>{kind.toUpperCase()}</small> : null}
        </span>
      </span>
    );
  }
  const asset = drawing ?? entry.asset;
  return <AssetPicture asset={asset} resolve={resolve} {...(ask && { ask })} />;
}

type Asking =
  | { what: "tags" | "licence" | "list" | "library"; keys: string[] }
  | { what: "preview"; key: string }
  | { what: "name-list"; id?: string; name: string; keys?: string[] }
  | { what: "clean" }
  | null;

export function MyAssets({
  onPick,
  onResource,
  kinds,
  query: typed,
}: {
  /** Takes the place of looking at things more closely: a press hands the file over. */
  onPick?: (entry: Entry) => void;
  /** The same for a file of the organisation, which is not on this device yet. */
  onResource?: (resource: Resource, orgId: string) => void;
  /** Only these are shown. */
  kinds?: readonly Asset["kind"][];
  /** Where a search field stands outside. */
  query?: string;
}) {
  const { entries: all, lists, projects, unreadable, ready, refresh } = useCatalogue();
  const [query, setQuery] = useState(START);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<Asking>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [recent, setRecent] = useState(recentKeys);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const last = useRef<string | null>(null);
  const own = useTemplates() ?? [];
  const showsTemplates = query.source.at === "templates";
  const showsOrganisation = query.source.at === "organisation";
  const apart = showsTemplates || showsOrganisation;
  const signedIn = useSession().status === "signedIn";
  const looks = useLooks(all, query.colour !== null);
  const today = dayOf(new Date());

  const entries = useMemo(
    () => (kinds ? all.filter((e) => e.asset && kinds.includes(e.asset.kind)) : all),
    [all, kinds],
  );
  const order = useMemo(() => new Map(recent.map((key, i) => [key, i])), [recent]);
  const shown = useMemo(
    () =>
      find(
        entries,
        { ...query, text: typed ?? query.text },
        {
          recent: order,
          coloursOf: (key) => looks.known.get(key)?.colours,
          licenceOf: (e) => licenceState(e, today),
        },
      ),
    [entries, query, typed, order, looks.known, today],
  );
  const groups = useMemo(() => [{ id: "files", items: shown }], [shown]);
  const chosen = useMemo(() => all.filter((e) => picked.has(e.key)), [all, picked]);
  const one = chosen.length === 1 ? chosen[0] : undefined;
  const tags = useMemo(() => tagsOf(all.map((e) => ({ tags: e.tags }) as Asset)), [all]);
  const count = useMemo(() => {
    const shelves = new Map<Shelf, number>();
    for (const e of entries) shelves.set(e.shelf, (shelves.get(e.shelf) ?? 0) + 1);
    return shelves;
  }, [entries]);

  const go = (source: Source) => {
    setQuery({ ...query, source });
    setPicked(new Set());
  };
  const say = (...text: string[]) => setNotes(text);
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      say(reportError(error, "my assets").message);
    } finally {
      setBusy(false);
      await refresh();
    }
  };
  /** Large drawings are whole again before a record holds them. */
  const wholeOf = async (e: Entry) =>
    e.apart ? ((await recall("drawings", e.key)) ?? undefined) : e.asset;
  const patch = (list: readonly Entry[], change: Patch) =>
    attempt(async () => {
      for (const e of list) await describeOwn(e.key, await wholeOf(e), change);
    });
  const add = (files: readonly File[]) =>
    attempt(async () => {
      if (files.length === 0) return;
      const { source } = query;
      const into: Patch =
        source.at === "collection"
          ? { addTo: source.id }
          : source.at === "favourites"
            ? { favourite: true }
            : {};
      const { keys, problems } = await addToMine(files, into);
      say(...problems);
      setPicked(new Set(keys));
    });
  const save = async (e: Entry) => {
    if (e.asset?.kind === "vector") {
      const { svgText } = await import("../create/svg.ts");
      const whole = (await wholeOf(e)) as VectorAsset | undefined;
      if (!whole) return;
      const text = svgText(whole, (path) => e.colours?.[path.replace(/^color\./, "")]);
      return getPlatform().files.save(
        new Blob([text], { type: "image/svg+xml" }),
        `${safeName(e.name)}.svg`,
      );
    }
    const sha = e.file?.sha256 ?? (e.asset && "storage" in e.asset ? e.asset.storage.sha256 : "");
    const blob = await getPlatform().blobs.getFile(sha);
    if (!blob) return say(`${e.name} is not on this device.`);
    const { extensionOf } = await import("./names.ts");
    const mime = e.asset && "storage" in e.asset ? e.asset.storage.mime : "";
    await getPlatform().files.save(blob, e.file?.name ?? `${safeName(e.name)}${extensionOf(mime)}`);
  };

  const press = (e: React.MouseEvent, entry: Entry, index: number) => {
    if (onPick) {
      noteUse(entry.key);
      setRecent(recentKeys());
      return onPick(entry);
    }
    if (e.shiftKey && last.current) {
      const from = shown.findIndex((x) => x.key === last.current);
      const [a, b] = [Math.min(from, index), Math.max(from, index)];
      if (from >= 0) return setPicked(new Set(shown.slice(a, b + 1).map((x) => x.key)));
    }
    last.current = entry.key;
    if (e.ctrlKey || e.metaKey) return flip(entry.key);
    setPicked(new Set([entry.key]));
  };
  const flip = (key: string) => {
    const next = new Set(picked);
    if (!next.delete(key)) next.add(key);
    setPicked(next);
  };

  const tile = (entry: Entry, cell: ItemProps, index: number) => {
    const uses = entry.projects.length;
    return (
      <div className="as-item" data-picked={picked.has(entry.key) || undefined}>
        <button
          type="button"
          className="asset-thumb"
          data-kind={entry.asset?.kind ?? "document"}
          aria-label={onPick ? `Insert ${entry.name}` : entry.name}
          {...(!onPick && { "aria-pressed": picked.has(entry.key) })}
          {...cell}
          onClick={(e) => press(e, entry, index)}
          onDoubleClick={() => onPick || setAsking({ what: "preview", key: entry.key })}
          onKeyDown={(e) => {
            if (e.key !== " " || onPick) return;
            e.preventDefault();
            setAsking({ what: "preview", key: entry.key });
          }}
        >
          <EntryPicture entry={entry} />
        </button>
        {onPick ? null : (
          <input
            type="checkbox"
            className="as-check"
            tabIndex={cell.tabIndex}
            aria-label={`Select ${entry.name}`}
            checked={picked.has(entry.key)}
            onChange={() => {
              last.current = entry.key;
              flip(entry.key);
            }}
          />
        )}
        <div className="asset-meta">
          <span className="as-words">
            <span className="as-name" title={entry.name}>
              {entry.name}
            </span>
            <small>
              {[
                entry.bytes > 0
                  ? sizeText(entry.bytes)
                  : entry.asset
                    ? kindName(entry.asset.kind)
                    : null,
                uses > 0 ? `${uses} ${uses === 1 ? "project" : "projects"}` : null,
              ]
                .filter(Boolean)
                .join(" · ") || " "}
            </small>
          </span>
          {entry.favourite ? (
            <Star size={13} className="ma-star" fill="currentColor" aria-label="Favourite" />
          ) : null}
        </div>
      </div>
    );
  };

  const sources: { source: Source; name: string; icon: typeof Star; hint?: number }[] = [
    { source: { at: "all" }, name: "All files", icon: LayoutGrid, hint: entries.length },
    { source: { at: "favourites" }, name: "Favourites", icon: Star },
    { source: { at: "recent" }, name: "Used lately", icon: Clock3 },
    { source: { at: "loose" }, name: "In no project", icon: Inbox },
    ...(signedIn && (!onPick || onResource)
      ? [
          {
            source: { at: "organisation" } as Source,
            name: localChosen() ? "Workspace" : "Organisation",
            icon: LibraryBig,
          },
        ]
      : []),
    ...(onPick || own.length === 0
      ? []
      : [
          {
            source: { at: "templates" } as Source,
            name: "Templates",
            icon: LayoutTemplate,
            hint: own.length,
          },
        ]),
  ];
  const nameOf = (source: Source): string =>
    source.at === "shelf"
      ? SHELF_NAMES[source.shelf]
      : source.at === "collection"
        ? (lists.find((l) => l.id === source.id)?.name ?? "")
        : source.at === "project"
          ? (projects.find((p) => p.id === source.id)?.name ?? "")
          : source.at === "tag"
            ? source.id
            : (sources.find((s) => s.source.at === source.at)?.name ?? "");
  const row = (source: Source, name: string, Icon: typeof Star, hint?: number) => (
    <button
      key={JSON.stringify(source)}
      type="button"
      className="home-source"
      aria-current={sameSource(query.source, source) ? "true" : undefined}
      onClick={() => go(source)}
    >
      <Icon size={16} strokeWidth={1.5} aria-hidden />
      <span>{name}</span>
      {hint ? <small>{hint}</small> : null}
    </button>
  );

  const filtered = [query.size, query.colour, query.licence].some(Boolean);
  const list = (
    <nav aria-label="Files">
      {sources.map(({ source, name, icon, hint }) => row(source, name, icon, hint))}
      <hr className="home-line" />
      {SHELVES.filter((s) => count.has(s)).map((s) =>
        row({ at: "shelf", shelf: s }, SHELF_NAMES[s], SHELF_ICONS[s], count.get(s)),
      )}
      {lists.length > 0 || !onPick ? <h2>Collections</h2> : null}
      {lists.map((l) =>
        row(
          { at: "collection", id: l.id },
          l.name,
          Folder,
          entries.filter((e) => e.collections.includes(l.id)).length,
        ),
      )}
      {onPick ? null : (
        <button
          type="button"
          className="home-source"
          onClick={() => setAsking({ what: "name-list", name: "" })}
        >
          <FolderPlus size={16} strokeWidth={1.5} aria-hidden />
          <span>New collection</span>
        </button>
      )}
      {tags.length > 0 ? <h2>Tags</h2> : null}
      {tags.slice(0, 60).map((t) => row({ at: "tag", id: t }, t, Tag))}
    </nav>
  );

  const filter = (
    <MenuTrigger>
      <IconButton icon={ListFilter} label="Sort and filter" aria-pressed={filtered} />
      <Popover placement="bottom end" offset={4}>
        <Menu
          className="menu as-filter"
          onAction={(key) => {
            const [what, value] = String(key).split(":") as [string, string];
            if (what === "order") setQuery({ ...query, order: value as Order });
            else if (what === "size")
              setQuery({ ...query, size: query.size === value ? null : (value as SizeStep) });
            else if (what === "licence")
              setQuery({
                ...query,
                licence: query.licence === value ? null : (value as LicenceState),
              });
            else if (what === "colour")
              setQuery({ ...query, colour: query.colour === value ? null : value });
            else setQuery({ ...query, size: null, colour: null, licence: null });
          }}
        >
          <MenuSection>
            <Header>Sort by</Header>
            {(Object.keys(ORDER_NAMES) as Order[]).map((o) => (
              <MenuItem key={o} id={`order:${o}`} {...tick(query.order === o)}>
                {ORDER_NAMES[o]}
              </MenuItem>
            ))}
          </MenuSection>
          <MenuSection>
            <Header>Size</Header>
            {(Object.keys(SIZE_STEPS) as SizeStep[]).map((s) => (
              <MenuItem key={s} id={`size:${s}`} {...tick(query.size === s)}>
                {SIZE_STEPS[s].name}
              </MenuItem>
            ))}
          </MenuSection>
          <MenuSection>
            <Header>Licence</Header>
            {(Object.keys(LICENCE_NAMES) as LicenceState[]).map((s) => (
              <MenuItem key={s} id={`licence:${s}`} {...tick(query.licence === s)}>
                {LICENCE_NAMES[s]}
              </MenuItem>
            ))}
          </MenuSection>
        </Menu>
      </Popover>
    </MenuTrigger>
  );

  const begin = (template: Template) =>
    attempt(async () => {
      const id = createId("d");
      const now = new Date().toISOString();
      const { doc, name } = template;
      const meta = { ...doc.meta, name, createdAt: now, updatedAt: now };
      await getPlatform().projects.put({ ...structuredClone(doc), id, meta });
      markFresh(id);
      navigate({ name: "editor", id });
    });
  const keepOwn = () =>
    attempt(async () => {
      const { ownThings, packOwn, OWN_EXTENSION } = await import("./own-file.ts");
      const { file, missing } = await packOwn(await ownThings());
      await getPlatform().files.save(file, `My Rune library${OWN_EXTENSION}`);
      say(...(missing ? [`${missing} pictures or fonts are not on this device.`] : []));
    });
  const openOwn = () =>
    attempt(async () => {
      const { readOwn, OWN_EXTENSION } = await import("./own-file.ts");
      const file = await getPlatform().files.open([OWN_EXTENSION]);
      if (!file) return;
      const result = await readOwn(file);
      await refreshTemplates();
      say(result.ok ? result.text : result.message);
    });
  const grid = showsOrganisation ? (
    <Suspense fallback={<p className="home-note">Loading…</p>}>
      <LibraryShelf
        onPick={(resource, orgId) => {
          if (onResource) onResource(resource, orgId);
          else window.location.hash = `#/b/${orgId}/resources/${resource.id}`;
        }}
      />
    </Suspense>
  ) : showsTemplates ? (
    <TemplateShelf list={own} query={query.text} onPick={(t) => void begin(t)} />
  ) : shown.length > 0 ? (
    <WindowGrid groups={groups} sizes={onPick ? SMALL : SIZES} label="Files" keyOf={(e) => e.key}>
      {tile}
    </WindowGrid>
  ) : !ready ? (
    <p className="home-note" role="status">
      Looking through your projects…
    </p>
  ) : entries.length === 0 && !onPick ? (
    <div className="home-empty">
      <h1>No files</h1>
      <Button variant="primary" className="home-start" onPress={() => void choose()}>
        Add files
      </Button>
    </div>
  ) : (
    <p className="home-note">
      {looks.left > 0 ? `Reading ${looks.left} pictures…` : emptyText(query, entries, order)}
    </p>
  );
  const choose = async () => add(await chooseFiles([...ANY_FILE, ...PLAIN_ACCEPT], true));

  const colours = (
    // biome-ignore lint/a11y/useSemanticElements: a row of buttons
    <div className="ma-colours" role="group" aria-label="Colour">
      {(Object.keys(COLOUR_NAMES) as ColourName[]).map((c) => (
        <button
          key={c}
          type="button"
          aria-label={c}
          title={c}
          aria-pressed={query.colour === c}
          style={{ background: COLOUR_NAMES[c] }}
          onClick={() => setQuery({ ...query, colour: query.colour === c ? null : c })}
        />
      ))}
    </div>
  );

  if (onPick) {
    return (
      <div className="ma-pick">
        <div className="ma-side">{list}</div>
        <div className="ma-main">
          <div className="ma-tools">
            {typed === undefined ? (
              <input
                type="search"
                className="input"
                aria-label="Search my assets"
                placeholder="Find"
                value={query.text}
                onChange={(e) => setQuery({ ...query, text: e.target.value })}
              />
            ) : null}
            {apart ? null : colours}
            {apart ? null : filter}
          </div>
          <div className="ma-scroll">{grid}</div>
        </div>
      </div>
    );
  }

  const collection =
    query.source.at === "collection"
      ? lists.find((l) => query.source.at === "collection" && l.id === query.source.id)
      : undefined;
  return (
    <main
      className="home ma"
      data-inspect={chosen.length > 0 || undefined}
      data-over={over || undefined}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const files = [...e.dataTransfer.files];
        if (files.length === 0) return;
        e.preventDefault();
        void add(files);
      }}
    >
      <aside className="home-list">
        <a className="ma-back" href="#/">
          <ChevronLeft size={16} strokeWidth={1.5} aria-hidden /> Projects
        </a>
        {list}
      </aside>
      <header className="home-bar">
        <a className="btn btn-icon ma-narrow" href="#/" aria-label="Projects">
          <ChevronLeft size={16} strokeWidth={1.5} aria-hidden />
        </a>
        <h1 className="home-title ma-wide">{nameOf(query.source)}</h1>
        <select
          className="input ma-narrow ma-select"
          aria-label="Files shown"
          value={JSON.stringify(query.source)}
          onChange={(e) => go(JSON.parse(e.target.value) as Source)}
        >
          {sources.map(({ source, name }) => (
            <option key={name} value={JSON.stringify(source)}>
              {name}
            </option>
          ))}
          <optgroup label="Kinds">
            {SHELVES.filter((s) => count.has(s)).map((s) => (
              <option key={s} value={JSON.stringify({ at: "shelf", shelf: s })}>
                {SHELF_NAMES[s]}
              </option>
            ))}
          </optgroup>
          {lists.length > 0 ? (
            <optgroup label="Collections">
              {lists.map((l) => (
                <option key={l.id} value={JSON.stringify({ at: "collection", id: l.id })}>
                  {l.name}
                </option>
              ))}
            </optgroup>
          ) : null}
          {tags.length > 0 ? (
            <optgroup label="Tags">
              {tags.map((t) => (
                <option key={t} value={JSON.stringify({ at: "tag", id: t })}>
                  {t}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
        <span className="spacer" />
        {apart ? null : colours}
        <input
          type="search"
          className="input home-search"
          aria-label="Search my assets"
          placeholder="Find"
          value={query.text}
          onChange={(e) => setQuery({ ...query, text: e.target.value })}
        />
        {apart ? null : filter}
        <MenuTrigger>
          <IconButton icon={MoreHorizontal} label="More" />
          <Popover placement="bottom end" offset={4}>
            <Menu className="menu">
              <MenuItem icon={Brush} onAction={() => setAsking({ what: "clean" })}>
                Clean up…
              </MenuItem>
              <MenuItem icon={FolderOutput} onAction={() => void keepOwn()}>
                Save templates, presets and kits…
              </MenuItem>
              <MenuItem icon={FolderInput} onAction={() => void openOwn()}>
                Open templates, presets and kits…
              </MenuItem>
              {collection ? (
                <MenuItem
                  icon={Folder}
                  onAction={() =>
                    setAsking({ what: "name-list", id: collection.id, name: collection.name })
                  }
                >
                  Rename collection
                </MenuItem>
              ) : null}
              {collection ? (
                <MenuItem
                  icon={X}
                  onAction={() => {
                    go({ at: "all" });
                    void attempt(() => removeCollection(collection.id));
                  }}
                >
                  Remove collection, keep files
                </MenuItem>
              ) : null}
            </Menu>
          </Popover>
        </MenuTrigger>
        {showsTemplates || showsOrganisation ? null : (
          <Button
            variant="primary"
            className="home-new"
            aria-label="Add files"
            isDisabled={busy}
            onPress={() => void choose()}
          >
            <Plus size={16} strokeWidth={1.75} aria-hidden />
            <span className="ma-wide">Add</span>
          </Button>
        )}
      </header>
      <div className="home-body">
        {notes.length > 0 ? (
          <div className="notice" role="alert">
            {notes.map((n) => (
              <p key={n}>{n}</p>
            ))}
          </div>
        ) : null}
        {unreadable.length > 0 ? (
          <div className="home-note" role="status">
            {`Not listed, as ${unreadable.length === 1 ? "it" : "they"} cannot be read: ${unreadable
              .map((u) => u.name)
              .join(", ")}`}
            <Button onPress={() => setAsking({ what: "clean" })}>Repair</Button>
          </div>
        ) : null}
        {filtered ? (
          <div className="tag-list">
            {[
              query.size && SIZE_STEPS[query.size].name,
              query.licence && LICENCE_NAMES[query.licence],
              query.colour,
            ]
              .filter(Boolean)
              .map((text) => (
                <span key={text} className="tag">
                  <span>{text}</span>
                </span>
              ))}
            <Button
              variant="ghost"
              onPress={() => setQuery({ ...query, size: null, colour: null, licence: null })}
            >
              Clear
            </Button>
          </div>
        ) : null}
        {grid}
      </div>
      {chosen.length > 0 ? (
        <aside className="ma-inspect" aria-label="Details">
          <header>
            <h2>{one ? one.name : `${chosen.length} files`}</h2>
            <IconButton icon={X} label="Close" onPress={() => setPicked(new Set())} />
          </header>
          {one ? (
            <button
              type="button"
              className="ma-large"
              data-kind={one.asset?.kind ?? "document"}
              aria-label={`Preview ${one.name}`}
              onClick={() => setAsking({ what: "preview", key: one.key })}
            >
              <EntryPicture key={one.key} entry={one} ask />
              <Maximize2 size={15} strokeWidth={1.5} aria-hidden />
            </button>
          ) : null}
          {/* biome-ignore lint/a11y/useSemanticElements: a row of buttons */}
          <div className="ma-acts" role="group" aria-label="Actions">
            <IconButton
              icon={Star}
              label={chosen.every((e) => e.favourite) ? "Not a favourite" : "Favourite"}
              aria-pressed={chosen.every((e) => e.favourite)}
              onPress={() => void patch(chosen, { favourite: !chosen.every((e) => e.favourite) })}
            />
            <IconButton
              icon={Tag}
              label="Tags"
              onPress={() => setAsking({ what: "tags", keys: [...picked] })}
            />
            <IconButton
              icon={FolderPlus}
              label="Add to collection"
              onPress={() => setAsking({ what: "list", keys: [...picked] })}
            />
            <IconButton
              icon={FileKey}
              label="Licence"
              isDisabled={!chosen.some((e) => e.asset)}
              onPress={() => setAsking({ what: "licence", keys: [...picked] })}
            />
            {signedIn ? (
              <IconButton
                icon={LibraryBig}
                label="Save to library"
                isDisabled={!chosen.some((e) => e.asset)}
                onPress={() => setAsking({ what: "library", keys: [...picked] })}
              />
            ) : null}
            {one ? (
              <IconButton
                icon={ArrowDownToLine}
                label="Save a copy"
                onPress={() => void save(one)}
              />
            ) : null}
          </div>
          {one ? (
            <Facts
              entry={one}
              lists={lists}
              onLeave={(id) => void patch([one], { removeFrom: id })}
            />
          ) : (
            <p className="as-note">{sizeText(chosen.reduce((sum, e) => sum + e.bytes, 0))}</p>
          )}
          {chosen.every((e) => e.own) ? (
            <Button
              onPress={() =>
                void attempt(async () => {
                  for (const e of chosen) await forget(e.key);
                  setPicked(new Set());
                })
              }
            >
              {chosen.some((e) => e.projects.length === 0)
                ? "Remove from this device"
                : "Forget tags and collections"}
            </Button>
          ) : null}
        </aside>
      ) : null}
      {asking ? (
        <Ask
          asking={asking}
          entries={all}
          lists={lists}
          tags={tags}
          onClose={() => setAsking(null)}
          onTags={(keys, change) => {
            const now = all.filter((e) => keys.includes(e.key));
            // A tag a project gave it stands there, so it is taken away there as well.
            const { removeTags = [] } = change;
            void attempt(async () => {
              for (const e of now) await describeOwn(e.key, await wholeOf(e), change);
              if (removeTags.length === 0) return;
              const left = await changeProjects(
                now.flatMap((e) => e.projects),
                (doc, id) => {
                  const ids = now
                    .flatMap((e) => e.projects.filter((p) => p.id === id).map((p) => p.assetId))
                    .filter((a) => doc.assets[a]?.tags?.some((t) => removeTags.includes(t)));
                  return ids.length > 0
                    ? [{ type: "asset.describe", params: { assetIds: ids, removeTags } }]
                    : [];
                },
              );
              if (left.length > 0) say(`Not changed, as it is open: ${left.join(", ")}`);
            });
          }}
          onLicence={async (keys, change) => {
            const now = all.filter((e) => keys.includes(e.key) && e.asset);
            const left = await changeProjects(
              now.flatMap((e) => e.projects),
              (doc, id) => {
                const ids = now
                  .flatMap((e) => e.projects.filter((p) => p.id === id).map((p) => p.assetId))
                  .filter((a) => doc.assets[a]);
                return ids.length > 0
                  ? [{ type: "asset.describe", params: { assetIds: ids, ...change } }]
                  : [];
              },
            );
            for (const e of now) {
              if (!e.own || !e.asset) continue;
              const credit = { ...e.asset.credit, ...change.credit };
              for (const key of change.clearCredit ?? []) delete credit[key];
              await describeOwn(e.key, undefined, {
                credit: Object.keys(credit).length > 0 ? credit : null,
              });
            }
            await refresh();
            return left.length > 0 ? `Not changed, as it is open: ${left.join(", ")}` : null;
          }}
          onList={(keys, id) =>
            void patch(
              all.filter((e) => keys.includes(e.key)),
              { addTo: id },
            )
          }
          onNamed={(name, id, keys) =>
            void attempt(async () => {
              const made = await saveCollection(name, id);
              for (const e of all.filter((x) => keys?.includes(x.key))) {
                await describeOwn(e.key, await wholeOf(e), { addTo: made });
              }
            })
          }
          onNewList={(keys) => setAsking({ what: "name-list", name: "", keys })}
          onCleaned={() => {
            setAsking(null);
            void refresh();
          }}
        />
      ) : null}
    </main>
  );
}

const tick = (on: boolean) => (on ? { icon: Check } : {});
const safeName = (name: string) => name.replace(/[\\/:*?"<>|]/g, "-").slice(0, 100);
const emptyText = (query: Query, entries: readonly Entry[], recent: Map<string, number>) =>
  entries.some((e) => inSource(e, query.source, recent)) ? "Nothing found" : "Nothing here yet";

/** Colours of the pictures; those not looked at yet are read once somebody filters by colour. */
function useLooks(entries: readonly Entry[], wanted: boolean) {
  const [known, setKnown] = useState<ReadonlyMap<string, { colours?: string[] }>>(new Map());
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    const control = new AbortController();
    void (async () => {
      const now = new Map<string, { colours?: string[] }>(await recallLooks());
      if (control.signal.aborted) return;
      setKnown(new Map(now));
      const pictures = entries.flatMap((e) =>
        e.asset?.kind === "image" || e.asset?.kind === "video" ? [e.asset] : [],
      );
      let shown = performance.now();
      await makeThumbs(pictures, now, control.signal, (key, thumb, rest) => {
        now.set(key, thumb.colours ? { colours: thumb.colours } : {});
        if (rest > 0 && performance.now() - shown < 500) return;
        shown = performance.now();
        setKnown(new Map(now));
        setLeft(rest);
      });
    })();
    return () => control.abort();
  }, [entries, wanted]);
  return { known, left: wanted ? left : 0 };
}

function Facts({
  entry,
  lists,
  onLeave,
}: {
  entry: Entry;
  lists: readonly Collection[];
  onLeave: (id: string) => void;
}) {
  const { asset } = entry;
  const credit = asset?.credit;
  const photo = asset?.kind === "image" ? asset.storage.sha256 : null;
  /** The photo that says where it was taken; a copy of it says so too. */
  const [placed, setPlaced] = useState<string | null>(null);
  useEffect(() => {
    if (!photo) return;
    let gone = false;
    void (async () => {
      const file = await getPlatform().blobs.getFile(photo);
      if (file && (await hasPlace(file)) && !gone) setPlaced(photo);
    })().catch((error) => reportError(error, "place of a photo"));
    return () => {
      gone = true;
    };
  }, [photo]);
  const facts: [string, React.ReactNode][] = [
    ["Kind", asset ? kindName(asset.kind) : SHELF_NAMES[entry.shelf]],
    ["Measures", asset ? measureText(asset) : ""],
    ["Size", entry.bytes > 0 ? sizeText(entry.bytes) : ""],
    ["Added", entry.addedAt ? new Date(entry.addedAt).toLocaleDateString() : ""],
    ["Licence", credit?.license ?? ""],
    ["Author", credit?.author ?? ""],
    ["Ends", credit?.until ? dayText(credit.until) : ""],
    [
      "Source",
      credit?.sourceUrl ? (
        <a key="s" href={credit.sourceUrl} target="_blank" rel="noreferrer">
          {new URL(credit.sourceUrl).hostname}
        </a>
      ) : (
        ""
      ),
    ],
  ];
  return (
    <>
      <dl className="ma-facts">
        {facts.map(([name, value]) =>
          value ? (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {photo && placed === photo ? (
        <p className="as-note">Contains the place where it was taken</p>
      ) : null}
      {entry.tags.length > 0 ? (
        <ul className="tag-list" aria-label="Tags">
          {entry.tags.map((t) => (
            <li key={t} className="tag tag-plain">
              {t}
            </li>
          ))}
        </ul>
      ) : null}
      {entry.collections.length > 0 ? (
        <section>
          <h3>Collections</h3>
          <ul className="ma-places">
            {lists
              .filter((l) => entry.collections.includes(l.id))
              .map((l) => (
                <li key={l.id}>
                  <span>{l.name}</span>
                  <IconButton
                    icon={X}
                    label={`Take out of ${l.name}`}
                    onPress={() => onLeave(l.id)}
                  />
                </li>
              ))}
          </ul>
        </section>
      ) : null}
      {entry.projects.length > 0 ? (
        <section>
          <h3>Projects</h3>
          <ul className="ma-places">
            {entry.projects.map((p) => (
              <li key={`${p.id} ${p.assetId}`}>
                <a href={`#/p/${p.id}`}>{p.name}</a>
                <small>{p.uses > 0 ? `${p.uses}×` : "Unused"}</small>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Ask({
  asking,
  entries,
  lists,
  tags,
  onClose,
  onTags,
  onLicence,
  onList,
  onNamed,
  onNewList,
  onCleaned,
}: {
  asking: NonNullable<Asking>;
  entries: readonly Entry[];
  lists: readonly Collection[];
  tags: readonly string[];
  onClose: () => void;
  onTags: (keys: string[], change: Patch) => void;
  onLicence: (
    keys: string[],
    change: { credit?: Asset["credit"]; clearCredit?: (keyof NonNullable<Asset["credit"]>)[] },
  ) => Promise<string | null>;
  onList: (keys: string[], id: string) => void;
  onNamed: (name: string, id?: string, keys?: string[]) => void;
  onNewList: (keys: string[]) => void;
  onCleaned: () => void;
}) {
  const [name, setName] = useState(asking.what === "name-list" ? asking.name : "");
  if (asking.what === "clean") {
    return (
      <Suspense fallback={null}>
        <CleanUpDialog onClose={onCleaned} />
      </Suspense>
    );
  }
  if (asking.what === "library") {
    const files = entries.flatMap((e) =>
      e.asset && asking.keys.includes(e.key)
        ? outgoing(
            { ...e.asset, name: e.name, tags: [...e.tags] },
            (path) => e.colours?.[path.replace(/^color\./, "")],
            e.apart ? () => recall("drawings", e.key) : undefined,
          )
        : [],
    );
    return (
      <Suspense fallback={null}>
        <SaveToLibrary files={files} onClose={onClose} />
      </Suspense>
    );
  }
  if (asking.what === "preview") {
    const entry = entries.find((e) => e.key === asking.key);
    if (!entry) return null;
    const resolve = (path: string) => entry.colours?.[path.replace(/^color\./, "")];
    return (
      <Dialog title={entry.name} isOpen wide onOpenChange={(open) => !open && onClose()}>
        {entry.asset && !entry.apart ? (
          <Suspense fallback={null}>
            <AssetPreview asset={entry.asset} resolve={resolve} />
          </Suspense>
        ) : (
          <div className="pv" data-kind={entry.asset?.kind ?? "document"}>
            <EntryPicture entry={entry} ask />
          </div>
        )}
      </Dialog>
    );
  }
  if (asking.what === "name-list") {
    return (
      <Dialog
        title={asking.id ? "Rename collection" : "New collection"}
        isOpen
        onOpenChange={(open) => !open && onClose()}
      >
        <Form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onNamed(name, asking.id, asking.keys);
            onClose();
          }}
        >
          <TextField label="Name" value={name} onChange={setName} autoFocus maxLength={80} />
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
  const chosen = entries.filter((e) => asking.keys.includes(e.key));
  if (asking.what === "tags") {
    return (
      <TagDialog
        assets={chosen}
        known={tags}
        onClose={onClose}
        onSave={(change) => onTags(asking.keys, change)}
      />
    );
  }
  if (asking.what === "licence") {
    return (
      <Suspense fallback={null}>
        <LicenceDialog
          assets={chosen.flatMap((e) => e.asset ?? [])}
          onClose={onClose}
          onSave={(change) =>
            onLicence(asking.keys, {
              ...(change.credit && { credit: change.credit }),
              ...(change.clearCredit && { clearCredit: change.clearCredit }),
            })
          }
        />
      </Suspense>
    );
  }
  return (
    <Dialog title="Add to collection" isOpen onOpenChange={(open) => !open && onClose()}>
      <ul className="page-list">
        {lists.map((l) => (
          <li key={l.id}>
            <RacButton
              className="list-item"
              onPress={() => {
                onList(asking.keys, l.id);
                onClose();
              }}
            >
              {l.name}
            </RacButton>
          </li>
        ))}
        <li>
          <RacButton className="list-item" onPress={() => onNewList(asking.keys)}>
            New collection…
          </RacButton>
        </li>
      </ul>
    </Dialog>
  );
}
