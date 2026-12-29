/** My assets from inside a project. */
import { useContext, useState } from "react";
import { SessionContext } from "../composition/context.tsx";
import { useEditorStore } from "../editor/store-context.tsx";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import { Dialog } from "../ui/primitives.tsx";
import { MyAssets } from "./MyAssets.tsx";
import { takeAsset, takeInto } from "./take.ts";

export default function TakeDialog({ onClose }: { onClose: () => void }) {
  const store = useEditorStore();
  const session = useContext(SessionContext);
  const [said, setSaid] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <Dialog title="My assets" isOpen wide onOpenChange={(open) => !open && onClose()}>
      {said ? (
        <p className={said.ok ? "as-note" : "field-error"} role={said.ok ? "status" : "alert"}>
          {said.message}
        </p>
      ) : null}
      <MyAssets
        onResource={async (resource, orgId) => {
          setSaid({ ok: true, message: `Getting ${resource.name}…` });
          try {
            const [{ resourceToAsset }, { endpoints }, { getSyncEngine }] = await Promise.all([
              import("../business/library/as-asset.ts"),
              import("../business/query.ts"),
              import("../sync/instance.ts"),
            ]);
            const r = await resourceToAsset(resource, orgId, {
              endpoints,
              platform: getPlatform(),
              knowFile: getSyncEngine().knowFile,
            });
            const result = r.ok ? await takeAsset(store, session, r.asset) : r;
            if (result.ok && !("message" in result && result.message)) onClose();
            else setSaid({ ok: result.ok, message: "message" in result ? result.message : "" });
          } catch (error) {
            setSaid({ ok: false, message: reportError(error, "library").message });
          }
        }}
        onPick={(entry) =>
          void takeInto(store, session, entry).then((result) => {
            if (result.ok && !result.message) onClose();
            else setSaid(result);
          })
        }
      />
    </Dialog>
  );
}
