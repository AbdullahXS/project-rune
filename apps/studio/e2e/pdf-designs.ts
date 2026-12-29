/**
 * Designs that show most of what a page can hold, written with the tools handed to them: the
 * exports of @rune/document, `store` for a drawn picture and `font` for a file of the repository.
 */

const FINISH = `
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.doc;
`;

export const FRAME = `
  const { commit, createDocument, createId, store } = tools;
  const photo = new OffscreenCanvas(600, 400);
  const g = photo.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 600, 400);
  sky.addColorStop(0, "#1d3557"); sky.addColorStop(1, "#e76f51");
  g.fillStyle = sky; g.fillRect(0, 0, 600, 400);
  g.fillStyle = "#fff"; g.beginPath(); g.arc(200, 150, 60, 0, 7); g.fill();
  const jpeg = await store(photo, "Sunset", "image/jpeg");
  const small = new OffscreenCanvas(24, 24);
  const h = small.getContext("2d");
  h.fillStyle = "#2a9d8f"; h.fillRect(0, 0, 12, 12); h.fillRect(12, 12, 12, 12);
  const tile = await store(small, "Tile");
  const start = createDocument({ name: "Poster", kind: "graphic" });
  const pageId = start.pageOrder[0];
  const at = (i, more = {}) => ({
    position: "absolute", left: 30 + (i % 4) * 270, top: 30 + Math.floor(i / 4) * 200, width: 240, height: 170, ...more,
  });
  const box = (i, style, children = []) => ({ type: "frame", style: { base: at(i, style) }, children });
  const text = (i, value, style, props = {}) => ({ type: "text", props: { text: value, ...props }, style: { base: at(i, { fontSize: 24, lineHeight: 1.3, ...style }) } });
  const fade = { type: "linear", angle: 60, stops: [{ color: "#e63946", at: 0 }, { color: "#457b9d", at: 100 }] };
  const nodes = [
    box(0, { backgroundColor: "#f1faee", borderRadius: 24, borderWidth: 3, borderStyle: "solid", borderColor: "#1d3557" }),
    box(1, { backgroundLayers: [{ type: "gradient", gradient: fade }], transform: { rotate: 8 } }),
    box(2, { backgroundColor: "#ffffff", borderRadius: 16, boxShadow: [{ x: 0, y: 12, blur: 30, spread: 0, color: "#00000055" }] }),
    box(3, { backgroundColor: "#2a9d8f", opacity: 0.5, filter: { blur: 4 } }),
    text(4, "Real words that wrap over several lines and stay words.", { fontWeight: 600 }),
    text(5, "Gradient", { fontSize: 52, fontWeight: 800, textGradient: fade }),
    text(6, "Outline", { fontSize: 56, fontWeight: 800, color: "#ffffff", textStroke: { width: 2, color: "#e63946" } }),
    text(7, "Underlined gypsy text", { textDecoration: "underline", fontSize: 30 }),
    { type: "image", props: { assetId: jpeg.id }, style: { base: at(8, { objectFit: "cover", borderRadius: 40 }) }, a11y: { alt: "Sunset" } },
    { type: "image", props: { assetId: jpeg.id, crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.6 }, turn: 90 }, style: { base: at(9, { objectFit: "cover" }) }, a11y: { alt: "Sunset" } },
    box(10, { backgroundLayers: [{ type: "image", assetId: tile.id, size: "auto", repeat: true }], backgroundColor: "#e9c46a" }),
    box(11, { backgroundColor: "#264653", overflow: "hidden", borderRadius: 30 }, [
      { type: "text", props: { text: "Inside a turned box" }, style: { base: { position: "absolute", left: 20, top: 40, width: 200, color: "#ffffff", fontSize: 28, transform: { rotate: -12 } } } },
    ]),
    text(12, "Bold and italic, struck and small", {}, { runs: [
      { start: 0, end: 4, weight: 800 }, { start: 9, end: 15, italic: true }, { start: 17, end: 23, strike: true }, { start: 28, end: 33, scale: 0.6, color: "#e63946" },
    ] }),
    text(13, "Lines set flush on both sides look even, whatever the words are.", { textAlign: "justify", fontSize: 18 }),
    box(14, { borderWidth: 6, borderStyle: "dashed", borderColor: "#e63946", backgroundLayers: [{ type: "gradient", gradient: { ...fade, type: "radial" } }] }),
    text(15, "UPPER and spaced", { textTransform: "uppercase", letterSpacing: 0.12, fontWeight: 700 }),
    { type: "link", props: { text: "rune.example", href: "https://rune.example/" }, style: { base: at(16, { fontSize: 26, color: "#1d4ed8" }) } },
    box(17, { backgroundColor: "#e76f51" }),
    box(18, { backgroundColor: "#457b9d", mixBlendMode: "multiply", left: 420 }),
    box(19, { backgroundColor: "#ffffff66", backdropBlur: 8, left: 690, zIndex: 3 }, [
      { type: "text", props: { text: "Frosted glass" }, style: { base: { fontSize: 24, paddingLeft: 16, paddingTop: 16 } } },
    ]),
  ];
  const result = commit(start, [
    { type: "asset.add", params: { asset: jpeg } },
    { type: "asset.add", params: { asset: tile } },
    { type: "page.update", params: { pageId, artboard: { width: 1080, height: 1080 } } },
    { type: "node.insert", params: { parentId: start.pages[pageId].rootId, node: { type: "section", style: { base: { width: 1080, height: 1080, position: "relative" } }, children: nodes } } },
  ], { actor: "user", ids: createId });
${FINISH}`;

