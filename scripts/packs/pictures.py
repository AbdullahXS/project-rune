"""Makes the small pictures of the templates from the content packs:

    python -I scripts/packs/pictures.py <folder with the .runepack files>

Writes apps/studio/public/pictures/*.webp, packages/patterns/src/pictures.ts and the table in
THIRD_PARTY_LICENSES.md. Needs Pillow. The packs hold only CC0 and public domain work; author,
source and licence are taken from there.
"""

import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

from PIL import Image, ImageOps

here = Path(__file__).resolve().parent
root = here.parent.parent
out = root / "apps/studio/public/pictures"
out.mkdir(parents=True, exist_ok=True)
for old in out.glob("*.webp"):
    old.unlink()

records = {}
# Who made an old plate, for which book and when, in place of what the scan names.
plates = json.loads((here / "plates.json").read_text("utf8"))
for pack, wanted in json.loads((here / "pictures.json").read_text("utf8")).items():
    [path] = Path(sys.argv[1]).glob(f"{pack}-*.runepack")
    with zipfile.ZipFile(path) as archive:
        items = {i["name"]: i for i in json.loads(archive.read("manifest.json"))["items"]}
        for key, name in wanted.items():
            item = items[name]
            picture = Image.open(io.BytesIO(archive.read(f"files/{item['file']['sha256']}")))
            picture = ImageOps.exif_transpose(picture).convert("RGB")
            if pack == "illustrations":
                # Without the edge of the scanned sheet.
                w, h = picture.size
                picture = picture.crop((int(w * 0.03), int(h * 0.03), int(w * 0.97), int(h * 0.97)))
            side = 1200 if pack == "illustrations" else 1600
            picture.thumbnail((side, side), Image.LANCZOS)
            for quality in (78, 70, 62, 54):
                data = io.BytesIO()
                picture.save(data, "WEBP", quality=quality, method=6)
                data = data.getvalue()
                if len(data) < 190_000:
                    break
            (out / f"{key}.webp").write_bytes(data)
            records[key] = {
                "name": name,
                "width": picture.width,
                "height": picture.height,
                "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "author": item["author"],
                "license": item["licence"],
                "sourceUrl": item["source"],
                "retrieved": item["retrieved"],
                **plates.get(key, {}),
            }

fields = "\n".join(
    f"  {key}: {{ {', '.join(f'{k}: {json.dumps(v, ensure_ascii=False)}' for k, v in r.items())} }},"
    for key, r in records.items()
)
(root / "packages/patterns/src/pictures.ts").write_text(
    "/** Made by scripts/packs/pictures.py. The files are in apps/studio/public/pictures. */\n"
    f"export const PICTURES = {{\n{fields}\n}} as const;\n"
    "export type PictureKey = keyof typeof PICTURES;\n",
    "utf8",
)
START, END = "<!-- pictures -->", "<!-- /pictures -->"
paper = root / "THIRD_PARTY_LICENSES.md"
text = paper.read_text("utf8")
table = "\n".join(
    [START, "| Picture | By | Licence | Source |", "|---|---|---|---|"]
    + [
        f"| {r['name']} (`{k}.webp`) | {r['author']} | {'. '.join(filter(None, [r['license'], r.get('note')]))} | <{r['sourceUrl']}> |"
        for k, r in records.items()
    ]
    + [END]
)
if START in text:
    text = text[: text.index(START)] + table + text[text.index(END) + len(END) :]
else:
    text = (
        text.rstrip()
        + "\n\n## Pictures in the templates\n\nIn `apps/studio/public/pictures`, made smaller; each one carries the same record in the project it is used in.\n\n"
        + table
        + "\n"
    )
paper.write_text(text, "utf8")
print(len(records), sum(r["bytes"] for r in records.values()))
