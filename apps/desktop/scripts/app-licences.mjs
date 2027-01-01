/**
 * Puts the licences of the Rust packages into the built Studio, where About shows them: an app on a
 * phone or a Mac has no folder that people look into. `node scripts/app-licences.mjs <system>`, after
 * the Studio is built.
 */
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { rust } from "./licences.mjs";

const root = resolve(import.meta.dirname, "../../..");
const { count, text } = rust(root, process.argv[2]);
if (count < 100) throw new Error(`Only ${count} Rust packages: something is wrong with the list`);
writeFileSync(join(root, "apps/studio/dist/licenses-app.txt"), text);
console.log(`licences: ${count} Rust packages for ${process.argv[2]}`);
