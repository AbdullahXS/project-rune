/** Only the settings that the chosen format's writer obeys. */
import type { Chroma } from "@rune/print";
import { Amount, Check, Choice } from "./fields.tsx";
import { type ExportSettings, isRaster, makesSite } from "./settings.ts";

const whole = (text: string) => {
  const n = Math.round(Number(text));
  return text.trim() && Number.isFinite(n) && n > 0 ? n : undefined;
};

export function SettingsPanel({
  settings,
  selected,
  onChange,
}: {
  settings: ExportSettings;
  /** How many elements are selected. */
  selected: number;
  onChange: (patch: Partial<ExportSettings>) => void;
}) {
  const { format } = settings;
  const raster = isRaster(format);
  const custom = Boolean(settings.width || settings.height);
  const cropped = raster || format === "sprite" || format === "icons";
  const lossy = format === "jpeg" || format === "webp" || format === "avif";
  const dots = format === "png" || format === "jpeg" || format === "tiff" || format === "bmp";
  const background = settings.background ?? "page";
  const own = background.startsWith("#");
  const described = dots && format !== "bmp" ? true : format === "pdf" || format === "print";

  return (
    <>
      {raster || format === "sprite" ? (
        <fieldset className="xp-group">
          <legend>Size</legend>
          {[1, 2, 3].map((scale) => (
            <label key={scale} className="xp-chip">
              <input
                type="checkbox"
                disabled={custom && raster}
                checked={
                  raster ? !custom && settings.scales.includes(scale) : settings.scales[0] === scale
                }
                onChange={() =>
                  onChange({
                    scales: !raster
                      ? [scale]
                      : settings.scales.includes(scale)
                        ? settings.scales.filter((s) => s !== scale)
                        : [...settings.scales, scale].sort(),
                  })
                }
              />
              {scale}x
            </label>
          ))}
          {raster ? (
            <>
              <label>
                Width
                <input
                  className="input xp-number"
                  inputMode="numeric"
                  placeholder="auto"
                  value={settings.width ?? ""}
                  onChange={(e) => onChange({ width: whole(e.target.value) })}
                />
              </label>
              <label>
                Height
                <input
                  className="input xp-number"
                  inputMode="numeric"
                  placeholder="auto"
                  value={settings.height ?? ""}
                  onChange={(e) => onChange({ height: whole(e.target.value) })}
                />
              </label>
            </>
          ) : null}
        </fieldset>
      ) : null}

      {cropped && selected > 0 ? (
        <Check
          label="Only the selected elements"
          checked={settings.selectionOnly}
          onChange={(selectionOnly) => onChange({ selectionOnly })}
        />
      ) : null}

      {cropped || format === "contact" ? (
        <fieldset className="xp-group">
          <legend>Picture</legend>
          {lossy ? (
            <label>
              <span>Quality</span>
              <input
                type="range"
                aria-label="Quality"
                min={10}
                max={100}
                value={settings.quality ?? 92}
                onChange={(e) => onChange({ quality: Number(e.target.value) })}
              />
              <output>
                {settings.quality ?? 92}
                {format === "webp" && settings.quality === 100 ? " (lossless)" : ""}
              </output>
            </label>
          ) : null}
          <Choice
            label="Background"
            value={own ? "colour" : (background as "page" | "none")}
            options={[
              ["page", "As designed"],
              ...(format === "jpeg" ? [] : ([["none", "See-through"]] as const)),
              ["colour", "A colour"],
            ]}
            onChange={(v) => onChange({ background: v === "colour" ? "#ffffff" : v })}
          />
          {own ? (
            <label>
              <span>Colour</span>
              <input
                type="color"
                value={background}
                onChange={(e) => onChange({ background: e.target.value })}
              />
            </label>
          ) : null}
          {dots ? (
            <Amount
              label="Dots per inch"
              value={settings.dpi ?? 96}
              min={1}
              max={2400}
              onChange={(dpi) => onChange({ dpi })}
            />
          ) : null}
          {format === "png" ? (
            <>
              <Choice
                label="Colour depth"
                value={settings.colour ?? "full"}
                options={[
                  ["full", "Millions of colours"],
                  ["palette", "256 colours"],
                  ["grey", "Grey"],
                ]}
                onChange={(colour) => onChange({ colour })}
              />
              <Check
                label="Interlaced"
                checked={settings.interlace ?? false}
                onChange={(interlace) => onChange({ interlace })}
              />
            </>
          ) : null}
          {format === "jpeg" ? (
            <>
              <Choice<Chroma>
                label="Colour detail"
                value={settings.chroma ?? "4:2:0"}
                options={[
                  ["4:4:4", "Full (4:4:4)"],
                  ["4:2:2", "Half (4:2:2)"],
                  ["4:2:0", "Quarter (4:2:0)"],
                ]}
                onChange={(chroma) => onChange({ chroma })}
              />
              <Check
                label="Progressive"
                checked={settings.progressive ?? false}
                onChange={(progressive) => onChange({ progressive })}
              />
            </>
          ) : null}
          {format === "tiff" ? (
            <Choice
              label="Colour mode"
              value={settings.tiffColour ?? "rgb"}
              options={[
                ["rgb", "RGB"],
                ["grey", "Grey"],
                ["cmyk", "CMYK"],
              ]}
              onChange={(tiffColour) => onChange({ tiffColour })}
            />
          ) : null}
        </fieldset>
      ) : null}

      {makesSite(settings) ? (
        <fieldset className="xp-group">
          <legend>Website</legend>
          <label>
            <span>Site address</span>
            <input
              className="input"
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              maxLength={2000}
              placeholder="https://example.com"
              aria-describedby="xp-address-help"
              value={settings.address ?? ""}
              onChange={(e) => onChange({ address: e.target.value })}
            />
          </label>
          <p id="xp-address-help" className="xp-note">
            For the sitemap and for the pictures of shared links.
          </p>
        </fieldset>
      ) : null}

      {described ? (
        <Check
          label="Title and maker in the file"
          checked={settings.metadata !== false}
          onChange={(metadata) => onChange({ metadata })}
        />
      ) : null}
    </>
  );
}
