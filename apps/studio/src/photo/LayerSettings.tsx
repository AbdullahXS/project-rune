/** What the layer in hand can be told: how it blends, its mask, its adjustment or filters. */
import { BLEND_MODES } from "@rune/raster/settings";
import { PanelSection } from "../editor/controls/index.tsx";
import { Button } from "../ui/primitives.tsx";
import { AdjustFields } from "./AdjustFields.tsx";
import { FilterFields } from "./FilterFields.tsx";
import { Actions, Choice, Slide, Switch } from "./fields.tsx";
import { useActive, usePhotoSession, useView } from "./session.ts";
import { blendName } from "./ToolSettings.tsx";

export function LayerSettings() {
  const { client } = usePhotoSession();
  const layer = useActive();
  const target = useView((v) => v.photo?.target);
  if (!layer) return null;
  const { id } = layer;
  const modes = [
    ...(layer.kind === "group" ? [{ id: "pass-through", label: "Pass through" }] : []),
    ...BLEND_MODES.map((m) => ({ id: m as string, label: blendName(m) })),
  ];
  return (
    <>
      {layer.adjust ? (
        <PanelSection id="photo-adjust" title={layer.name}>
          <AdjustFields key={id} id={id} adjust={layer.adjust} />
        </PanelSection>
      ) : null}
      {layer.filters?.length ? (
        <PanelSection id="photo-filters" title="Filters">
          <FilterFields key={id} id={id} filters={layer.filters} />
        </PanelSection>
      ) : null}
      <PanelSection id="photo-layer" title="Layer">
        <Choice
          label="Blend"
          value={layer.blend as string}
          options={modes}
          onChange={(blend) => client.send("setLayer", id, { blend: blend as never }, "Blend mode")}
        />
        <Slide
          name={`opacity-${id}`}
          label="Opacity"
          value={layer.opacity}
          by={100}
          min={0}
          max={100}
          unit="%"
          onChange={(opacity, key) =>
            client.live("opacity", "setLayer", id, { opacity }, "Opacity", key)
          }
        />
        <Switch
          label="Clip to the layer below"
          isOn={layer.clipped}
          onChange={(clipped) => client.send("setLayer", id, { clipped }, "Clip layer")}
        />
        {layer.mask ? (
          <>
            <Switch
              label="Mask on"
              isOn={layer.mask.on}
              onChange={(on) => {
                client.send("choose", id, "mask");
                client.send("setMask", on ? "on" : "off");
              }}
            />
            {target === "mask" ? (
              <Actions>
                <Button onPress={() => client.send("setMask", "invert")}>Invert</Button>
                {layer.kind === "pixels" ? (
                  <Button onPress={() => client.send("removeMask", true)}>Apply</Button>
                ) : null}
                <Button
                  onPress={() =>
                    client.send("selectLayer", id, "mask", { how: "replace", feather: 0 })
                  }
                >
                  Select
                </Button>
              </Actions>
            ) : null}
          </>
        ) : null}
      </PanelSection>
    </>
  );
}