/** A web page of measured width: columns, a wrapping row, a form of its own height, a dark band. */
export const WEB = `
  const { commit, createDocument, createId, store } = tools;
  const photo = new OffscreenCanvas(1200, 800);
  const g = photo.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 0, 800);
  sky.addColorStop(0, "#264653"); sky.addColorStop(1, "#e9c46a");
  g.fillStyle = sky; g.fillRect(0, 0, 1200, 800);
  g.fillStyle = "#f4a261"; g.beginPath(); g.arc(850, 380, 120, 0, 7); g.fill();
  const jpeg = await store(photo, "Harbour", "image/jpeg");
  const start = createDocument({ name: "Harbour", kind: "website" });
  const pageId = start.pageOrder[0];
  const text = (value, base) => ({ type: "text", props: { text: value }, style: { base } });
  const card = (title, words) => ({
    type: "frame",
    style: { base: { width: "100%", paddingTop: 28, paddingBottom: 28, paddingLeft: 28, paddingRight: 28, backgroundColor: "#ffffff", borderRadius: 20, boxShadow: [{ x: 0, y: 6, blur: 24, spread: 0, color: "#1d355733" }], display: "flex", flexDirection: "column", gap: 12 } },
    children: [
      { type: "heading", props: { text: title, level: 3 }, style: { base: { fontSize: 24 } } },
      text(words, { fontSize: 16, lineHeight: 1.6, color: "#475569" }),
    ],
  });
  const section = (base, children) => ({ type: "section", style: { base: { paddingTop: 72, paddingBottom: 72, paddingLeft: 80, paddingRight: 80, ...base } }, children });
  const nodes = [
    section({ backgroundLayers: [{ type: "gradient", gradient: { type: "linear", angle: 120, stops: [{ color: "#1d3557", at: 0 }, { color: "#2a9d8f", at: 100 }] } }] }, [
      { type: "heading", props: { text: "Boats leave at nine", level: 1 }, style: { base: { color: "#ffffff", fontSize: 72 } } },
      text("The harbour opens every morning. Tickets are sold on the pier.", { color: "#e2f1ef", fontSize: 22, maxWidth: 520 }),
      { type: "button", props: { label: "See the times", href: "https://harbour.example/times" }, style: { base: { marginTop: 24 } } },
    ]),
    section({ backgroundColor: "#f1f5f9" }, [
      { type: "frame", style: { base: { display: "grid", gridColumns: 3, gap: 24 } }, children: [
        card("North pier", "Boats to the islands, the lighthouse and the old fort."),
        card("South pier", "Fishing boats. The market opens when they are back."),
        card("Dry dock", "Repairs of wooden boats, open to visitors on Sundays."),
      ] },
    ]),
    section({}, [
      { type: "image", props: { assetId: jpeg.id }, style: { base: { width: "100%", height: 360, objectFit: "cover", borderRadius: 24 } }, a11y: { alt: "The harbour in the evening" } },
    ]),
  ];
  const result = commit(start, [
    { type: "asset.add", params: { asset: jpeg } },
    ...nodes.map((node) => ({ type: "node.insert", params: { parentId: start.pages[pageId].rootId, node } })),
  ], { actor: "user", ids: createId });
${FINISH}`;

