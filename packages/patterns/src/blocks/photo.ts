import type { Art, Part } from "../art.ts";
import { partsFor, type Tools } from "../block-kit.ts";

const part = partsFor("photo");

/** Holes along one edge of a film, cut out of its dark base. */
const holes: Art = {
  name: "Film edge",
  width: 480,
  height: 24,
  parts: Array.from(
    { length: 16 },
    (_, i): Part => ({
      rect: [9 + i * 30, 5, 12, 14, 3],
      fill: "bg",
    }),
  ),
};

const label = (t: Tools, words: string) =>
  t.strong(words, 16, "bg", {
    ...t.pad(5, 12),
    position: "absolute",
    left: t.n(12),
    bottom: t.n(12),
    borderRadius: t.n(6),
    backgroundColor: t.fill("text"),
  });

const half = (t: Tools, words: string) =>
  t.box(words, { position: "relative" }, [t.photo(`${words} photo`, "3/4"), label(t, words)]);

const setting = (t: Tools, value: string, name: string) =>
  t.col(name, 2, [t.strong(value, 24), t.text(name, 14, "muted")]);

export const PHOTO_PARTS = [
  part("Captions", "photo-caption", "Photo caption", [340, 54], "title place words", (t) =>
    t.root("Photo caption", 340, { gap: t.n(4) }, [
      t.strong("Low tide, early", 24),
      t.text("West Bay, the last week of March", 16, "muted"),
    ]),
  ),
  part(
    "Captions",
    "photo-credit",
    "Photo credit",
    [240, 22],
    "photographer name rights",
    (t) =>
      t.root("Photo credit", 240, {}, [
        t.row("Credit", 10, [t.icon("camera", 20, "accent"), t.text("Photo by Mira Holt", 16)]),
      ]),
    ["document"],
  ),
  part("Captions", "photo-date", "Date stamp", [180, 40], "film day camera print", (t) =>
    t.root("Date stamp", 180, {}, [
      t.strong("14 · 06 · 26", 24, "bg", {
        ...t.pad(6, 14),
        textAlign: "center",
        letterSpacing: 0.06,
        whiteSpace: "nowrap",
        fontFeatures: { tabular: true },
        backgroundColor: t.fill("text"),
      }),
    ]),
  ),
  part("Captions", "photo-settings", "Camera settings", [400, 49], "exposure lens iso data", (t) =>
    t.root("Camera settings", 400, {}, [
      t.grid("Settings", 4, 12, [
        setting(t, "35 mm", "Lens"),
        setting(t, "f/8", "Aperture"),
        setting(t, "1/250", "Shutter"),
        setting(t, "200", "ISO"),
      ]),
    ]),
  ),
  part("Headers", "photo-title-bar", "Title bar", [480, 70], "name series strip", (t) =>
    t.root("Title bar", 480, {}, [
      t.row(
        "Bar",
        16,
        [
          t.strong("Harbour people", 26, "bg"),
          t.text("12 photos", 16, "bg", { whiteSpace: "nowrap" }),
        ],
        { ...t.pad(20, 24), justifyContent: "space-between", backgroundColor: t.fill("text") },
      ),
    ]),
  ),
  part(
    "Photo layouts",
    "photo-instant",
    "Instant frame",
    [280, 330],
    "polaroid snapshot retro picture",
    (t) =>
      t.root(
        "Instant frame",
        280,
        {
          gap: t.n(16),
          ...t.pad(16),
          paddingBottom: t.n(22),
          ...t.line(),
          backgroundColor: t.fill("surface"),
        },
        [
          t.photo("Snapshot", "1/1"),
          t.text("First swim of the year", 20, "text", { textAlign: "center" }),
        ],
      ),
    ["social"],
  ),
  part("Photo layouts", "photo-contact", "Contact sheet", [480, 312], "grid overview frames", (t) =>
    t.root("Contact sheet", 480, {}, [
      t.grid(
        "Frames",
        4,
        10,
        Array.from({ length: 12 }, (_, i) =>
          t.col(`Frame ${i + 1}`, 4, [
            t.photo(`Photo ${i + 1}`, "3/2"),
            t.text(String(i + 1), 13, "muted"),
          ]),
        ),
      ),
    ]),
  ),
  part("Photo layouts", "photo-two", "Two photos", [480, 312], "diptych pair side", (t) =>
    t.root("Two photos", 480, {}, [
      t.grid("Pair", 2, 12, [t.photo("Left photo", "3/4"), t.photo("Right photo", "3/4")]),
    ]),
  ),
  part("Photo layouts", "photo-three", "Three photos", [480, 228], "triptych row side", (t) =>
    t.root("Three photos", 480, {}, [
      t.grid("Row", 3, 12, [
        t.photo("Left photo", "2/3"),
        t.photo("Middle photo", "2/3"),
        t.photo("Right photo", "2/3"),
      ]),
    ]),
  ),
  part(
    "Photo layouts",
    "photo-before-after",
    "Before and after",
    [480, 317],
    "compare change result edit",
    (t) =>
      t.root("Before and after", 480, {}, [
        t.grid("Pair", 2, 4, [half(t, "Before"), half(t, "After")]),
      ]),
    ["social"],
  ),
  part("Photo layouts", "photo-mosaic", "Photo mosaic", [480, 312], "collage big small grid", (t) =>
    t.root("Photo mosaic", 480, {}, [
      t.box(
        "Mosaic",
        { display: "grid", gridTemplateColumns: [{ fr: 2 }, { fr: 1 }], gap: t.n(12) },
        [
          t.photo("Large photo", "1/1"),
          t.box(
            "Small photos",
            { display: "flex", flexDirection: "column", justifyContent: "space-between" },
            [t.photo("Upper photo", "26/25"), t.photo("Lower photo", "26/25")],
          ),
        ],
      ),
    ]),
  ),
  part(
    "Photo layouts",
    "photo-film",
    "Film strip",
    [480, 164],
    "negative frames cinema roll",
    (t) =>
      t.root("Film strip", 480, { gap: t.n(4), ...t.pad(4, 0), backgroundColor: t.fill("text") }, [
        t.vector(holes, "100%"),
        t.grid(
          "Frames",
          3,
          8,
          [1, 2, 3].map((i) => t.photo(`Frame ${i}`, "3/2")),
          { ...t.pad(0, 8) },
        ),
        t.vector(holes, "100%"),
      ]),
  ),
];
