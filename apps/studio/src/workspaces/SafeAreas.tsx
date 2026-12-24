import { safeAreas } from "./safe-areas.ts";
import { useWorkspaceView } from "./view-state.ts";
import "./safe-areas.css";

/** Drawn over a frame while "Safe areas" is on. Never part of an export. */
export function SafeAreas({ width, height }: { width: number; height: number }) {
  const shown = useWorkspaceView((v) => v.safe);
  if (!shown) return null;
  return (
    <div className="safe-areas" data-testid="safe-areas" aria-hidden>
      {safeAreas(width, height).map((a) => (
        <span
          key={a.label}
          style={{
            top: `${a.top * 100}%`,
            right: `${a.right * 100}%`,
            bottom: `${a.bottom * 100}%`,
            left: `${a.left * 100}%`,
          }}
        />
      ))}
    </div>
  );
}