/** Two sheets of a folded leaflet. */
export const FOLDER = `
  const { commit, createDocument, createId, store } = tools;
  const start = createDocument({ name: "Leaflet", kind: "graphic" });
  const first = start.pageOrder[0];
  const second = createId("p");
  const root = createId("n");
  const [w, h] = [1123, 794];
  const text = (value, left, top, width, more) => ({ type: "text", props: { text: value }, style: { base: { position: "absolute", left, top, width, fontSize: 15, lineHeight: 1.6, color: "#1e293b", ...more } } });
  const panel = (left, color) => ({ type: "frame", style: { base: { position: "absolute", left, top: 0, width: w / 3, height: h, backgroundColor: color } }, children: [] });
  const sheet = (children) => ({ type: "section", style: { base: { width: w, height: h, position: "relative", backgroundColor: "#fffdf7" } }, children });
  const long = "The walk begins at the station and follows the river for two hours. ".repeat(6).trim();
  const result = commit(start, [
    { type: "page.update", params: { pageId: first, artboard: { width: w, height: h } } },
    { type: "page.add", params: { pageId: second, rootId: root, name: "Inside", slug: "inside", artboard: { width: w, height: h } } },
    { type: "node.insert", params: { parentId: start.pages[first].rootId, node: sheet([
      panel(0, "#e9f5f2"), panel((2 * w) / 3, "#134e4a"),
      text("River walks", (2 * w) / 3 + 36, 300, 300, { fontSize: 46, fontWeight: 800, color: "#ffffff", lineHeight: 1.1 }),
      text("Six routes for every season", (2 * w) / 3 + 36, 420, 280, { fontSize: 18, color: "#99f6e4" }),
      text(long, 36, 80, 300),
      text("Write to us", w / 3 + 36, 600, 300, { fontWeight: 700 }),
      { type: "link", props: { text: "walks.example", href: "https://walks.example/" }, style: { base: { position: "absolute", left: w / 3 + 36, top: 630, color: "#0f766e" } } },
    ]) } },
    { type: "node.insert", params: { parentId: root, node: sheet([
      text("The routes", 36, 48, 500, { fontSize: 34, fontWeight: 800 }),
      text(long + " " + long, 36, 120, w - 72, { textColumns: 3, columnGap: 48 }),
    ]) } },
  ], { actor: "user", ids: createId });
${FINISH}`;

