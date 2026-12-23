/** A preview of the server's file naming (backend/app/services/naming.py). */
export const DEFAULT_PATTERN = "{client}_{project}_{name}_{width}x{height}_v{n}.{ext}";
export const FIELDS = ["client", "project", "name", "width", "height", "n", "ext", "format"];

export type Values = Partial<Record<(typeof FIELDS)[number], string>>;

const PLACEHOLDER = /\{([^{}]*)\}/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

export function patternError(pattern: string): string | null {
  const unknown = [...pattern.matchAll(PLACEHOLDER)].some((m) => !FIELDS.includes(m[1] as string));
  if (unknown || /[{}]/.test(pattern.replace(PLACEHOLDER, "")))
    return `Use only ${FIELDS.map((f) => `{${f}}`).join(" ")}`;
  return null;
}

export function safeComponent(value: string, fallback = "file"): string {
  const cleaned = value
    .normalize("NFC")
    .replace(/\p{C}/gu, "")
    .replace(/[<>:"/\\|?*]+/g, "-")
    .replace(/^[ .]+|[ .]+$/g, "")
    .slice(0, 100)
    .replace(/^[ .]+|[ .]+$/g, "");
  return (RESERVED.test(cleaned) ? `_${cleaned}` : cleaned) || fallback;
}

const fill = (pattern: string, values: Values) =>
  pattern.replace(PLACEHOLDER, (_, key: string) => values[key] ?? "");

const clean = (values: Values): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, safeComponent(v ?? "", "")]));

export function fileName(pattern: string, values: Values, ext: string, n = 1): string {
  const sized = values.width && values.height ? pattern : pattern.replace("{width}x{height}", "");
  const stem = fill(sized.replace(/\.\{ext\}$/, ""), { ...clean(values), n: String(n), ext })
    .replace(/([_\- ])[_\- ]*(?=[_\- ])/g, "")
    .replace(/^[_\- .]+|[_\- .]+$/g, "");
  return `${safeComponent(stem.slice(0, 100 - ext.length - 8))}.${ext}`;
}

export function folderPath(pattern: string, values: Values): string {
  const filled = clean(values);
  return pattern
    .split("/")
    .map((part) => safeComponent(fill(part, filled), ""))
    .filter((p) => p && p !== "." && p !== "..")
    .join("/")
    .slice(0, 300);
}

export function previewPath(folder: string, pattern: string, values: Values, ext: string) {
  const dir = folderPath(folder, { ...values, ext });
  const name = fileName(pattern || DEFAULT_PATTERN, values, ext);
  return dir ? `${dir}/${name}` : name;
}
