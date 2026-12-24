/** Controls built from a generator's settings, each with a lock that shuffling respects. */
import type { Setting, Settings, SettingValue } from "@rune/generate";
import { Lock, LockOpen } from "lucide-react";
import { IconToggle, SliderField } from "../editor/controls/index.tsx";
import "../editor/controls/controls.css";
import { Segmented, TextField } from "../ui/primitives.tsx";

function Field({
  setting,
  value,
  onChange,
}: {
  setting: Setting;
  value: SettingValue;
  onChange: (value: SettingValue) => void;
}) {
  if (setting.type === "number") {
    return (
      <SliderField
        label={setting.label}
        value={value as number}
        min={setting.min}
        max={setting.max}
        step={setting.step}
        onChange={onChange}
        onReset={() => onChange(setting.value)}
      />
    );
  }
  if (setting.type === "toggle") {
    return (
      <label className="create-check">
        <input
          type="checkbox"
          checked={value as boolean}
          onChange={(e) => onChange(e.target.checked)}
        />
        {setting.label}
      </label>
    );
  }
  if (setting.type === "text") {
    return (
      <TextField
        label={setting.label}
        value={value as string}
        onChange={onChange}
        maxLength={setting.max}
      />
    );
  }
  const options = setting.options.map(([id, label]) => ({ id, label }));
  return (
    <div className="create-choice">
      <span>{setting.label}</span>
      {options.length <= 3 ? (
        <Segmented
          label={setting.label}
          value={value as string}
          options={options}
          onChange={onChange}
        />
      ) : (
        <select
          aria-label={setting.label}
          value={value as string}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export function SettingFields({
  list,
  values,
  locked,
  onChange,
  onLock,
}: {
  list: readonly Setting[];
  values: Settings;
  locked: ReadonlySet<string>;
  onChange: (key: string, value: SettingValue) => void;
  onLock: (key: string, on: boolean) => void;
}) {
  return (
    <>
      {list.map((setting) => (
        <div className="create-field" key={setting.key}>
          <Field
            setting={setting}
            value={values[setting.key] as SettingValue}
            onChange={(value) => onChange(setting.key, value)}
          />
          {/* Words and the ground are never shuffled, so there is nothing to lock. */}
          {setting.type === "text" || setting.key === "ground" || setting.key === "grain" ? (
            <span />
          ) : (
            <IconToggle
              label={`Lock ${setting.label}`}
              icon={locked.has(setting.key) ? Lock : LockOpen}
              isOn={locked.has(setting.key)}
              onChange={(on) => onLock(setting.key, on)}
            />
          )}
        </div>
      ))}
    </>
  );
}