/** Words from the right, in fonts that were uploaded with the project. */
export const SCRIPTS = `
  const { commit, createDocument, createId, font } = tools;
  const hebrew = await font("packages/print/node_modules/@fontsource/noto-sans-hebrew/files/noto-sans-hebrew-hebrew-400-normal.woff2", "Noto Sans Hebrew");
  const arabic = await font("packages/print/node_modules/@fontsource/noto-sans-arabic/files/noto-sans-arabic-arabic-400-normal.woff2", "Noto Sans Arabic");
  const latin = await font("packages/print/node_modules/@fontsource/noto-sans-hebrew/files/noto-sans-hebrew-latin-400-normal.woff2", "Noto Sans Hebrew");
  const start = createDocument({ name: "Scripts", kind: "graphic" });
  const pageId = start.pageOrder[0];
  const text = (value, top, key, more = {}) => ({ type: "text", props: { text: value }, style: { base: { position: "absolute", left: 40, top, width: 560, fontSize: 36, lineHeight: 1.5, fontFamily: { token: "font." + key }, ...more } } });
  const face = (asset) => ({ family: asset.name, source: "asset", assetId: asset.id, weights: [400], fallback: "sans-serif" });
  const result = commit(start, [
    { type: "asset.add", params: { asset: hebrew } },
    { type: "asset.add", params: { asset: arabic } },
    { type: "asset.add", params: { asset: latin } },
    { type: "token.upsert", params: { group: "font", key: "letters", value: face(latin) } },
    { type: "token.upsert", params: { group: "font", key: "hebrew", value: face(hebrew) } },
    { type: "token.upsert", params: { group: "font", key: "arabic", value: face(arabic) } },
    { type: "page.update", params: { pageId, artboard: { width: 640, height: 480 } } },
    { type: "node.insert", params: { parentId: start.pages[pageId].rootId, node: { type: "section", style: { base: { width: 640, height: 480, position: "relative" } }, children: [
      text("שלום עולם 2024 (Rune) היום", 40, "hebrew"),
      text("مرحبا بالعالم، كيف حالك اليوم؟", 200, "arabic"),
      text("الكتاب الجديد", 330, "arabic", { fontSize: 60, textStroke: { width: 1, color: "#e63946" }, color: "#ffffff" }),
    ] } } },
  ], { actor: "user", ids: createId });
${FINISH}`;

export const SECRET = { colour: [255, 0, 255], words: "SECRET-CAMERA-52.5200N" } as const;

/** Where the second photo was taken, as cameras write it: degrees, minutes, hundredths of seconds. */
export const PLACE = Buffer.from(
  [52, 1, 31, 1, 1234, 100, 13, 1, 24, 1, 1756, 100].flatMap((n) => [0, 0, n >> 8, n & 255]),
);

/** The line of the photographer in the same photo, the only words of it that are meant to stay. */
export const COPYRIGHT = "Copyright Harbour Press";

/** Exif with that place and line, and a note that the photo has to be turned upside down. */
const EXIF = (() => {
  const entry = (tag: number, type: number, count: number, value: number[]) => [
    ...[tag >> 8, tag & 255, 0, type, 0, 0, 0, count],
    ...value,
  ];
  const at = (offset: number) => [0, 0, 0, offset];
  return Buffer.from([
    ...Buffer.from("Exif\0\0MM\0*"),
    ...at(8),
    ...[0, 3, ...entry(0x0112, 3, 1, [0, 3, 0, 0])],
    ...[...entry(0x8298, 2, COPYRIGHT.length + 1, at(152)), ...entry(0x8825, 4, 1, at(50))],
    ...at(0),
    ...[0, 4, ...entry(1, 2, 2, [0x4e, 0, 0, 0]), ...entry(2, 5, 3, at(104))],
    ...[...entry(3, 2, 2, [0x45, 0, 0, 0]), ...entry(4, 5, 3, at(128)), ...at(0)],
    ...PLACE,
    ...Buffer.from(`${COPYRIGHT}\0`),
  ]);
})();

const CROP = "{ x: 0.55, y: 0.05, width: 0.4, height: 0.9 }";

/**
 * A photo whose left half is magenta and which says where it was taken; every use of it on the page
 * shows only the right half. Beside it a photo that is not cropped and holds a place on a map.
 */
