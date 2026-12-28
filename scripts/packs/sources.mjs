/**
 * Where pack items come from. Every adapter looks the licence up at the source for that one item,
 * and refuses the item when it is not the expected one. Terms and robots.txt read on 2026-12-24.
 *
 * Not used, though they have good CC0 material: kenney.nl and opengameart.org ask automated
 * programs to stay away, freesound.org needs an account, BigSoundBank is "CC0-like", not CC0.
 */
import { readFile } from "node:fs/promises";
import { packGlb } from "../../apps/studio/src/stock/online/glb-pack.ts";
import { getFile, getJson, getText, made } from "./fetch.mjs";
import { level } from "./wav.mjs";

const plain = (html = "") =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const refuse = (what, why) => {
  throw new Error(`${what}: ${why}`);
};

// ── Wikimedia Commons ────────────────────────────────────────────────────────

/** Their servers keep these widths ready and ask that no others are requested. */
const WIDE = 3840;
const TALL = 1920;
const THUMB = 330;

async function commonsInfo(title, width) {
  const url = new URL("https://commons.wikimedia.org/w/api.php");
  url.search = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    titles: title,
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: String(width),
  });
  const page = (await getJson(url.href)).query.pages[0];
  return page.imageinfo?.[0] ?? refuse(title, "no longer on Commons");
}

async function commons({ title }) {
  const small = await commonsInfo(title, THUMB);
  const about = small.extmetadata ?? {};
  const code = about.License?.value ?? "";
  const licence =
    code === "cc0" ? "CC0-1.0" : /^pd/.test(code) ? "Public domain" : refuse(title, code);
  // Such as trademarks, personality rights or insignia.
  if (about.Restrictions?.value) refuse(title, about.Restrictions.value);
  const width = small.width >= small.height ? WIDE : TALL;
  const large = small.width > width ? (await commonsInfo(title, width)).thumburl : small.url;
  return {
    path: await getFile(large),
    preview: await getFile(small.thumburl),
    // Uploads from Unsplash name the account after the person: "Annie Spratt anniespratt".
    author:
      plain(about.Artist?.value)
        .replace(/^(\p{Lu}.*?) [a-z0-9_]+$/u, "$1")
        .slice(0, 160) || "Unknown author",
    licence,
    source: small.descriptionurl,
  };
}

// ── Poly Haven ───────────────────────────────────────────────────────────────

const HAVEN = "https://api.polyhaven.com";
const TYPES = { light: "hdris", texture: "textures", model: "models" };

async function polyhaven({ id, kind }) {
  // Its licence page holds for all assets: https://polyhaven.com/license
  const licence = plain(await getText("https://polyhaven.com/license"));
  if (!/CC0/.test(licence)) refuse(id, "Poly Haven's licence page no longer says CC0");
  const about = (await getJson(`${HAVEN}/assets?t=${TYPES[kind]}`))[id] ?? refuse(id, "is gone");
  const files = await getJson(`${HAVEN}/files/${id}`);
  let path;
  if (kind === "light") path = await getFile(files.hdri["2k"].hdr.url);
  else if (kind === "texture")
    path = await getFile((files.Diffuse ?? files.diffuse ?? files.Color)["2k"].jpg.url);
  else {
    const entry = files.gltf["1k"].gltf;
    path = await made(`glb ${entry.url}`, async () => {
      const beside = new Map();
      for (const [name, file] of Object.entries(entry.include))
        beside.set(name, await readFile(await getFile(file.url)));
      return packGlb(await readFile(await getFile(entry.url)), beside);
    });
  }
  return {
    path,
    preview: await getFile(about.thumbnail_url),
    author: Object.keys(about.authors).join(", "),
    licence: "CC0-1.0",
    source: `https://polyhaven.com/a/${id}`,
    name: about.name,
    tags: [...about.categories.filter((c) => !c.includes(":")), ...about.tags],
  };
}

// ── Google Fonts, from its repository ────────────────────────────────────────

