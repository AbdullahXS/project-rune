/** A printer's ICC profile, chosen from a file and checked. Export and preview use the same one. */
import { useState } from "react";
import { setPrintLook, usePrintLook } from "./print-look.ts";

const MAX_BYTES = 8 * 1024 * 1024;

export function useProfile() {
  const { profile } = usePrintLook();
  const [error, setError] = useState<string | null>(null);
  /** True when the file is a profile that can be used. */
  const load = async (file: File | null): Promise<boolean> => {
    setPrintLook({ profile: null });
    setError(null);
    if (!file) return false;
    try {
      if (file.size > MAX_BYTES) throw new Error("This ICC profile is larger than 8 MB.");
      const { parseIcc } = await import("@rune/print");
      setPrintLook({ profile: parseIcc(new Uint8Array(await file.arrayBuffer())) });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "The profile could not be read.");
      return false;
    }
  };
  return { profile, error, load };
}
