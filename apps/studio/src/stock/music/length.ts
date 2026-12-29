import { MUSIC_SECONDS } from "@rune/generate";

export const clock = (seconds: number) => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};
/** Reads 45, 1:30 and 0:07.5; null for what is no length. */
export function readLength(text: string): number | null {
  const parts = text.trim().replace(",", ".").split(":");
  if (parts.length > 2 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const [a, b] = parts.map(Number) as [number, number | undefined];
  const seconds = b === undefined ? a : a * 60 + b;
  return Math.min(MUSIC_SECONDS.max, Math.max(MUSIC_SECONDS.min, seconds));
}