/** One state of the repository, so that a pack can be built again. */
const FONTS =
  "https://raw.githubusercontent.com/google/fonts/ba5b6e57f9ba58c967fbe54dafb5eaa12fcc77c9/ofl";

async function googlefonts({ dir, file }) {
  const about = await getText(`${FONTS}/${dir}/METADATA.pb`);
  if (!/^license: "OFL"$/m.test(about)) refuse(dir, "is not under the OFL");
  const text = await getFile(`${FONTS}/${dir}/OFL.txt`);
  if (!/SIL OPEN FONT LICENSE Version 1\.1/i.test(await readFile(text, "utf8")))
    refuse(dir, "has no licence text");
  const field = (name) => new RegExp(`^${name}: "([^"]*)"`, "m").exec(about)?.[1];
  const kinds = [...about.matchAll(/^category: "([^"]*)"/gm)].map((m) => m[1].toLowerCase());
  return {
    path: await getFile(`${FONTS}/${dir}/${encodeURIComponent(file)}`, 20 * 1024 * 1024),
    licenceText: text,
    author: field("designer"),
    licence: "OFL-1.1",
    source: `https://github.com/google/fonts/tree/main/ofl/${dir}`,
    tags: kinds.map((k) => k.replace("_", " ")),
  };
}

// ── National Park Service, Yellowstone ───────────────────────────────────────

const PARK = "https://www.nps.gov/yell/learn/photosmultimedia";

async function yellowstone({ page }) {
  const library = plain(await getText(`${PARK}/soundlibrary.htm`));
  if (!/recorded in the park and are in the public domain/.test(library))
    refuse(page, "the library no longer says public domain");
  const url = `${PARK}/${page}.htm`;
  const html = await getText(url);
  if (/©|copyright(?!ed by the National)/i.test(plain(html).replace(/disclaimer.*$/i, "")))
    refuse(page, "its page speaks of a copyright");
  const sound = /<source src="(https:\/\/www\.nps\.gov\/[^"]+\.mp3)"/.exec(html)?.[1];
  return {
    path: await getFile(sound ?? refuse(page, "has no sound")),
    author: "National Park Service",
    licence: "Public domain",
    source: url,
  };
}

// ── Versilian Community Sample Library ───────────────────────────────────────

const LIBRARY = "sgossner/VCSL";
const COMMIT = "c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e";

async function vcsl({ path }) {
  const licence = await getText(`https://raw.githubusercontent.com/${LIBRARY}/${COMMIT}/LICENSE`);
  if (!/CC0 1\.0 Universal/.test(licence)) refuse(path, "the library is no longer CC0");
  const address = path.split("/").map(encodeURIComponent).join("/");
  const url = `https://raw.githubusercontent.com/${LIBRARY}/${COMMIT}/${address}`;
  return {
    path: await made(`level ${url}`, async () => level(await readFile(await getFile(url)))),
    author: "Versilian Community Sample Library",
    licence: "CC0-1.0",
    source: `https://github.com/${LIBRARY}/blob/${COMMIT}/${address}`,
  };
}

// ── Open Doodles ─────────────────────────────────────────────────────────────

async function doodles({ file }) {
  const page = await getText("https://www.opendoodles.com/");
  if (!/CC0/.test(page)) refuse(file, "the page no longer says CC0");
  const path = await getFile(`https://opendoodles.s3-us-west-1.amazonaws.com/${file}.svg`);
  return {
    path,
    preview: path,
    author: "Pablo Stanley",
    licence: "CC0-1.0",
    source: "https://www.opendoodles.com/",
  };
}

export const SOURCES = {
  commons: { name: "Wikimedia Commons", get: commons },
  polyhaven: { name: "Poly Haven", get: polyhaven },
  googlefonts: { name: "Google Fonts", get: googlefonts },
  yellowstone: { name: "National Park Service", get: yellowstone },
  vcsl: { name: "Versilian Community Sample Library", get: vcsl },
  doodles: { name: "Open Doodles", get: doodles },
};
