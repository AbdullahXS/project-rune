/**
 * The guide and the news name everything Rune can do. Where nobody runs a server (ADR-0060) they
 * leave out what needs one, so nothing is described that cannot be found.
 */
import { localBase } from "../api/local.ts";
import { offersServer } from "../api/server.ts";

/** Sections of the guide about working through a server, with everything under them. */
const SECTIONS = [
  "Work in a team",
  "Business hub",
  "Production desk",
  "Library",
  "Review and client links",
  "Deliveries",
  "Extensions",
  "Cloud copies",
];

/** The same in the middle of other sections. */
const LINES: readonly (readonly [found: RegExp, instead: string])[] = [
  [/ It can also look after the client work around them\./, ""],
  // From this paragraph to the end of the commands under it.
  [/^The editor works on its own\. Accounts,.*\n+```[\s\S]*?\n```\n/m, ""],
  [/ If you are signed in, it may also have \*\*Upload\*\*\./, ""],
  [/ \*\*Organisations\*\*,/, ""],
  [/^- The account button signs you in\.\n/m, ""],
  [/^This is not the same as the workspaces of an organisation.*\n/m, ""],
  [/ makes the preview and the published site begin there/, " makes the preview begin there"],
  [/ is exported and published with /, " is exported with "],
  [/^If the project is in the cloud, .*\n/m, ""],
  [/^\*\*Request review says .*\n/m, ""],
  [/^\*\*Offline or cloud projects .*\n/m, ""],
];

/** What stands in their place in the Windows app, which needs no server for this. */
const ON_THIS_COMPUTER = `## Workspace on this computer

Rune can also look after the work around your designs. On the start page, press **On this computer**, then **Open**, and give the workspace a name. There is no password, and only this computer can open it.

- **Production**: requests and jobs, with checklists and due dates.
- **Reviews**: note what was approved, and in which version.
- **Deliveries**: collect the final files, mark them as sent, and download them in one file to hand over.
- **Resources**: pictures, vectors, fonts and documents for all your projects.
- **Clients**: who the work is for.

To take a design into it, open the workspace and choose **Projects**, then **Add from this device**.

`;

/** The guide without what needs a server. `local`: this app has a workspace of its own. */
export function withoutServer(guide: string, local: boolean): string {
  const kept: string[] = [];
  /** Level of the heading whose section is left out, or 0. */
  let skipped = 0;
  for (const line of guide.split(/\r?\n/)) {
    const [, marks = "", title = ""] = /^(#{1,3}) (.+)$/.exec(line) ?? [];
    if (marks && (!skipped || marks.length <= skipped)) {
      skipped = SECTIONS.includes(title) ? marks.length : 0;
      if (local && title === "Business hub") kept.push(ON_THIS_COMPUTER);
    }
    if (!skipped) kept.push(line);
  }
  return LINES.reduce((text, [found, instead]) => text.replace(found, instead), kept.join("\n"));
}

/** The guide as far as it is true for this app. */
export const guideFor = (guide: string): string =>
  offersServer() ? guide : withoutServer(guide, localBase() !== null);
