/** Earlier versions of the project: look at one beside the design of today, and bring it back. */
import { loadDocument, type RuneDocument } from "@rune/document";
import { Ellipsis } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { reportError } from "../../engine/errors.ts";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { FrameThumb } from "../../features/projects/FrameThumb.tsx";
import { getPlatform } from "../../platform/index.ts";
import type { VersionInfo } from "../../platform/types.ts";
import { Button, Dialog, Menu, MenuItem, TextField } from "../../ui/primitives.tsx";
import { nodeLabel } from "../node-meta.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { lostElements } from "./lost.ts";
import "./history.css";

const DAY = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" });
const TIME = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

const titleOf = (v: VersionInfo) =>
  v.label || (v.reason === "restore" ? "Before restoring" : TIME.format(new Date(v.at)));

function byDay(versions: readonly VersionInfo[]): [string, VersionInfo[]][] {
  const days = new Map<string, VersionInfo[]>();
  for (const v of versions) {
    const day = DAY.format(new Date(v.at));
    days.set(day, [...(days.get(day) ?? []), v]);
  }
  return [...days];
}

export default function HistoryPanel() {
  const store = useEditorStore();
  const projectId = useEditor((s) => s.doc.id);
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<VersionInfo | null>(null);
  const [open, setOpen] = useState<{ info: VersionInfo; doc: RuneDocument } | null>(null);
  const history = getPlatform().versions;

  const refresh = useCallback(
    async () => setVersions(await getPlatform().versions.list(projectId)),
    [projectId],
  );
  const attempt = useCallback(async (work: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(reportError(error, "versions").message);
    }
  }, []);
  useEffect(() => void attempt(refresh), [attempt, refresh]);

  const keep = () =>
    attempt(async () => {
      await history.add(store.getState().doc, { reason: "manual", label: name.trim() });
      setName("");
      await refresh();
    });
  const look = (info: VersionInfo) =>
    attempt(async () => {
      const loaded = loadDocument(await history.get(projectId, info.id));
      if (loaded.ok) setOpen({ info, doc: loaded.doc });
      else setProblem(`This version cannot be read. ${loaded.message}`);
    });

  return (
    <div className="hy">
      <form
        className="hy-keep"
        onSubmit={(e) => {
          e.preventDefault();
          void keep();
        }}
      >
        <TextField
          label="Keep this version"
          placeholder="Name"
          value={name}
          onChange={setName}
          maxLength={120}
        />
        <Button type="submit" isDisabled={!name.trim()}>
          Keep
        </Button>
      </form>
      {problem ? (
        <p className="field-error" role="alert">
          {problem}
        </p>
      ) : null}
      {versions?.length === 0 ? <p className="hint">No earlier versions</p> : null}
      {byDay(versions ?? []).map(([day, list]) => (
        <section key={day} aria-label={day}>
          <h3 className="hy-day">{day}</h3>
          <ul className="hy-list">
            {list.map((v) => (
              <li key={v.id} data-named={v.label ? "" : undefined}>
                <button type="button" className="hy-version" onClick={() => void look(v)}>
                  <span className="hy-name">{titleOf(v)}</span>
                  {v.label || v.reason === "restore" ? (
                    <span className="hy-time">{TIME.format(new Date(v.at))}</span>
                  ) : null}
                </button>
                <Menu
                  trigger={
                    <RacButton className="btn btn-icon" aria-label={`Actions for ${titleOf(v)}`}>
                      <Ellipsis size={16} aria-hidden />
                    </RacButton>
                  }
                >
                  <MenuItem id="rename" onAction={() => setRenaming(v)}>
                    {v.label ? "Rename" : "Name"}
                  </MenuItem>
                  <MenuItem
                    id="delete"
                    onAction={() =>
                      void attempt(async () => {
                        await history.remove(projectId, [v.id]);
                        await refresh();
                      })
                    }
                  >
                    Delete
                  </MenuItem>
                </Menu>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {renaming ? (
        <Rename
          version={renaming}
          onClose={() => setRenaming(null)}
          onSave={(label) =>
            attempt(async () => {
              await history.rename(projectId, renaming.id, label);
              await refresh();
            })
          }
        />
      ) : null}
      {open ? (
        <Compare
          key={open.info.id}
          info={open.info}
          then={open.doc}
          onClose={() => setOpen(null)}
          onRestored={() => {
            setOpen(null);
            void attempt(refresh);
          }}
        />
      ) : null}
    </div>
  );
}

function Rename({
  version,
  onClose,
  onSave,
}: {
  version: VersionInfo;
  onClose: () => void;
  onSave: (label: string) => Promise<void>;
}) {
  const [label, setLabel] = useState(version.label);
  return (
    <Dialog title="Name version" isOpen onOpenChange={(o) => !o && onClose()}>
      <form
        className="hy-rename"
        onSubmit={(e) => {
          e.preventDefault();
          void onSave(label.trim()).finally(onClose);
        }}
      >
        <TextField label="Name" value={label} onChange={setLabel} maxLength={120} autoFocus />
        <Button type="submit" variant="primary">
          Save
        </Button>
      </form>
    </Dialog>
  );
}

function Compare({
  info,
  then,
  onClose,
  onRestored,
}: {
  info: VersionInfo;
  then: RuneDocument;
  onClose: () => void;
  onRestored: () => void;
}) {
  const store = useEditorStore();
  const now = useEditor((s) => s.doc);
  const active = useEditor((s) => s.activePageId);
  const selection = useEditor((s) => s.selection);
  const mode = useEditor((s) => s.mode);
  const [pageId, setPageId] = useState(then.pages[active] ? active : (then.pageOrder[0] ?? active));
  const [problem, setProblem] = useState<string | null>(null);
  const thenUrls = useAssetUrls(then.assets);
  const nowUrls = useAssetUrls(now.assets);
  const thenUrl = useCallback((id: string) => thenUrls.get(id), [thenUrls]);
  const nowUrl = useCallback((id: string) => nowUrls.get(id), [nowUrls]);
  const word = now.meta.kind === "website" ? "page" : "frame";
  const lost = lostElements(then, now, pageId);
  const chosen = selection && then.nodes[selection]?.parentId ? now.nodes[selection] : undefined;

  const restore = async (only: { pageId?: string; nodeId?: string }, label: string) => {
    setProblem(null);
    try {
      // The design of this moment stays in the list, even after the undo steps are gone.
      await getPlatform().versions.add(store.getState().doc, { reason: "restore" });
      const result = store
        .getState()
        .dispatch([{ type: "version.restore", params: { document: then, ...only } }], { label });
      if (!result.ok) return setProblem(result.error.message);
      if (only.pageId) store.getState().setActivePage(only.pageId);
      if (only.nodeId) store.getState().select(only.nodeId);
      onRestored();
    } catch (error) {
      setProblem(reportError(error, "restore version").message);
    }
  };

  return (
    <Dialog title={titleOf(info)} isOpen wide onOpenChange={(o) => !o && onClose()}>
      <div className="hy-compare">
        {then.pageOrder.length > 1 ? (
          <div className="hy-pages" role="radiogroup" aria-label={`Choose a ${word}`}>
            {then.pageOrder.map((id) => (
              <label key={id} data-on={id === pageId || undefined}>
                <input
                  type="radio"
                  name="history-page"
                  className="sr-only"
                  checked={id === pageId}
                  onChange={() => setPageId(id)}
                />
                {then.pages[id]?.name}
              </label>
            ))}
          </div>
        ) : null}
        <div className="hy-sides">
          <figure>
            <figcaption>Then</figcaption>
            <div>
              <FrameThumb doc={then} pageId={pageId} assetUrl={thenUrl} title="Then" />
            </div>
          </figure>
          <figure>
            <figcaption>Now</figcaption>
            <div>
              {now.pages[pageId] ? (
                <FrameThumb doc={now} pageId={pageId} assetUrl={nowUrl} title="Now" />
              ) : (
                <p className="hint">Deleted</p>
              )}
            </div>
          </figure>
        </div>
        {lost.length > 0 ? (
          <section aria-label="Deleted since">
            <h3 className="hy-day">Deleted since</h3>
            <ul className="hy-lost">
              {lost.map((node) => (
                <li key={node.id}>
                  <span>{nodeLabel(node, mode)}</span>
                  <Button onPress={() => void restore({ nodeId: node.id }, "Bring back element")}>
                    Bring back
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {problem ? (
          <p className="field-error" role="alert">
            {problem}
          </p>
        ) : null}
        <footer className="hy-actions">
          {chosen ? (
            <Button onPress={() => void restore({ nodeId: chosen.id }, "Restore element")}>
              {`Only “${nodeLabel(chosen, mode)}”`}
            </Button>
          ) : null}
          {then.pageOrder.length > 1 || !now.pages[pageId] ? (
            <Button onPress={() => void restore({ pageId }, `Restore ${word}`)}>
              {`Only this ${word}`}
            </Button>
          ) : null}
          <Button variant="primary" onPress={() => void restore({}, "Restore version")}>
            Restore everything
          </Button>
        </footer>
      </div>
    </Dialog>
  );
}
