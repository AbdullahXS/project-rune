/** The usual keys of photo editors. */

import { fillFront } from "./menus.tsx";
import { nudgeKey } from "./pointer.ts";
import type { Session } from "./session.ts";
import type { ToolId } from "./tools.ts";
import { isBrushTool, toolForKey } from "./tools.ts";

let nudging = { key: "", at: 0 };
const sizes = (now: number, up: boolean) => {
  const step = now < 10 ? 1 : now < 50 ? 5 : now < 200 ? 10 : 50;
  return Math.max(1, Math.min(2500, Math.round(up ? now + step : now - step)));
};

export function handlePhotoKey(
  session: Session,
  e: KeyboardEvent,
  setTool: (tool: ToolId) => void,
  /** Ends a transform or crop; tells whether there was one. */
  settle: (keep: boolean) => boolean,
): void {
  const target = e.target as HTMLElement;
  if (e.defaultPrevented) return;
  if (target.closest?.("input, textarea, [role=dialog], [role=menu], [contenteditable]")) return;
  const { client, view } = session;
  const now = view.getState();
  if (!now.photo || now.lost) return;
  const key = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  const done = () => e.preventDefault();
  if (mod) {
    const run: Record<string, () => void> = {
      z: () => (settle(false) ? undefined : client.send(e.shiftKey ? "redo" : "undo")),
      y: () => client.send("redo"),
      a: () => client.send("selectAll"),
      d: () => client.send("selectNone"),
      i: () => client.send(e.shiftKey ? "selectInverse" : "selectInverse"),
      j: () => client.send("layerFromSelection"),
      e: () => client.send("mergeDown", now.photo?.active ?? ""),
      g: () => client.send("group", [now.photo?.active ?? ""]),
      t: () => setTool("transform"),
      "0": () => session.fit(),
      "1": () => session.zoomTo(1),
      "=": () => session.zoomTo(now.view.zoom * 1.5),
      "+": () => session.zoomTo(now.view.zoom * 1.5),
      "-": () => session.zoomTo(now.view.zoom / 1.5),
    };
    if (e.shiftKey && key === "n") client.send("addLayer");
    else if (run[key]) run[key]?.();
    else return;
    done();
    return;
  }
  const onControl = target.closest?.("button, [role=slider], [role=radio], [tabindex='0']");
  switch (key) {
    case "enter":
      if (!onControl && settle(true)) done();
      return;
    case "escape":
      if (settle(false)) done();
      return;
    case "x":
      view.setState({ front: now.back, back: now.front });
      done();
      return;
    case "d":
      view.setState({ front: "#000000", back: "#ffffff" });
      done();
      return;
    case "[":
    case "]":
    case "{":
    case "}":
      if (!isBrushTool(now.tool)) return;
      if (e.shiftKey) {
        const { hardness } = now.brushes[now.tool];
        const by = key === "{" || key === "[" ? -0.25 : 0.25;
        session.setBrush({ hardness: Math.max(0, Math.min(1, hardness + by)) });
      } else session.setBrush({ size: sizes(now.brushes[now.tool].size, key === "]") });
      done();
      return;
    case "delete":
    case "backspace":
      if (e.altKey) fillFront(session);
      else if (e.shiftKey) client.send("contentFill");
      else client.send("clear");
      done();
      return;
    case "\\":
      if (!e.repeat) session.view.setState({ compare: !now.compare });
      client.compare(!now.compare);
      done();
      return;
    default:
  }
  if (key.startsWith("arrow")) {
    if (onControl || now.transforming || now.cropping) return;
    const by = e.shiftKey ? 10 : 1;
    const [dx, dy] = {
      arrowleft: [-by, 0],
      arrowright: [by, 0],
      arrowup: [0, -by],
      arrowdown: [0, by],
    }[key] as [number, number];
    const at = performance.now();
    // A row of quick presses is one step in the history.
    nudging = { key: at - nudging.at < 800 ? nudging.key : nudgeKey(), at };
    client.send("nudge", dx, dy, nudging.key);
    done();
    return;
  }
  if (!e.altKey && key.length === 1) {
    const tool = toolForKey(key, now.tool);
    if (tool) {
      setTool(tool);
      done();
    }
  }
}
