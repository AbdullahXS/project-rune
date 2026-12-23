/**
 * Runs one installed extension. Extension code is untrusted: the SDK's host owns the frame (its
 * sandbox, address and integrity check) and is the only way it reaches data; the token stays
 * here. The contract is docs/developers/extensions.md.
 */
import { createHost, type Grant } from "@rune/extension-sdk/host";
import { useEffect, useRef, useState } from "react";
import type { Org } from "../../api/endpoints.ts";
import { errorMessage } from "../../api/messages.ts";
import { apiBase } from "../../api/server.ts";
import { reportError } from "../../engine/errors.ts";
import { Region } from "../../engine/Region.tsx";
import { getPlatform } from "../../platform/index.ts";
import { endpoints, unwrap } from "../query.ts";
import { Notice } from "../ui.tsx";

const PROBLEMS: Record<string, string> = {
  integrity: "The extension's file doesn't match the catalogue, so it wasn't run.",
  load_failed: "The extension didn't start.",
  navigated: "The extension tried to leave and was stopped.",
};

function Sandbox({ org, id, name }: { org: Org; id: string; name: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(480);
  const [toast, setToast] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    let gone = false;
    let disconnect = () => {};
    void (async () => {
      const r = await endpoints.integrations.package(org.id, id);
      if (gone) return;
      if (!r.ok) return setProblem(errorMessage(r.error));
      disconnect = createHost({
        iframe: node,
        package: r.data,
        apiBase: apiBase() ?? "",
        getGrant: () => unwrap(endpoints.integrations.grant(org.id, id)) as Promise<Grant>,
        onToast: setToast,
        onResize: setHeight,
        onDownload: (file, mime, text) =>
          void getPlatform()
            .files.save(new Blob([text], { type: mime }), file)
            .catch((error) => reportError(error, "extension-download")),
        onError: (error) => setProblem(PROBLEMS[error.code] ?? "The extension stopped working."),
      });
    })();
    return () => {
      gone = true;
      disconnect();
    };
  }, [org.id, id]);

  return (
    <>
      {problem ? <Notice tone="error">{problem}</Notice> : null}
      {toast ? <Notice>{toast}</Notice> : null}
      <iframe ref={frame} className="bz-extension" title={name} style={{ height }} />
    </>
  );
}

export function ExtensionFrame(props: { org: Org; id: string; name: string }) {
  return (
    <Region name={props.name}>
      <Sandbox {...props} />
    </Region>
  );
}