export const CROPPED = `
  const { commit, createDocument, createId, keep } = tools;
  const photo = new OffscreenCanvas(800, 400);
  const g = photo.getContext("2d");
  g.fillStyle = "#ff00ff"; g.fillRect(0, 0, 400, 400);
  g.fillStyle = "#1b998b"; g.fillRect(400, 0, 400, 400);
  g.fillStyle = "#f4d35e"; g.beginPath(); g.arc(600, 200, 90, 0, 7); g.fill();
  const plain = new Uint8Array(await (await photo.convertToBlob({ type: "image/jpeg", quality: 0.95 })).arrayBuffer());
  // An Exif part with a camera's name in it, after the start of the file.
  const note = new TextEncoder().encode("Exif\\0\\0MM\\0*\\0\\0\\0\\b\\0\\0\\0\\0\\0\\0${SECRET.words}");
  const bytes = new Uint8Array(plain.length + note.length + 4);
  bytes.set(plain.subarray(0, 2));
  bytes.set([0xff, 0xe1, (note.length + 2) >> 8, (note.length + 2) & 255], 2);
  bytes.set(note, 6);
  bytes.set(plain.subarray(2), 6 + note.length);
  const blob = await keep(bytes, "image/jpeg");
  const asset = {
    id: createId("a"), kind: "image", name: "ada.jpg", origin: "upload",
    storage: { key: "local/" + blob.sha256, sha256: blob.sha256, mime: "image/jpeg", bytes: blob.size, width: 800, height: 400 },
  };
  g.fillStyle = "#264653"; g.fillRect(0, 0, 800, 400);
  g.fillStyle = "#e76f51"; g.fillRect(0, 200, 800, 200);
  const open = new Uint8Array(await (await photo.convertToBlob({ type: "image/jpeg", quality: 0.95 })).arrayBuffer());
  const place = ${JSON.stringify([...EXIF])};
  const placed = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, place.length + 2, ...place, ...open.subarray(2)]);
  const other = await keep(placed, "image/jpeg");
  tools.extra = new Blob([bytes, placed]);
  const whole = {
    id: createId("a"), kind: "image", name: "harbour.jpg", origin: "upload",
    storage: { key: "local/" + other.sha256, sha256: other.sha256, mime: "image/jpeg", bytes: other.size, width: 800, height: 400 },
  };
  const start = createDocument({ name: "Private", kind: "graphic" });
  const pageId = start.pageOrder[0];
  const crop = ${CROP};
  const image = (left, props) => ({
    type: "image", props: { assetId: asset.id, crop, ...props },
    style: { base: { position: "absolute", left, top: 40, width: 240, height: 270, objectFit: "cover" } }, a11y: { alt: "Ada" },
  });
  const result = commit(start, [
    { type: "asset.add", params: { asset } },
    { type: "asset.add", params: { asset: whole } },
    { type: "page.update", params: { pageId, artboard: { width: 1000, height: 400 } } },
    { type: "node.insert", params: { parentId: start.pages[pageId].rootId, node: { type: "section", style: { base: { width: 1000, height: 400, position: "relative", backgroundColor: "#ffffff" } }, children: [
      image(40, {}), image(320, { turn: 90 }), image(600, { flip: { horizontal: true } }),
      { type: "image", props: { assetId: whole.id }, style: { base: { position: "absolute", left: 860, top: 120, width: 120, height: 60, objectFit: "cover" } }, a11y: { alt: "Harbour" } },
      { type: "text", props: { text: "Harbour" }, style: { base: { position: "absolute", left: 860, top: 40, fontSize: 24 } } },
    ] } } },
  ], { actor: "user" });
${FINISH}`;

/** The same page with nothing cut off, so that a search can show what it would find. */
export const UNCROPPED = CROPPED.replace(CROP, "{ x: 0, y: 0, width: 1, height: 1 }");

