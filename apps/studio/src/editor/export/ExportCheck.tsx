/** Before exporting: what the chosen format loses, where it is, and what keeps it. */

import { assetUses } from "@rune/document";
import { useEffect, useMemo, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { dayOf } from "../../licences/check.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button } from "../../ui/primitives.tsx";
import { UsesDialog } from "../assets/UsesDialog.tsx";
import { LayoutExport } from "../layout-check/LayoutExport.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { exportLosses, type Loss, licencesOf, type MissingFile, missingFiles } from "./check.ts";
import { type ExportSettings, FORMATS } from "./formats.ts";
import { LicenceList } from "./LicenceList.tsx";
import { PreflightList, showElements } from "./PreflightList.tsx";

const labelOf = (id: string) => FORMATS.find((f) => f.id === id)?.label ?? id;

export function ExportCheck({
  settings,
  onChange,
  onLeave,
  profile,
}: {
  /** With only the pages that will be exported. */
  settings: ExportSettings;
  onChange: (patch: Partial<ExportSettings>) => void;
  onLeave: () => void;
  profile?: Uint8Array | undefined;
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selected);
  const losses = useMemo(() => exportLosses(doc, settings, selection), [doc, settings, selection]);
  const [missing, setMissing] = useState<MissingFile[]>([]);
  const [replacing, setReplacing] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    const { blobs } = getPlatform();
    missingFiles(doc, settings, (sha) => blobs.has(sha), selection).then(
      (found) => current && setMissing(found),
      // Storage that cannot be read is reported by the export itself.
      () => current && setMissing([]),
    );
    return () => {
      current = false;
    };
  }, [doc, settings, selection]);

  const show = (nodeIds: string[], at = doc) => {
    showElements(store, at, nodeIds);
    onLeave();
  };

  const licences = useMemo(
    () => licencesOf(doc, settings, dayOf(new Date()), selection),
    [doc, settings, selection],
  );
  const showAsset = (assetId: string) => {
    const nodeIds = assetUses(doc, assetId).flatMap((use) => (use.at === "node" ? use.nodeId : []));
    // Only a corrected copy of it may be placed: that is where it is seen.
    const copies = Object.values(doc.assets).filter(
      (a) => a.kind === "image" && a.edit?.source === assetId,
    );
    const more = copies.flatMap((a) =>
      assetUses(doc, a.id).flatMap((use) => (use.at === "node" ? use.nodeId : [])),
    );
    show([...new Set([...nodeIds, ...more])]);
  };

  const preflight = (
    <>
      <LicenceList findings={licences} onShow={showAsset} />
      <PreflightList settings={settings} profile={profile} onChange={onChange} onShow={show} />
      <LayoutExport settings={settings} onShow={show} />
    </>
  );
  if (losses.length === 0 && missing.length === 0) return preflight;
  return (
    <>
      <section className="xp-check" aria-label="Export check">
        {missing.length > 0 ? (
          <>
            <h3>Files missing on this device</h3>
            <ul>
              {missing.map((file) => (
                <li key={file.assetId}>
                  <span>{file.name}</span>
                  {doc.assets[file.assetId]?.kind === "image" ? (
                    <Button onPress={() => setReplacing(file.assetId)}>Replace</Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {losses.length > 0 ? (
          <>
            <h3>Not kept in {labelOf(settings.format)}</h3>
            <ul>
              {losses.map((loss) => (
                <li key={loss.id}>
                  {loss.nodeIds.length > 0 ? (
                    <RacButton
                      className="xp-lost"
                      aria-label={`Show ${loss.label}, ${loss.nodeIds.length}`}
                      onPress={() => show(loss.nodeIds)}
                    >
                      {loss.label} <small>{loss.nodeIds.length}</small>
                    </RacButton>
                  ) : (
                    <span>{loss.label}</span>
                  )}
                  {loss.fix ? (
                    <Button onPress={() => loss.fix && onChange(loss.fix.settings)}>
                      {loss.fix.label}
                    </Button>
                  ) : null}
                  {loss.keptBy.map((format) => (
                    <Button
                      key={format}
                      aria-label={`Use ${labelOf(format)}, keeps ${loss.label}`}
                      onPress={() => onChange({ format })}
                    >
                      {labelOf(format)}
                    </Button>
                  ))}
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {replacing ? <UsesDialog assetId={replacing} onClose={() => setReplacing(null)} /> : null}
      </section>
      {preflight}
    </>
  );
}
