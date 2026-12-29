# The `.rune` file

A `.rune` file is a zip archive with one project in it. You can read and write it without Rune.

```
poster.rune
├─ manifest.json
├─ document.json
└─ assets/
   ├─ 3b1f…e9    one file for each picture, font, film and sound
   └─ 90ac…41
```

## manifest.json

```json
{ "format": "rune-package", "version": 1 }
```

`version` is the version of the package, not of the document in it. Refuse a number you do not know.

## document.json

The whole design as one JSON object, UTF-8, at most 20 MB.

| Field | Holds |
|---|---|
| `format`, `schemaVersion` | `"rune"` and `1` |
| `id`, `meta` | The project: its name, `kind` (`website`, `ui`, `graphic`), language, dates |
| `settings` | Breakpoints and the prototype |
| `dna` | The design system: colours, type, spacing |
| `pages`, `pageOrder` | Pages by id, and their order |
| `nodes` | Every element of every page by id. A page names its first one in `rootId`, an element its children |
| `assets` | Pictures, fonts, films, sounds and drawings by id |
| `components`, `componentSets` | Elements used again, and their variants |
| `compositions`, `scenes` | Films with their layers, and 3D scenes |
| `modeGroups`, `variables`, `flows`, `data`, `languages` | Only there when they are used |

The exact rules are JSON Schema files, made from the code Rune itself checks with:

- [`document.schema.json`](../../packages/document/schemas/document.schema.json): the document
- [`operations.schema.json`](../../packages/document/schemas/operations.schema.json): single changes, `{ type, params }`
- [`minimal-document.example.json`](../../packages/document/schemas/minimal-document.example.json): the smallest valid document

A schema cannot say everything. Rune also checks that every id points to something that exists, and that no element is inside itself.

## assets/

Each file is named by the SHA-256 of its content, in lower case, without an extension. What it is stands in the document: `assets.<id>.storage` has `sha256`, `mime`, `bytes` and, for pictures, the size in pixels. The same file used twice is stored once. A picture can bring more files: the camera's RAW in `raw`, its layers in `layers`, a licence in `credit.proof`. Drawings (`kind: "vector"`) are in the document itself.

A file that is missing does not stop a project from opening. A file whose content does not match its name does.

## The archive

- Method 0 (stored) or 8 (deflate), no encryption. Zip64 where a size needs it.
- Films, sounds, layers and RAW files must be **stored**: Rune reads them out of the archive without unpacking it.
- At most 2000 entries. One picture or font up to 50 MB, all of them together up to 180 MB. Films and sounds have no limit here.
- Entries with other names are ignored, and are gone when Rune saves the file.

## Write one

Python, nothing to install:

```python
import hashlib, json, zipfile

def write_rune(path, document, files=()):
    """`files`: the content of each picture, font, film or sound, as bytes."""
    with zipfile.ZipFile(path, "w") as z:
        packed = zipfile.ZIP_DEFLATED
        z.writestr("manifest.json", json.dumps({"format": "rune-package", "version": 1}), packed)
        z.writestr("document.json", json.dumps(document), packed)
        for data in files:
            z.writestr("assets/" + hashlib.sha256(data).hexdigest(), data)

document = json.load(open("minimal-document.example.json", encoding="utf-8"))
document["meta"]["name"] = "Open house"
write_rune("open-house.rune", document)
```

## Versions

Version 1 grows by optional fields. A document without them stays valid, so files of older versions of Rune open in every newer one. A file with a field that an older Rune does not know is not opened there: it says that the file was made with a newer version, and changes nothing.

To keep your own reader working, ignore fields you do not know, and never write the document back without them.