/** A name badge with an ink of its own and a line for the cutter. */
export const BADGES = `
  const { commit, createDocument, load } = tools;
  const { mergeRecords } = await load("packages/compiler/src/index.ts");
  const start = createDocument({ name: "Badges", kind: "graphic" });
  const pageId = start.pageOrder[0];
  const first = ["Ada", "Grace", "Lin", "Mary", "Alan", "Edsger", "Barbara", "Ken", "Radia", "Tim"];
  const last = ["Okafor", "Lindqvist", "Marsh", "Tanaka", "Moreau"];
  const rows = Array.from({ length: 50 }, (_, i) => [first[i % 10] + " " + last[Math.floor(i / 10)], ["Harbour Office", "Print Works", "City Library"][i % 3], String(i + 1)]);
  const word = (text, style) => ({ type: "text", props: { text }, style: { base: { position: "absolute", left: 24, width: 280, ...style } } });
  const result = commit(start, [
    { type: "page.update", params: { pageId, artboard: { width: 340, height: 208 } } },
    { type: "token.upsert", params: { group: "color", key: "harbour", value: { value: "#e4572e", spot: { name: "Harbour Orange", cmyk: [0, 78, 88, 2] } } } },
    { type: "data.set", params: { data: { name: "Guests", columns: ["Name", "Place", "Number"], rows } } },
    { type: "node.insert", params: { parentId: start.pages[pageId].rootId, node: { type: "section", style: { base: { width: 340, height: 208, position: "relative", backgroundColor: "#ffffff" } }, children: [
      { type: "frame", style: { base: { position: "absolute", left: 0, top: 0, width: 340, height: 52, backgroundColor: { token: "color.harbour" } } } },
      word("Print Days", { top: 14, fontSize: 18, fontWeight: 700, color: "#ffffff" }),
      word("{{Name}}", { top: 82, fontSize: 28, fontWeight: 700, color: "#111111" }),
      word("{{Place}}", { top: 124, fontSize: 16, color: "#444444" }),
      word("{{Number}}", { top: 164, fontSize: 14, color: { token: "color.harbour" } }),
    ] } } },
  ], { actor: "user" });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return mergeRecords(result.doc, rows.map((_, i) => i));
`;

/** Letters as only headlines have them, and a text in columns. */
export const LETTERS = `
  const { commit, createDocument } = tools;
  const start = createDocument({ name: "Letters", kind: "graphic" });
  const pageId = start.pageOrder[0];
  const fade = (type) => ({ type, angle: 40, stops: [{ color: "#e63946", at: 0 }, { color: "#f4a261", at: 45 }, { color: "#1d3557", at: 100 }] });
  const text = (value, top, style) => ({ type: "text", props: { text: value }, style: { base: { position: "absolute", left: 40, top, width: 1000, ...style } } });
  const long = "Harbour days are long in June. The first boat leaves before the sun is up and the last one comes back when the lamps are lit. ".repeat(5).trim();
  const result = commit(start, [
    { type: "page.update", params: { pageId, artboard: { width: 1080, height: 720 } } },
    { type: "node.insert", params: { parentId: start.pages[pageId].rootId, node: { type: "section", style: { base: { width: 1080, height: 720, position: "relative", backgroundColor: "#ffffff" } }, children: [
      text("Outlined", 20, { fontSize: 110, fontWeight: 800, color: "#ffffff", textStroke: { width: 3, color: "#1d3557" } }),
      text("Gradient over two lines of a headline", 170, { fontSize: 72, lineHeight: 1.1, fontWeight: 800, width: 760, textGradient: fade("linear") }),
      text(long, 400, { fontSize: 17, lineHeight: 1.5, textColumns: 3, columnGap: 32 }),
    ] } } },
  ], { actor: "user" });
${FINISH}`;

