import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The embedded Postgres outlives its Python parent when Playwright kills it on Windows. */
export default function teardown() {
  const script = fileURLToPath(new URL("business-backend.py", import.meta.url));
  const backend = fileURLToPath(new URL("../../../backend", import.meta.url));
  execFileSync("uv", ["run", "--no-sync", "--project", backend, "python", script, "--stop"], {
    stdio: "ignore",
  });
}
