/** What the side panels show, and how closely it is packed. */
import { Rows2, Rows4, SlidersHorizontal } from "lucide-react";
import {
  MenuItem as Item,
  MenuSection,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
} from "react-aria-components";
import { panelView, usePanelView } from "./view.ts";

const Check = () => (
  <svg className="dm-check" viewBox="0 0 12 12" aria-hidden="true">
    <path d="M2.5 6.5 5 9l4.5-6" />
  </svg>
);

export function DisplayMenu() {
  const view = usePanelView((v) => v);
  return (
    <MenuTrigger>
      <RacButton className="ct-icon" aria-label="Panel display">
        <SlidersHorizontal size={15} strokeWidth={1.5} aria-hidden />
      </RacButton>
      <Popover placement="bottom end" offset={4}>
        <RacMenu className="menu dm" aria-label="Panel display">
          <MenuSection
            aria-label="Spacing"
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[view.density]}
            onSelectionChange={(keys) =>
              panelView.setState({
                density: [...keys][0] === "compact" ? "compact" : "comfortable",
              })
            }
          >
            <Item id="comfortable" className="menu-item">
              <Rows2 size={15} strokeWidth={1.5} aria-hidden />
              <span>Comfortable</span>
              <Check />
            </Item>
            <Item id="compact" className="menu-item">
              <Rows4 size={15} strokeWidth={1.5} aria-hidden />
              <span>Compact</span>
              <Check />
            </Item>
          </MenuSection>
          <MenuSection
            aria-label="Shown"
            className="dm-shown"
            selectionMode="multiple"
            selectedKeys={[
              ...(view.pages === "pictures" ? ["pictures"] : []),
              ...(view.swatches ? ["swatches"] : []),
            ]}
            onSelectionChange={(keys) => {
              const on = new Set(keys === "all" ? ["pictures", "swatches"] : keys);
              panelView.setState({
                pages: on.has("pictures") ? "pictures" : "names",
                swatches: on.has("swatches"),
              });
            }}
          >
            <Item id="pictures" className="menu-item">
              <span>Page pictures</span>
              <Check />
            </Item>
            <Item id="swatches" className="menu-item">
              <span>Layer colours</span>
              <Check />
            </Item>
          </MenuSection>
        </RacMenu>
      </Popover>
    </MenuTrigger>
  );
}
