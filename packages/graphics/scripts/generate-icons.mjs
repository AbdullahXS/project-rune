// Regenerates src/icons.data.ts from lucide-static (ISC). Run: pnpm --filter @rune/graphics icons
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { shapeSegments } from "../src/geometry.ts";
import { parsePath, serializePath } from "../src/path.ts";

const require = createRequire(import.meta.url);
const root = dirname(require.resolve("lucide-static/package.json"));
const nodes = JSON.parse(readFileSync(join(root, "icon-nodes.json"), "utf8"));
const tags = JSON.parse(readFileSync(join(root, "tags.json"), "utf8"));

const WANTED = `
activity airplay text-align-start text-align-center text-align-end text-align-justify chart-bar circle-question-mark octagon-alert building-2 alarm-clock anchor aperture apple
archive arrow-down arrow-down-left arrow-down-right arrow-left arrow-left-right arrow-right arrow-up
arrow-up-down arrow-up-left arrow-up-right at-sign award baby badge badge-check banknote 
battery bed beer bell bell-off bike binoculars bird bitcoin bluetooth bold bomb book book-open
bookmark bot box boxes brain briefcase brush bug building building-2 bus cake calculator calendar
calendar-check calendar-days camera camera-off car carrot cast cat chart-column chart-line chart-pie
check check-check chef-hat chevron-down chevron-left chevron-right chevron-up chevrons-down
chevrons-left chevrons-right chevrons-up circle circle-alert circle-check circle-help circle-minus
circle-plus circle-user circle-x clapperboard clipboard clipboard-check clock cloud cloud-download
cloud-lightning cloud-rain cloud-snow cloud-sun cloud-upload code code-xml coffee cog coins columns-2
command compass contact cookie copy copyright cpu credit-card crop crosshair crown cup-soda database
diamond dice-5 disc dna dog dollar-sign door-open download droplet drum dumbbell ear earth egg
ellipsis ellipsis-vertical equal eraser euro expand external-link eye eye-off factory fast-forward
feather figma file file-check file-plus file-text film filter fingerprint fish flag flame flashlight
flask-conical flower folder folder-open folder-plus footprints forklift forward frame frown fuel
gamepad-2 gauge gavel gem ghost gift git-branch git-commit-horizontal git-fork git-merge
git-pull-request glasses globe grab graduation-cap grape grid-2x2 grid-3x3 grip grip-vertical group
guitar hammer hand handshake hard-drive hash haze heading headphones headset heart heart-pulse
hexagon highlighter history hospital hotel hourglass house ice-cream-cone image image-plus images
inbox indian-rupee infinity info italic key key-round keyboard lamp land-plot landmark languages
laptop laugh layers layout-dashboard layout-grid layout-list layout-template leaf library life-buoy
lightbulb link link-2 list list-checks list-filter list-ordered loader loader-circle locate lock
lock-open log-in log-out luggage magnet mail mail-open mailbox map map-pin martini maximize medal
megaphone meh menu merge message-circle message-square messages-square mic mic-off microscope
microwave milestone milk minimize minus monitor moon mountain mouse mouse-pointer move music
navigation network newspaper notebook notebook-pen nut octagon package package-open paint-bucket
paint-roller paintbrush palette panel-left panel-right panel-top paperclip parking-meter party-popper
pause paw-print pen pen-line pen-tool pencil pentagon percent person-standing phone phone-call
phone-off piano pickaxe picture-in-picture piggy-bank pill pin pipette pizza plane plane-landing
plane-takeoff play plug plus pocket-knife podcast pointer popcorn power printer puzzle qr-code quote
rabbit radio rainbow receipt rectangle-horizontal recycle redo refresh-cw repeat reply rewind ribbon
rocket rotate-ccw rotate-cw route router rows-2 rss ruler russian-ruble sailboat salad sandwich
satellite save scale scan scan-line school scissors screen-share scroll search send server settings
settings-2 shapes share share-2 sheet shield shield-alert shield-check ship shirt shopping-bag
shopping-basket shopping-cart shovel shower-head shrink shrub shuffle sigma signal signature signpost
siren skip-back skip-forward skull slack slash slice sliders-horizontal sliders-vertical smartphone
smile snowflake sofa soup space sparkle sparkles speaker spell-check spline split spray-can sprout
square square-check square-pen stamp star star-half step-back step-forward stethoscope sticker
sticky-note store stretch-horizontal strikethrough subscript sun sunrise sunset superscript
swatch-book swords syringe table tablet tag tags target tent terminal thermometer thumbs-down
thumbs-up ticket timer toggle-left toggle-right tornado touchpad tractor traffic-cone train-front
trash trash-2 tree-deciduous tree-pine trees trending-down trending-up triangle triangle-alert trophy
truck tv type umbrella underline undo university unlink upload usb user user-check user-minus
user-plus user-round user-x users utensils utensils-crossed variable vault vegan video video-off
view voicemail volume volume-1 volume-2 volume-x vote wallet wand wand-sparkles warehouse
washing-machine watch waves webcam webhook weight wheat wifi wifi-off wind wine workflow wrench x
youtube zap zap-off zoom-in zoom-out
`
  .split(/\s+/)
  .filter(Boolean);

