import { type Composition, createId, type Layer, type Mask } from "@rune/document";
import { Circle, Plus, Spline, Square, Trash2 } from "lucide-react";
import { Button as RacButton } from "react-aria-components";
import { IconButton, Menu, MenuItem } from "../../ui/primitives.tsx";
import { useSession, useView } from "../context.tsx";
import { setOp } from "../edits.ts";
import { ellipsePath, rectPath } from "../geometry.ts";
import { layerBox } from "../layer-box.ts";
import { layerProps, maskLabel } from "../properties.ts";
import { PropLine, Section } from "./parts.tsx";

const MASK_MODES = { add: "Add", subtract: "Subtract", intersect: "Intersect", none: "Off" };

export function Masks({ comp, layer }: { comp: Composition; layer: Layer }) {
  const session = useSession();
  const pathEdit = useView((s) => s.pathEdit);
  const add = async (shape: "rect" | "ellipse") => {
    const box = await layerBox(session, layer.id);
    const path = shape === "rect" ? rectPath(box) : ellipsePath(box);
    const mask: Mask = {
      id: createId("m"),
      mode: "add",
      path: { v: path },
      feather: { v: 0 },
      expansion: { v: 0 },
      opacity: { v: 1 },
    };
    const now = session.comp();
    const current = now.layers[layer.id];
    if (!current) return;
    session.run([setOp(now, layer.id, "masks", [...current.masks, mask])], "Add mask");
    session.view.getState().set({
      pathEdit: { layerId: layer.id, path: `masks.${mask.id}.path` },
      point: null,
    });
  };
  const set = (path: string, value: unknown, label: string) =>
    session.run([setOp(comp, layer.id, path, value)], label);
  const props = layerProps(layer);
  return (
    <Section
      label="Masks"
      title="Masks"
      folded={layer.type === "scene" && !layer.masks.length}
      actions={
        <Menu
          trigger={
            <RacButton
              className="btn btn-icon btn-small"
              aria-label="Add mask"
              isDisabled={Boolean(layer.locked)}
            >
              <Plus size={14} aria-hidden />
            </RacButton>
          }
        >
          <MenuItem id="rect" icon={Square} onAction={() => void add("rect")}>
            Rectangle
          </MenuItem>
          <MenuItem id="ellipse" icon={Circle} onAction={() => void add("ellipse")}>
            Ellipse
          </MenuItem>
        </Menu>
      }
    >
      {layer.masks.map((mask, i) => {
        const name = maskLabel(layer, i);
        const at = `masks.${mask.id}`;
        const editing = pathEdit?.layerId === layer.id && pathEdit.path === `${at}.path`;
        return (
          <div key={mask.id} className="ci-item">
            <div className="ci-item-head">
              <span className="ci-item-name">{name}</span>
              <select
                className="tl-select"
                aria-label={`${name} mode`}
                value={mask.mode}
                disabled={layer.locked}
                onChange={(e) => set(`${at}.mode`, e.target.value, "Mask mode")}
              >
                {Object.entries(MASK_MODES).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
              <label className="ci-check">
                <input
                  type="checkbox"
                  checked={Boolean(mask.inverted)}
                  disabled={layer.locked}
                  onChange={(e) =>
                    set(`${at}.inverted`, e.target.checked || undefined, "Invert mask")
                  }
                />
                Invert
              </label>
              <IconButton
                icon={Spline}
                label={`Edit ${name} on stage`}
                aria-pressed={editing}
                isDisabled={Boolean(layer.locked)}
                onPress={() =>
                  session.view.getState().set({
                    pathEdit: editing ? null : { layerId: layer.id, path: `${at}.path` },
                    point: null,
                  })
                }
              />
              <IconButton
                icon={Trash2}
                label={`Delete ${name}`}
                isDisabled={Boolean(layer.locked)}
                onPress={() => {
                  if (editing) session.view.getState().set({ pathEdit: null, point: null });
                  set(at, undefined, "Delete mask");
                }}
              />
            </div>
            {props
              .filter((p) => p.path.startsWith(`${at}.`))
              .map((p) => (
                <PropLine key={p.path} layerId={layer.id} prop={p} />
              ))}
          </div>
        );
      })}
    </Section>
  );
}
