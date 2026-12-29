import { Activity, Grid2x2, Maximize, Minus, Plus } from "lucide-react";
import { memo } from "react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem } from "../ui/primitives.tsx";
import { useSession, useView } from "./context.tsx";
import { useProxies } from "./film/proxies.ts";
import { comeNearer, lookAt } from "./scene/look.ts";
import type { Quality } from "./view-store.ts";

const QUALITY: Record<Quality, string> = {
  auto: "Auto",
  full: "Full",
  half: "Half",
  quarter: "Quarter",
};

/**
 * How large the picture is and how it is shown. Apart from the stage, which draws itself again with
 * every move of the pointer. `scale` is null in the free view of a scene, where nearer is larger.
 */
export const StageBar = memo(function StageBar({
  scale,
  zoomTo,
}: {
  scale: number | null;
  zoomTo: (scale: number) => void;
}) {
  const session = useSession();
  const grid = useView((s) => s.grid);
  const scopes = useView((s) => s.scopes);
  const quality = useView((s) => s.quality);
  const proxies = useProxies((s) => s.shown);
  const anyProxy = useProxies((s) => [...s.of.values()].some((p) => p.is === "ready"));
  return (
    <div className="comp-zoom" role="toolbar" aria-label="View">
      <IconButton
        icon={Minus}
        label="Zoom out"
        onPress={() => (scale ? zoomTo(scale / 1.25) : comeNearer(session, 1.25))}
      />
      {scale ? (
        <Menu
          trigger={
            // Begins with what is seen, so that it can be called by it.
            <RacButton
              className="btn btn-ghost comp-zoom-value"
              aria-label={`${Math.round(scale * 100)}%, zoom`}
            >
              {Math.round(scale * 100)}%
            </RacButton>
          }
        >
          {[0.25, 0.5, 1, 2, 4].map((z) => (
            <MenuItem key={z} id={String(z)} onAction={() => zoomTo(z)}>
              {`${z * 100}%`}
            </MenuItem>
          ))}
        </Menu>
      ) : null}
      <IconButton
        icon={Plus}
        label="Zoom in"
        onPress={() => (scale ? zoomTo(scale * 1.25) : comeNearer(session, 0.8))}
      />
      <IconButton
        icon={Maximize}
        label="Fit"
        onPress={() => {
          session.view.getState().set({ zoom: 0, pan: [0, 0] });
          if (!scale) lookAt(session, true);
        }}
      />
      <IconButton
        icon={Grid2x2}
        label="Transparency grid"
        aria-pressed={grid}
        onPress={() => session.view.getState().set({ grid: !grid })}
      />
      <IconButton
        icon={Activity}
        label="Scopes"
        aria-pressed={scopes}
        onPress={() => session.view.getState().set({ scopes: !scopes })}
      />
      <Menu
        trigger={
          <RacButton className="btn btn-ghost" aria-label={`${QUALITY[quality]}, preview quality`}>
            {QUALITY[quality]}
          </RacButton>
        }
      >
        {(Object.keys(QUALITY) as Quality[]).map((q) => (
          <MenuItem key={q} id={q} onAction={() => session.view.getState().set({ quality: q })}>
            {QUALITY[q]}
          </MenuItem>
        ))}
        {anyProxy ? (
          <MenuItem id="proxies" onAction={() => useProxies.setState({ shown: !proxies })}>
            {proxies ? "Show original footage" : "Show proxies"}
          </MenuItem>
        ) : null}
      </Menu>
    </div>
  );
});
