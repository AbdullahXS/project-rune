import type { Candidate } from "@rune/engine/generate";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Radio, RadioGroup } from "react-aria-components";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { FrameThumb } from "../../features/projects/FrameThumb.tsx";
import "./generate.css";

const left = (omitted: readonly string[]) =>
  omitted.length ? `Without ${omitted.join(", ")}` : null;

/** How many previews to draw so far: one a turn, so eight never make one long task. */
function useOneByOne(total: number) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (count >= total) return;
    const timer = setTimeout(() => setCount((c) => c + 1), 16);
    return () => clearTimeout(timer);
  }, [count, total]);
  return count;
}

/** Compositions to choose between. */
export function Cards({
  found,
  value,
  onChange,
}: {
  found: readonly Candidate[];
  value: string;
  onChange: (id: string) => void;
}) {
  const drawn = useOneByOne(found.length);
  // Uploaded pictures are shown in the previews too.
  const assets = useMemo(() => Object.assign({}, ...found.map((c) => c.doc.assets)), [found]);
  const urls = useAssetUrls(assets);
  const assetUrl = useCallback((id: string) => urls.get(id), [urls]);
  return (
    <RadioGroup aria-label="Compositions" className="gen-cards" value={value} onChange={onChange}>
      {found.map((c, i) => (
        <Radio key={c.id} value={c.id} className="gen-card">
          <span className="gen-thumb">
            {i < drawn ? (
              <FrameThumb doc={c.doc} pageId={c.doc.pageOrder[0]!} assetUrl={assetUrl} />
            ) : null}
          </span>
          <span className="gen-name">{c.name}</span>
          {left(c.omitted) ? <span className="gen-note">{left(c.omitted)}</span> : null}
        </Radio>
      ))}
    </RadioGroup>
  );
}
