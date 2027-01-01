/**
 * Every place that saves a file. One that saves something made from a design uses `saveExport`; the
 * others are named here, with what they save. A new place fails this test until that is decided.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const src = join(import.meta.dirname, "..");
const NOT_NOTED: Record<string, string> = {
  "assets/MyAssets.tsx": "a file of one's own as it is, and the library",
  "assets/TemplateShelf.tsx": "a template",
  "business/integrations/Frame.tsx": "what an extension made",
  "business/library/Detail.tsx": "a file of the organisation",
  "business/parts.tsx": "deliveries, which the server records, and lists",
  "composition/export/file.ts": "films, noted by `notedFile` in chooseFile",
  "composition/film/looks.ts": "a look",
  "composition/presets/PresetPanel.tsx": "a preset",
  "editor/Recovery.tsx": "a project that cannot be read",
  "editor/dna/KitsSection.tsx": "a brand kit",
  "engine/ErrorLog.tsx": "the error log",
  "features/account/Account.tsx": "one's data on the server",
  "features/account/TwoFactor.tsx": "recovery codes",
  "features/backup/BackupDialog.tsx": "the backup, which holds this list",
  "licences/LicenceDialog.tsx": "a licence",
  "local-ai/SubtitlesDialog.tsx": "subtitles of any film, not of a design",
  "photo/menus.tsx": "a photo",
  "publish/Messages.tsx": "messages from a website",
  "raw/SaveDialog.tsx": "a photo",
  "stock/music/MusicShelf.tsx": "a piece of music",
  "stock/packs/PackItems.tsx": "a licence",
  "stock/shelves.tsx": "a sound or model from the library",
};

const files = readdirSync(src, { recursive: true, encoding: "utf8" })
  .map((path) => path.replaceAll("\\", "/"))
  .filter((path) => /\.tsx?$/.test(path) && !/\.test\.|^(platform|exports)\//.test(path));
const saving = (pattern: RegExp) =>
  files.filter((path) => pattern.test(readFileSync(join(src, path), "utf8"))).sort();

it("notes what is made from a design, and nothing else by accident", () => {
  expect(saving(/\bfiles\s*\.save\(/)).toEqual(Object.keys(NOT_NOTED).sort());
  expect(saving(/\bsaveExport\(/)).toEqual(
    [
      "assets/HandOverDialog.tsx",
      "composition/film/caption-actions.ts",
      "composition/mesh/save.ts",
      "editor/drafting/DraftingEditor.tsx",
      "editor/drafting/DraftingSection.tsx",
      "editor/editorial/BulkExport.tsx",
      "editor/export/ExportDialog.tsx",
      "editor/languages/LanguagesPanel.tsx",
      "features/project-files.ts",
      "studios/chart/ChartPanel.tsx",
      "studios/pack/PackPanel.tsx",
      "studios/sprites/SpritesPanel.tsx",
    ].sort(),
  );
});
