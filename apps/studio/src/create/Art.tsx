/** The drawn picture of a generator at given settings. */

import { sequentialIds } from "@rune/document";
import { type AnyGenerator, type VectorRequest, vectorAsset } from "@rune/generate";
import { memo, useEffect, useState } from "react";
import { preview } from "./raster.ts";
import { svgUrl } from "./svg.ts";

export type Resolve = (token: string) => string | undefined;

/** Recipe colours as hex, for painting pixels. */
export const hexColours = (colors: readonly string[], resolve: Resolve) =>
  colors.map((c) => (c.startsWith("#") ? c : (resolve(c)?.slice(0, 7) ?? "#808080")));

export const Art = memo(function Art({
  gen,
  request,
  resolve,
  side,
}: {
  gen: AnyGenerator;
  request: VectorRequest;
  resolve: Resolve;
  /** Longest side of a texture preview, in pixels. */
  side: number;
}) {
  const [url, setUrl] = useState<string>();
  const key = JSON.stringify([gen.id, request, side]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key holds everything that is drawn
  useEffect(() => {
    if (gen.kind === "vector") {
      // After the frame, so that a row of previews does not hold up the controls.
      const timer = setTimeout(() =>
        setUrl(svgUrl(vectorAsset(gen, request, sequentialIds("p")), resolve)),
      );
      return () => clearTimeout(timer);
    }
    let live = true;
    void preview({
      generator: gen.id,
      request: { ...request, colors: hexColours(request.colors ?? gen.colors, resolve) },
      width: side,
      height: side,
    }).then(
      (made) => live && setUrl(made),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [key, resolve]);
  return url ? <img src={url} alt="" /> : <span className="create-wait" />;
});
