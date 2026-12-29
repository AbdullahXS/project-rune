# Content packs

## Build

```
node scripts/packs/build.mjs --to <folder outside the repository> [pack ...]
```

One list per pack is in `scripts/packs/lists`. The script looks up the licence of every item at its source, downloads it one at a time, writes `<folder>/built/<id>-<version>.runepack`, reads it back with Studio's own reader, and enters it in `apps/studio/public/packs/list.json` as not published. Downloads stay in `<folder>/sources`, so a pack can be built again without asking for them; delete that folder to look up every licence anew.

Sounds from the sample library are brought to one level (`wav.mjs`); everything else is packed as its source gives it.

Only CC0 and public domain material, and fonts under the SIL OFL with their licence text. No recognisable people, no trade marks, nothing of doubtful origin: look at every picture before it goes into a list. Sources are in `scripts/packs/sources.mjs`; read a site's terms and robots.txt before adding one.

To change a pack, raise `version` in its list.

## Publish

1. Look through the pack: turn its entry to `"published": true` in a copy that is not released, start Studio, choose the file under Find, Packs.
2. Upload the archive to the release `packs` of AbdullahXS/project-rune, under the file name in `url`.
3. Download it from that address and compare its SHA-256 with the list.
4. Set `"published": true`. The next version of Rune offers it.

Never replace a published file: installed copies of Rune know its hash. Upload the new version beside it, and leave the old one for people who have not updated.

## Check in the Windows app

```
pnpm --filter @rune/desktop build:check
pnpm --filter @rune/desktop check:packs --exe <copy>/rune.exe --id dev.rune.check [--pack <file>]
```

Without `--pack` it makes a small one of its own, as on GitHub.

It downloads the pack from a server on this computer, stops half way, closes the app, goes on, uses an item, and removes the pack. Only a copy made by `build:check` asks that server: the address is decided when the app is compiled, and only together with another app name.
