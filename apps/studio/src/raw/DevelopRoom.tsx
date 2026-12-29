/** Develops one RAW photo: the picture on the left, everything that can be set on the right. */
import { NEUTRAL, type Settings, tidy } from "@rune/raw";
import {
  ClipboardCopy,
  ClipboardPaste,
  Download,
  Images,
  Printer,
  Redo2,
  RotateCcw,
  SquareSplitHorizontal,
  Undo2,
  ZoomIn,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Heading, Modal, ModalOverlay, Dialog as RacDialog } from "react-aria-components";
import { useStore } from "zustand";
import { IconAction, IconToggle } from "../editor/controls/index.tsx";
import { SwitchRow } from "../editor/inspector/words.tsx";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { Button, Segmented } from "../ui/primitives.tsx";
import { ApplyDialog } from "./ApplyDialog.tsx";
import { Controls } from "./Controls.tsx";
import { Histogram } from "./Histogram.tsx";
import type { Proof, RawFacts } from "./protocol.ts";
import { isRawAsset, makeStorage, openAsset, putBack, type RawAsset } from "./raw-asset.ts";
import { developRoom } from "./room.tsx";
import { SaveDialog } from "./SaveDialog.tsx";
import { Stage } from "./Stage.tsx";
import type { RawSession } from "./session.ts";
import { usePicture, type View } from "./use-picture.ts";
import { useSteps } from "./use-steps.ts";
import "./raw.css";

type Open = { session: RawSession; facts: RawFacts };

export default function DevelopRoom({
  assetId,
  onOpen,
}: {
  assetId: string;
  onOpen: (assetId: string | null) => void;
}) {
  const asset = useEditor((s) => s.doc.assets[assetId]);
  const close = useCallback(() => onOpen(null), [onOpen]);
  const raw = isRawAsset(asset) ? asset : null;
  useEffect(() => {
    if (!raw) close();
  }, [raw, close]);
  return raw ? <Room asset={raw} onClose={close} /> : null;
}

