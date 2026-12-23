/**
 * "From library" control for the editor's asset panel. It fits `editorExtensions.assets`; the
 * editor does not import it, so whoever registers it decides where it loads.
 */
import { useState } from "react";
import { useEditorStore } from "../../editor/store-context.tsx";
import { getPlatform } from "../../platform/index.ts";
import { getSyncEngine } from "../../sync/instance.ts";
import { Button } from "../../ui/primitives.tsx";
import { endpoints } from "../query.ts";
import { resourceToAsset } from "./as-asset.ts";
import ResourcePicker from "./ResourcePicker.tsx";

export default function LibraryAssets() {
  const store = useEditorStore();
  const [picking, setPicking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <>
      <Button onPress={() => setPicking(true)}>From library…</Button>
      {notice ? (
        <p className="field-error" role="alert">
          {notice}
        </p>
      ) : null}
      {picking ? (
        <ResourcePicker
          onClose={() => setPicking(false)}
          onPick={async (resource, orgId) => {
            setPicking(false);
            setNotice(null);
            const platform = getPlatform();
            const r = await resourceToAsset(resource, orgId, {
              endpoints,
              platform,
              knowFile: getSyncEngine().knowFile,
            });
            if (!r.ok) return setNotice(r.message);
            const done = store
              .getState()
              .dispatch([{ type: "asset.add", params: { asset: r.asset } }], {
                label: "Add from library",
              });
            if (!done.ok) setNotice(done.error.message);
          }}
        />
      ) : null}
    </>
  );
}
