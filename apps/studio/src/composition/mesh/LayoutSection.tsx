import { MeshError, repack, SEAM } from "@rune/mesh";
import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { Button } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { Line, Section, Toggle } from "../inspector/parts.tsx";
import { type LayoutResult, startUnwrap } from "./layout.ts";
import { current, meshState, targetOf, writeMeshStep } from "./state.ts";

/** How pictures lie on the mesh. */
export function LayoutSection({ disabled }: { disabled: boolean }) {
  const session = useSession();
  const store = meshState(session);
  const layout = useStore(store, (s) => s.layout);
  const [run, setRun] = useState<number | null>(null);
  const [result, setResult] = useState<(LayoutResult & { of: string }) | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const sha256 = targetOf(session)?.asset.storage.sha256 ?? "";
  const mesh = current(session)?.mesh;
  if (!mesh) return null;
  const seams = mesh.marks.some((m) => m & SEAM);
  const start = (marked: boolean) => {
    setRun(0);
    stop.current = startUnwrap(session, marked, {
      progress: setRun,
      end(done) {
        stop.current = null;
        setRun(null);
        const of = targetOf(session)?.asset.storage.sha256 ?? "";
        setResult(done && { ...done, of });
      },
    });
  };
  const packAgain = () => {
    try {
      writeMeshStep(session, "Pack", sha256, repack(mesh).mesh);
    } catch (error) {
      if (!(error instanceof MeshError)) throw error;
      session.view.getState().set({ notice: error.message });
    }
  };
  return (
    <Section label="Mesh texture" title="Texture">
      {run === null ? (
        <div className="mesh-actions">
          <Button isDisabled={disabled} onPress={() => start(false)}>
            Unwrap
          </Button>
          {seams ? (
            <Button isDisabled={disabled} onPress={() => start(true)}>
              Along seams
            </Button>
          ) : null}
          {mesh.uv ? (
            <Button isDisabled={disabled} onPress={packAgain}>
              Pack
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="mesh-actions">
          <progress aria-label="Unwrapping" value={run} max={1} />
          <Button onPress={() => stop.current?.()}>Stop</Button>
        </div>
      )}
      {result?.of === sha256 ? (
        <p className="ci-note" role="status" data-testid="unwrap-result">
          {result.pieces} {result.pieces === 1 ? "piece" : "pieces"}, stretched{" "}
          {result.stretch < 1 ? "under 1" : Math.round(result.stretch)} %,{" "}
          {Math.round(result.filled * 100)} % filled
        </p>
      ) : null}
      {mesh.uv ? (
        <Line label="Show layout">
          <Toggle
            label="Show texture layout"
            value={layout}
            onChange={(on) => store.setState({ layout: on })}
          />
        </Line>
      ) : null}
    </Section>
  );
}
