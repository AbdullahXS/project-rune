import type { Mesh } from "@rune/mesh";

/**
 * Meshes in memory by the hash of their file: what is being edited, and what undo may ask for
 * again. A gesture in progress has a name that only looks like a hash and is never stored.
 */
const live = new Map<string, Mesh>();
export const waiting = new Set<string>();
const ROOM = 48_000_000;
let corners = 0;

export const liveMesh = (sha256: string): Mesh | undefined => live.get(sha256);

export function keep(sha256: string, mesh: Mesh) {
  const old = live.get(sha256);
  if (old) corners -= old.cornerCount;
  live.delete(sha256);
  live.set(sha256, mesh);
  corners += mesh.cornerCount;
  for (const [key, other] of live) {
    if (corners <= ROOM) break;
    if (key === sha256 || waiting.has(key)) continue;
    live.delete(key);
    corners -= other.cornerCount;
  }
}

export function forget(sha256: string) {
  const old = live.get(sha256);
  if (!old) return;
  live.delete(sha256);
  corners -= old.cornerCount;
}
