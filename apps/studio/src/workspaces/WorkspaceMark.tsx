/** A small drawing for each kind of work, in the colour of its family. */
import type { ReactNode } from "react";
import type { WorkspaceId } from "./registry.ts";
import "./marks.css";

type Hue = "arrange" | "text" | "paint" | "draw" | "media" | "motion" | "parts";

/** On a field of 48 × 40. Classes: a = colour, b = light colour, p = paper, l = line, k = ink. */
const MARKS: Record<WorkspaceId, [Hue, ReactNode]> = {
  website: [
    "arrange",
    <>
      <rect className="p" x="3" y="5" width="42" height="30" rx="4" />
      <path className="b" d="M3 9a4 4 0 0 1 4-4h34a4 4 0 0 1 4 4v3H3z" />
      <rect className="a" x="8" y="17" width="16" height="3.5" rx="1.75" />
      <rect className="k" x="8" y="23" width="12" height="2" rx="1" />
      <rect className="a" x="8" y="28" width="8" height="3.5" rx="1.75" />
      <rect className="b" x="28" y="16" width="12" height="15" rx="2" />
    </>,
  ],
  app: [
    "arrange",
    <>
      <rect className="b" x="25" y="7" width="16" height="28" rx="3.5" />
      <rect className="p" x="9" y="3" width="19" height="34" rx="4" />
      <rect className="a" x="12" y="8" width="13" height="9" rx="2" />
      <rect className="k" x="12" y="20" width="13" height="2" rx="1" />
      <rect className="k" x="12" y="24" width="9" height="2" rx="1" />
      <rect className="a" x="15" y="30" width="7" height="3" rx="1.5" />
    </>,
  ],
  email: [
    "arrange",
    <>
      <rect className="p" x="4" y="7" width="40" height="27" rx="4" />
      <path className="b" d="M6 33 19 20h10l13 13a4 4 0 0 1-2 1H8a4 4 0 0 1-2-1z" />
      <path className="a" d="M4.6 9A4 4 0 0 1 8 7h32a4 4 0 0 1 3.4 2L26 23a3.2 3.2 0 0 1-4 0z" />
    </>,
  ],
  logo: [
    "draw",
    <>
      <path className="a" d="M8 19V4h1A15 15 0 0 1 24 19z" transform="matrix(-1 0 0 1 32 0)" />
      <circle className="b" cx="33" cy="11.5" r="7.5" />
      <rect className="b" x="8" y="21" width="15.5" height="15.5" rx="4" />
      <path className="a" d="M25.5 21h15v1a15 15 0 0 1-15 14.5z" />
    </>,
  ],
  social: [
    "paint",
    <>
      <rect className="p" x="9" y="3" width="30" height="34" rx="4" />
      <rect className="b" x="12" y="6" width="24" height="20" rx="2" />
      <circle className="a" cx="29" cy="13" r="3.5" />
      <path className="a" d="M12 24l7-9 6 7 3-3 8 7H14a2 2 0 0 1-2-2z" />
      <path className="a" d="M15.5 34.5 12.3 31a2 2 0 0 1 3.2-2.5A2 2 0 0 1 18.7 31z" />
      <rect className="k" x="22" y="30" width="12" height="2" rx="1" />
    </>,
  ],
  ads: [
    "paint",
    <>
      <rect className="a" x="3" y="5" width="42" height="9" rx="2" />
      <rect className="p" x="3" y="17" width="25" height="18" rx="2" />
      <rect className="b" x="31" y="17" width="14" height="18" rx="2" />
      <rect className="k" x="7" y="21" width="14" height="2.5" rx="1.25" />
      <rect className="a" x="7" y="28" width="9" height="4" rx="2" />
    </>,
  ],
  photo: [
    "media",
    <>
      <rect className="p" x="3" y="6" width="42" height="28" rx="3" />
      <path className="b" d="M24 9h15a3 3 0 0 1 3 3v16a3 3 0 0 1-3 3H24z" />
      <path className="k" d="M6 31l9-11 9 10v1z" />
      <path className="a" d="M24 30l9-13 9 11a3 3 0 0 1-3 3H24z" />
      <circle className="a" cx="13" cy="14" r="2.5" />
      <path className="l" d="M24 4v32" />
    </>,
  ],
  illustration: [
    "draw",
    <>
      <circle className="b" cx="34" cy="11" r="6.5" />
      <path className="a" d="M3 35 17 12l9 14 5-6 14 15z" />
      <path className="p" d="M12.8 19 17 12l4.3 6.7-2.3 2-2.4-1.7z" />
      <path className="b" d="M3 35c10-7 19-7 42 0v1H3z" />
    </>,
  ],
  video: [
    "motion",
    <>
      <rect className="p" x="4" y="4" width="40" height="22" rx="3" />
      <path className="a" d="M20 9.5v11l9-5.5z" />
      <rect className="a" x="4" y="29" width="17" height="4" rx="1.5" />
      <rect className="b" x="22.5" y="29" width="21.5" height="4" rx="1.5" />
      <rect className="b" x="10" y="34.5" width="24" height="3" rx="1.5" />
    </>,
  ],
  motion: [
    "motion",
    <>
      <path className="l" d="M6 32C14 32 14 8 24 8s10 24 18 24" />
      <circle className="b" cx="6" cy="32" r="3.5" />
      <circle className="b" cx="14.5" cy="20" r="4.5" />
      <circle className="a" cx="24" cy="9" r="6" />
      <rect className="a" x="39" y="29" width="6" height="6" rx="1" transform="rotate(45 42 32)" />
    </>,
  ],
  "three-d": [
    "motion",
    <>
      <path className="b" d="M24 3 40 11.5 24 20 8 11.5z" />
      <path className="a" d="M8 11.5 24 20v17L8 28.5z" />
      <path className="p" d="M40 11.5 24 20v17l16-8.5z" />
    </>,
  ],
  pattern: [
    "paint",
    <>
      <rect className="p" x="6" y="2" width="36" height="36" rx="4" />
      <path
        className="a"
        d="M6 14a6 6 0 0 1 12 0zM18 14a6 6 0 0 1 12 0zM30 14a6 6 0 0 1 12 0zM6 34a6 6 0 0 1 12 0zM18 34a6 6 0 0 1 12 0zM30 34a6 6 0 0 1 12 0z"
      />
      <path
        className="b"
        d="M12 24a6 6 0 0 1 12 0zM24 24a6 6 0 0 1 12 0zM6 24v-6a6 6 0 0 1 6 6zM42 24v-6a6 6 0 0 0-6 6z"
      />
    </>,
  ],
  presentation: [
    "text",
    <>
      <rect className="b" x="9" y="3" width="36" height="22" rx="3" />
      <rect className="p" x="3" y="8" width="38" height="25" rx="3" />
      <rect className="a" x="8" y="13" width="15" height="3.5" rx="1.75" />
      <rect className="k" x="8" y="19" width="11" height="2" rx="1" />
      <path className="a" d="M25 28v-6h3.5v6zM30 28V17h3.5v11z" />
      <path className="l" d="M22 33v5m-6 0h12" />
    </>,
  ],
  print: [
    "text",
    <>
      <rect className="b" x="24" y="6" width="18" height="26" rx="2" transform="rotate(8 33 19)" />
      <rect className="p" x="8" y="3" width="24" height="34" rx="2" />
      <circle className="a" cx="20" cy="14" r="7" />
      <rect className="a" x="12" y="25" width="16" height="3.5" rx="1" />
      <rect className="k" x="12" y="31" width="10" height="2" rx="1" />
    </>,
  ],
  document: [
    "text",
    <>
      <path className="p" d="M10 6a3 3 0 0 1 3-3h15l10 10v21a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3z" />
      <path className="b" d="M28 3l10 10h-8a2 2 0 0 1-2-2z" />
      <rect className="a" x="15" y="12" width="9" height="3" rx="1.5" />
      <path className="k" d="M15 19h18v2H15zM15 24h18v2H15zM15 29h12v2H15z" />
    </>,
  ],
  packaging: [
    "parts",
    <>
      <path className="p" d="M5 13 24 20v18L5 30z" />
      <path className="a" d="M43 13 24 20v18l19-8z" />
      <path className="b" d="M24 3 43 13 24 20 5 13z" />
      <path className="p" d="m29 23.5 9-3.3v6.5l-9 3.7z" />
    </>,
  ],
};

export const hueOf = (id: WorkspaceId): Hue => MARKS[id][0];

export function WorkspaceMark({ id, size = 40 }: { id: WorkspaceId; size?: number }) {
  const [hue, drawing] = MARKS[id];
  return (
    <svg
      className="ws-mark"
      data-hue={hue}
      width={size}
      height={(size * 40) / 48}
      viewBox="0 0 48 40"
      aria-hidden
    >
      {drawing}
    </svg>
  );
}