/** A box with artwork on every face, and as `extra` the sheet of it for the press. */
export const BOX = `
  const { commit, createDocument, load, store } = tools;
  const { KINDS, SHEETS, dieline, nest } = await load("packages/dielines/src/index.ts");
  const { newPageOps, placedBox } = await load("apps/studio/src/studios/pack/model.ts");
  const { pressPdf } = await load("apps/studio/src/studios/pack/press.ts");
  const kind = KINDS.find((k) => k.id === "tuck");
  const d = dieline(kind, kind.presets.find((p) => p.label.startsWith("Tea")).values);
  const photo = new OffscreenCanvas(600, 400);
  const g = photo.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 0, 400);
  sky.addColorStop(0, "#f4a261"); sky.addColorStop(1, "#1d3557");
  g.fillStyle = sky; g.fillRect(0, 0, 600, 400);
  g.fillStyle = "#e9c46a"; g.beginPath(); g.arc(300, 220, 90, 0, 7); g.fill();
  const jpeg = await store(photo, "Evening", "image/jpeg");
  const start = createDocument({ name: "Tea", kind: "graphic" });
  const plan = newPageOps(start, d, new Set());
  let result = commit(start, [...plan.ops, { type: "asset.add", params: { asset: jpeg } }, { type: "page.delete", params: { pageId: start.pageOrder[0] } }], { actor: "user" });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const lines = Object.values(result.doc.assets).find((a) => a.kind === "vector");
  const faces = placedBox(result.doc, lines.id, null).box.children.map((id) => result.doc.nodes[id]).filter((n) => n.type === "frame");
  const colours = ["#264653", "#e76f51", "#2a9d8f", "#457b9d"];
  const ops = faces.flatMap((face, i) => {
    const { width, height } = face.style.base;
    const add = (node) => ({ type: "node.insert", params: { parentId: face.id, node } });
    const ground = { type: "node.updateStyle", params: { nodeId: face.id, target: "base", set: { backgroundColor: colours[i % 4] } } };
    if (width < 150 || height < 150) return [ground];
    return [
      ground,
      add({ type: "image", props: { assetId: jpeg.id }, a11y: { alt: "Evening" }, style: { base: { position: "absolute", left: 0, top: height * 0.45, width, height: height * 0.55, objectFit: "cover" } } }),
      add({ type: "text", props: { text: "Harbour Tea " + (i + 1) }, style: { base: { position: "absolute", left: 24, top: 28, width: width - 48, fontSize: 26, fontWeight: 700, lineHeight: 1.1, color: "#ffffff" } } }),
    ];
  });
  result = commit(result.doc, ops, { actor: "user" });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const sheet = { ...SHEETS.b1, margin: 10, gap: 5, grain: true };
  const made = nest(d, sheet);
  const { bytes, notes } = await pressPdf({
    dieline: d, hidden: new Set(), sheet, nest: made, title: "Tea",
    art: { doc: result.doc, placed: placedBox(result.doc, lines.id, null) },
  });
  if (notes.length) throw new Error(notes.join(". "));
  tools.extra = bytes;
  return result.doc;
`;

/** A photo of ordinary size behind words, as a background and not as an element of its own. */
export const BACKDROP = `
  const { commit, createDocument, createId, store } = tools;
  const photo = new OffscreenCanvas(900, 600);
  const g = photo.getContext("2d");
  const sky = g.createLinearGradient(0, 0, 900, 600);
  sky.addColorStop(0, "#1d3557"); sky.addColorStop(1, "#2a9d8f");
  g.fillStyle = sky; g.fillRect(0, 0, 900, 600);
  for (let i = 0; i < 400; i++) { g.fillStyle = "hsl(" + (i * 37) % 360 + " 60% 50%)"; g.fillRect((i * 97) % 900, (i * 53) % 600, 9, 9); }
  const jpeg = await store(photo, "Lights", "image/jpeg");
  const start = createDocument({ name: "Backdrop", kind: "graphic" });
  const pageId = start.pageOrder[0];
  const result = commit(start, [
    { type: "asset.add", params: { asset: jpeg } },
    { type: "page.update", params: { pageId, artboard: { width: 900, height: 600 } } },
    { type: "node.insert", params: { parentId: start.pages[pageId].rootId, node: { type: "section", style: { base: { width: 900, height: 600, position: "relative", backgroundColor: "#ffffff", backgroundLayers: [{ type: "image", assetId: jpeg.id, size: "cover" }] } }, children: [
      { type: "text", props: { text: "Harbour lights" }, style: { base: { position: "absolute", left: 60, top: 240, width: 700, fontSize: 90, fontWeight: 700, color: "#ffffff" } } },
    ] } } },
  ], { actor: "user", ids: createId });
${FINISH}`;
