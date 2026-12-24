/** The part of a frame that nothing covers. Shares of the width and height, from each edge. */
export interface SafeArea {
  label: string;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const even = (label: string, share: number): SafeArea => ({
  label,
  top: share,
  right: share,
  bottom: share,
  left: share,
});

export function safeAreas(width: number, height: number): SafeArea[] {
  const ratio = width / height;
  // Apps put their buttons and captions over the top and bottom of an upright film or story.
  if (ratio < 0.65) {
    return [{ label: "Clear of buttons", top: 0.13, right: 0.12, bottom: 0.2, left: 0.06 }];
  }
  // Television and players: SMPTE ST 2046-1 keeps 93% for action and 90% for titles.
  if (ratio > 1.5 && ratio < 2.5) return [even("Action", 0.035), even("Titles", 0.05)];
  return [even("Safe", 0.05)];
}
