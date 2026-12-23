import { Search } from "lucide-react";

export function FindField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="find">
      <Search size={14} strokeWidth={1.5} aria-hidden />
      <input
        type="search"
        aria-label={label}
        placeholder="Find"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onChange("")}
      />
    </label>
  );
}
