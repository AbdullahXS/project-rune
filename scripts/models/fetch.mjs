/**
 * Collects the files of all models into one folder, ready to be put into a release:
 *
 *   node scripts/models/fetch.mjs <folder>
 *
 * Each file comes from its makers' page named in packages/local-ai/src/models.ts and is kept only
 * if its hash is the one written there. Files that are already right are not fetched again.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MODELS } from "../../packages/local-ai/src/models.ts";

/** The licences ask that their text goes along with the weights. */
const LICENCES = {
  people: "ZHKKKe/MODNet/master/LICENSE",
  anything: "ZhengPeng7/BiRefNet/main/LICENSE",
  click: "czg1225/SlimSAM/master/LICENSE",
  enlarge: "xinntao/Real-ESRGAN/master/LICENSE",
  speech: "openai/whisper/main/LICENSE",
};
const VOICE = "snakers4/silero-vad/master/LICENSE";
const agent = { headers: { "user-agent": "rune-models/1.0" } };

const folder = resolve(process.argv[2] ?? "models");
mkdirSync(folder, { recursive: true });

const right = (path, file) => {
  try {
    if (statSync(path).size !== file.bytes) return false;
  } catch {
    return false;
  }
  return createHash("sha256").update(readFileSync(path)).digest("hex") === file.sha256;
};

let wrong = 0;
for (const model of MODELS) {
  for (const file of model.files) {
    const path = join(folder, file.name);
    if (right(path, file)) {
      console.log("have ", file.name);
      continue;
    }
    const part = `${path}.part`;
    const reply = await fetch(file.origin, agent);
    if (!reply.ok) {
      console.error("FAIL ", file.name, reply.status);
      wrong++;
      continue;
    }
    writeFileSync(part, new Uint8Array(await reply.arrayBuffer()));
    if (file.origin.endsWith(".pth")) {
      // The converter checks the hash of this file itself, before it opens it.
      const raw = join(folder, `${basename(file.origin)}.part`);
      renameSync(part, raw);
      const script = fileURLToPath(new URL("./realesr-to-onnx.py", import.meta.url));
      spawnSync("python", ["-I", script, raw, part], { stdio: "inherit" });
      unlinkSync(raw);
    }
    if (right(part, file)) {
      renameSync(part, path);
      console.log("ready", file.name);
    } else {
      console.error("WRONG", file.name);
      wrong++;
    }
  }
}

let texts = "The AI models Rune can use, and their licences.\n";
const text = async (path) => {
  const reply = await fetch(`https://raw.githubusercontent.com/${path}`, agent);
  if (!reply.ok) throw new Error(`${path}: ${reply.status}`);
  return `\n${await reply.text()}`;
};
for (const model of MODELS) {
  const names = model.files.map((f) => f.name).join(", ");
  texts += `\n${"=".repeat(80)}\n${names}\n${model.credit}\n${model.source}\n`;
  if (model.id === "enlarge") texts += "Converted to ONNX for Rune; the weights are unchanged.\n";
  texts += await text(LICENCES[model.id]);
  if (model.id === "speech") texts += await text(VOICE);
}
writeFileSync(join(folder, "model-licences.txt"), texts);

process.exitCode = wrong ? 1 : 0;
