/**
 * "From library" control for the editor's asset panel. It fits `editorExtensions.assets`; the
 * editor does not import it, so whoever registers it decides where it loads.
 */
import { useContext, useState } from "react";
import { takeAsset } from "../../assets/take.ts";
import { SessionContext } from "../../composition/context.tsx";
import { useEditorStore } from "../../editor/store-context.tsx";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { Button } from "../../ui/primitives.tsx";
import { endpoints } from "../query.ts";
import { resourceToAsset } from "./as-asset.ts";
import ResourcePicker from "./ResourcePicker.tsx";

export default function LibraryAssets() {
  const store = useEditorStore();
  const session = useContext(SessionContext);
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <>
      <Button onPress={() => setPicking(true)} isDisabled={busy !== null}>
        {busy ? `Getting ${busy}…` : "From library…"}
      </Button>
      {notice?.message ? (
        <p className={notice.ok ? "as-note" : "field-error"} role={notice.ok ? "status" : "alert"}>
          {notice.message}
        </p>
      ) : null}
      {picking ? (
        <ResourcePicker
          onClose={() => setPicking(false)}
          onPick={async (resource, orgId) => {
            setPicking(false);
            setNotice(null);
            setBusy(resource.name);
            const platform = getPlatform();
            try {
              const r = await resourceToAsset(resource, orgId, {
                endpoints,
                platform,
                knowFile: getSyncEngine().knowFile,
              });
              setNotice(r.ok ? await takeAsset(store, session, r.asset) : r);
            } catch (error) {
              setNotice({ ok: false, message: reportError(error, "library").message });
            } finally {
              setBusy(null);
            }
          }}
        />
      ) : null}
    </>
  );
}
