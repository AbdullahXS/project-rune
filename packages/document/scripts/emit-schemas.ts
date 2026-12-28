import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { generatedSchemas } from "../src/json-schema.ts";

const backend = fileURLToPath(new URL("../../../backend/app/contracts/", import.meta.url));
const outDir = fileURLToPath(new URL("../schemas/", import.meta.url));
for (const [file, schema] of Object.entries(generatedSchemas())) {
  writeFileSync(`${outDir}${file}`, `${JSON.stringify(schema, null, 2)}\n`);
  console.log(`wrote schemas/${file}`);
  // The backend checks projects against its own copy.
  if (existsSync(`${backend}${file}`)) copyFileSync(`${outDir}${file}`, `${backend}${file}`);
}