const num = (v, fallback = 0) => (v === undefined ? fallback : Number(v));

/** One Lucide primitive as absolute path data. */
function toPath([tag, a]) {
  if (tag === "path") return serializePath(parsePath(a.d));
  if (tag === "polyline" || tag === "polygon") {
    const v = a.points
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    let d = `M${v[0]} ${v[1]}`;
    for (let i = 2; i + 1 < v.length; i += 2) d += `L${v[i]} ${v[i + 1]}`;
    return tag === "polygon" ? `${d}Z` : d;
  }
  const node =
    tag === "circle"
      ? { type: "ellipse", cx: num(a.cx), cy: num(a.cy), rx: num(a.r), ry: num(a.r) }
      : tag === "ellipse"
        ? { type: "ellipse", cx: num(a.cx), cy: num(a.cy), rx: num(a.rx), ry: num(a.ry) }
        : tag === "rect"
          ? {
              type: "rect",
              x: num(a.x),
              y: num(a.y),
              width: num(a.width),
              height: num(a.height),
              rx: num(a.rx, num(a.ry)),
            }
          : tag === "line"
            ? { type: "line", x1: num(a.x1), y1: num(a.y1), x2: num(a.x2), y2: num(a.y2) }
            : null;
  if (!node) throw new Error(`Unsupported element ${tag}`);
  return serializePath(shapeSegments(node));
}

const names = [...new Set(WANTED)].filter((name) => nodes[name]).sort();
const missing = [...new Set(WANTED)].filter((name) => !nodes[name]);
if (missing.length) console.warn(`Not in lucide-static (skipped): ${missing.join(" ")}`);

const rowOf = (name) => {
  const keywords = (tags[name] ?? [])
    .filter((k) => /^[a-z0-9 -]+$/i.test(k))
    .slice(0, 8)
    .join(",")
    .toLowerCase();
  return JSON.stringify([name, keywords, nodes[name].map(toPath).join("")]);
};

function write(file, constant, list) {
  writeFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../src", file),
    `// Generated by scripts/generate-icons.mjs from lucide-static (ISC licence). Do not edit.
// [name, comma-separated keywords, path data on a 24×24 grid]
export const ${constant}: readonly (readonly [string, string, string])[] = [
${list.map(rowOf).join(",\n")},
];
`,
  );
  console.log(`${list.length} icons written to ${file}`);
}

write("icons.data.ts", "ICON_DATA", names);
// The rest of the set, loaded only by the stock panel.
const chosen = new Set(names);
write(
  "icons.more.data.ts",
  "MORE_ICON_DATA",
  Object.keys(nodes)
    .filter((n) => !chosen.has(n))
    .sort(),
);
