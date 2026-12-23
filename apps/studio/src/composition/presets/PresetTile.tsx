import { Download, Ellipsis, Pencil, Star, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import type { Preview } from "./preview.ts";
import type { Previews } from "./use-previews.ts";

export function PresetTile({
  name,
  previews,
  preview,
  version,
  favourite,
  disabled,
  onApply,
  onFavourite,
  own,
}: {
  name: string;
  previews: Previews;
  preview: () => Promise<Preview | null>;
  /** Changes when the picture has to be made again. */
  version: unknown;
  favourite: boolean;
  disabled: boolean;
  onApply: () => void;
  onFavourite: () => void;
  own?: { onRename: () => void; onExport: () => void; onDelete: () => void } | undefined;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(preview);
  latest.current = preview;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is the reason to start over
  useEffect(() => {
    if (!canvas.current) return;
    return previews.watch(canvas.current, () => latest.current());
  }, [previews, version]);

  return (
    <li className="pr-tile">
      <button type="button" className="pr-apply" disabled={disabled} onClick={onApply}>
        <canvas ref={canvas} aria-hidden />
        <span>{name}</span>
      </button>
      <button
        type="button"
        className="pr-star"
        aria-label={`Favourite ${name}`}
        aria-pressed={favourite}
        onClick={onFavourite}
      >
        <Star size={12} aria-hidden />
      </button>
      {own ? (
        <Menu
          trigger={
            <RacButton className="pr-more" aria-label={`${name} actions`}>
              <Ellipsis size={14} aria-hidden />
            </RacButton>
          }
        >
          <MenuItem id="rename" icon={Pencil} onAction={own.onRename}>
            Rename…
          </MenuItem>
          <MenuItem id="export" icon={Download} onAction={own.onExport}>
            Export
          </MenuItem>
          <MenuItem id="delete" icon={Trash2} onAction={own.onDelete}>
            Delete
          </MenuItem>
        </Menu>
      ) : null}
    </li>
  );
}