function Room({ asset, onClose }: { asset: RawAsset; onClose: () => void }) {
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const [open, setOpen] = useState<Open | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { settings, drag, release, set, undo, redo, canUndo, canRedo } = useSteps(
    tidy({ ...NEUTRAL, ...asset.raw.settings } as Settings),
  );
  const [view, setView] = useState<View>({ at: null, width: 0, height: 0 });
  const [before, setBefore] = useState(false);
  const [picking, setPicking] = useState(false);
  const [proof, setProof] = useState<Proof | null>(null);
  const [size, setSize] = useState(asset.raw.size);
  const [dialog, setDialog] = useState<"save" | "apply" | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const stop = useRef<AbortController | null>(null);
  const copied = useStore(developRoom, (s) => s.copied);
  const others = Object.values(assets)
    .filter(isRawAsset)
    .filter((a) => a.id !== asset.id);

  const first = useRef(asset);
  useEffect(() => {
    let live = true;
    let mine: RawSession | null = null;
    openAsset(first.current).then(
      (made) => {
        mine = made.session;
        if (live) setOpen(made);
        else made.session.close();
      },
      (e: unknown) => {
        if (live) setError(e instanceof Error ? e.message : "This photo could not be opened.");
      },
    );
    return () => {
      live = false;
      stop.current?.abort();
      mine?.close();
    };
  }, []);

  const facts = open?.facts ?? null;
  const full = useMemo(
    () => (facts ? { width: facts.width, height: facts.height } : null),
    [facts],
  );
  const shown = usePicture(open?.session ?? null, full, before ? NEUTRAL : settings, view, proof);
  const change = useCallback((c: Partial<View>) => setView((v) => ({ ...v, ...c })), []);
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "This photo could not be developed.");

  const done = async () => {
    if (!open) return;
    const control = new AbortController();
    stop.current = control;
    setError(null);
    setSaving(0);
    try {
      const storage = await makeStorage(open.session, settings, size, {
        signal: control.signal,
        onProgress: setSaving,
      });
      if (control.signal.aborted) return;
      const problem = await putBack(store, [{ assetId: asset.id, storage, settings, size }]);
      if (problem) setError(problem);
      else onClose();
    } catch (e) {
      if (!control.signal.aborted) fail(e);
    } finally {
      setSaving(null);
    }
  };
  const changed =
    size !== asset.raw.size ||
    JSON.stringify(tidy(settings)) !== JSON.stringify(tidy(asset.raw.settings as Settings));
  const message = error ?? shown.error;

  return (
    <ModalOverlay className="overlay" isOpen onOpenChange={(o) => !o && onClose()}>
      <Modal>
        <RacDialog className="rw-room">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: undo and redo from anywhere */}
          <div
            className="rw-all"
            onKeyDown={(e) => {
              if (!(e.ctrlKey || e.metaKey) || dialog) return;
              const key = e.key.toLowerCase();
              if (key !== "z" && key !== "y") return;
              e.preventDefault();
              e.stopPropagation();
              if (key === "y" || e.shiftKey) redo();
              else undo();
            }}
          >
            <header className="rw-head">
              <div className="rw-title">
                <Heading slot="title">{asset.name}</Heading>
                <p>{[asset.raw.camera, facts?.shot].filter(Boolean).join(" · ")}</p>
              </div>
              <div className="rw-tools" role="toolbar" aria-label="Develop">
                <IconAction label="Undo" icon={Undo2} onPress={undo} isDisabled={!canUndo} />
                <IconAction label="Redo" icon={Redo2} onPress={redo} isDisabled={!canRedo} />
                <IconAction
                  label="Reset all"
                  icon={RotateCcw}
                  onPress={() => set(NEUTRAL)}
                  isDisabled={JSON.stringify(tidy(settings)) === JSON.stringify(tidy(NEUTRAL))}
                />
                <span className="rw-gap" />
                <IconToggle
                  label="Before"
                  icon={SquareSplitHorizontal}
                  isOn={before}
                  onChange={setBefore}
                />
                <IconToggle
                  label="Full size"
                  icon={ZoomIn}
                  isOn={!!view.at}
                  onChange={(on) => change({ at: on ? { u: 0.5, v: 0.5 } : null })}
                />
                <IconToggle
                  label="Proof for print"
                  icon={Printer}
                  isOn={!!proof}
                  onChange={(on) =>
                    setProof(on ? { paper: "coated", asPaper: true, mark: false } : null)
                  }
                />
                <span className="rw-gap" />
                <IconAction
                  label="Copy settings"
                  icon={ClipboardCopy}
                  onPress={() => developRoom.setState({ copied: settings })}
                />
                <IconAction
                  label="Paste settings"
                  icon={ClipboardPaste}
                  onPress={() => copied && set(copied)}
                  isDisabled={!copied}
                />
                <IconAction
                  label="Apply to other photos"
                  icon={Images}
                  onPress={() => setDialog("apply")}
                  isDisabled={others.length === 0 || !open}
                />
                <IconAction
                  label="Save as a file"
                  icon={Download}
                  onPress={() => setDialog("save")}
                  isDisabled={!open}
                />
              </div>
              <div className="rw-end">
                <Button onPress={onClose}>Cancel</Button>
                <Button
                  variant="primary"
                  isDisabled={!open || saving !== null || !changed}
                  onPress={() => void done()}
                >
                  Done
                </Button>
              </div>
            </header>
            <div className="rw-body">
              <div className="rw-view">
                {full ? (
                  <Stage
                    size={full}
                    small={shown.small}
                    part={shown.part}
                    view={view}
                    picking={picking}
                    undo={undo}
                    redo={redo}
                    onView={change}
                    onPick={(u, v) => {
                      open?.session.greyAt(u, v).then((light) => {
                        if (light) {
                          set({ ...settings, ...light });
                          setPicking(false);
                        } else setError("This place is too dark or too bright. Pick another.");
                      }, fail);
                    }}
                  />
                ) : null}
                {!shown.small && !message ? <p className="rw-wait">Opening…</p> : null}
                {message ? (
                  <p className="rw-error" role="alert">
                    {message}
                  </p>
                ) : null}
                {saving !== null ? (
                  <progress
                    className="rw-progress"
                    value={saving}
                    max={1}
                    aria-label="Developing"
                  />
                ) : null}
              </div>
              <aside className="rw-side" aria-label="Settings">
                <Histogram picture={shown.small} />
                {facts?.notes.map((note) => (
                  <p key={note} className="rw-note">
                    {note}
                  </p>
                ))}
                {proof ? (
                  <div className="rw-proof">
                    <Segmented
                      label="Paper"
                      value={proof.paper}
                      onChange={(paper) => setProof({ ...proof, paper })}
                      options={[
                        { id: "coated", label: "Coated" },
                        { id: "uncoated", label: "Uncoated" },
                      ]}
                    />
                    <SwitchRow
                      label="Show the paper's white"
                      isOn={proof.asPaper}
                      onChange={(asPaper) => setProof({ ...proof, asPaper })}
                    />
                    <SwitchRow
                      label="Mark colours that cannot be printed"
                      isOn={proof.mark}
                      onChange={(mark) => setProof({ ...proof, mark })}
                    />
                  </div>
                ) : null}
                {facts ? (
                  <Controls
                    settings={settings}
                    facts={facts}
                    drag={drag}
                    release={release}
                    set={set}
                    picking={picking}
                    onPick={setPicking}
                    onAuto={() => {
                      open?.session.auto().then((a) => set({ ...settings, ...a }), fail);
                    }}
                  />
                ) : null}
                {full ? (
                  <div className="rw-proof">
                    <Segmented
                      label="Size in the project"
                      value={size}
                      onChange={setSize}
                      options={[
                        {
                          id: "half",
                          label: `${Math.floor(full.width / 2)} × ${Math.floor(full.height / 2)}`,
                          title: "Quick",
                        },
                        {
                          id: "full",
                          label: `${full.width} × ${full.height}`,
                          title: "Takes a minute or more",
                        },
                      ]}
                    />
                  </div>
                ) : null}
              </aside>
            </div>
          </div>
          {dialog === "save" && open ? (
            <SaveDialog
              session={open.session}
              settings={settings}
              name={asset.name}
              onClose={() => setDialog(null)}
            />
          ) : null}
          {dialog === "apply" ? (
            <ApplyDialog
              store={store}
              settings={settings}
              others={others}
              onClose={() => setDialog(null)}
            />
          ) : null}
        </RacDialog>
      </Modal>
    </ModalOverlay>
  );
}
