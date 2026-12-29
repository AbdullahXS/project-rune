/** What can be done with one asset of a project. */
import {
  Aperture,
  Brush,
  Copy,
  Eye,
  FileKey,
  LibraryBig,
  MoreHorizontal,
  Pencil,
  PenTool,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
} from "lucide-react";
import { MenuTrigger, Popover, Button as RacButton, Menu as RacMenu } from "react-aria-components";
import { MenuItem } from "../../ui/primitives.tsx";
import { editorExtensions } from "../extensions.ts";
import type { Item } from "./panel-list.ts";

export type Action =
  | "insert"
  | "show"
  | "edit"
  | "photo"
  | "develop"
  | "rename"
  | "tags"
  | "licence"
  | "uses"
  | "keep-one"
  | "library"
  | "replace"
  | "delete";

export function AssetMenu({
  item,
  insertable,
  tabIndex,
  shares,
  onAction,
}: {
  item: Item;
  /** Signed in, so that an organisation can have it. */
  shares: boolean;
  insertable: boolean;
  tabIndex: 0 | -1;
  onAction: (action: Action) => void;
}) {
  const { asset, troubles } = item;
  const unused = troubles.has("unused");
  return (
    <MenuTrigger>
      <RacButton
        className="tree-more"
        aria-label={`Asset actions for ${asset.name}`}
        excludeFromTabOrder={tabIndex === -1}
      >
        <MoreHorizontal size={14} aria-hidden />
      </RacButton>
      <Popover placement="bottom end" offset={4}>
        <RacMenu
          className="menu"
          disabledKeys={unused ? [] : ["delete"]}
          onAction={(key) => onAction(key as Action)}
        >
          {insertable ? (
            <MenuItem id="insert" icon={Plus}>
              Insert
            </MenuItem>
          ) : null}
          <MenuItem id="show" icon={Eye}>
            Preview
          </MenuItem>
          {asset.kind === "vector" && editorExtensions.vectorEditor ? (
            <MenuItem id="edit" icon={PenTool}>
              Edit shape
            </MenuItem>
          ) : null}
          {asset.kind === "image" && asset.storage.mime !== "image/gif" ? (
            <MenuItem id="photo" icon={Brush}>
              Edit photo
            </MenuItem>
          ) : null}
          {asset.kind === "image" && asset.raw ? (
            <MenuItem id="develop" icon={Aperture}>
              Develop
            </MenuItem>
          ) : null}
          <MenuItem id="rename" icon={Pencil}>
            Rename
          </MenuItem>
          <MenuItem id="tags" icon={Tag}>
            Tags
          </MenuItem>
          <MenuItem id="licence" icon={FileKey}>
            Licence
          </MenuItem>
          {unused ? null : (
            <MenuItem id="uses" icon={Search}>
              {asset.kind === "font" ? "Where used" : "Where used, replace"}
            </MenuItem>
          )}
          {troubles.has("duplicate") && asset.kind !== "font" ? (
            <MenuItem id="keep-one" icon={Copy}>
              Keep one, use it everywhere
            </MenuItem>
          ) : null}
          {shares ? (
            <MenuItem id="library" icon={LibraryBig}>
              Save to library…
            </MenuItem>
          ) : null}
          <MenuItem id="replace" icon={RefreshCw}>
            Replace file
          </MenuItem>
          <MenuItem id="delete" icon={Trash2} {...(unused ? {} : { hint: "In use" })}>
            Delete
          </MenuItem>
        </RacMenu>
      </Popover>
    </MenuTrigger>
  );
}
