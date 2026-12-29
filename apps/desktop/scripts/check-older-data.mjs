/**
 * Work made with an older version, opened by the newer one: installs the released older version, lets its
 * own service make a client, a project, a job, a review and a delivery, puts the small update on it as
 * Rune does, and looks whether the service of the newer version still has all of it.
 *
 *   node scripts/check-older-data.mjs --from <older setup.exe> [--to <newer setup.exe>]
 *
 * Uses folders of its own (option /N): an installed Rune and its workspace are left alone.
 */
import { execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { watchOwnFolders } from "./own-folders.mjs";
import { readPackage } from "./setup-format.mjs";

watchOwnFolders();

const desktop = fileURLToPath(new URL("../", import.meta.url));
const option = (name) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? resolve(process.argv[at + 1]) : undefined;
};
const bundle = join(desktop, "src-tauri/target/release/bundle/setup");
const from = option("--from");
const to =
  option("--to") ??
  join(
    bundle,
    readdirSync(bundle).find((f) => /\d_x64-setup\.exe$/.test(f)),
  );
if (!from) throw new Error("--from <older setup.exe>");
const [older, newer] = [from, to].map((file) => {
  const setup = readPackage(file);
  setup.close();
  return setup.version;
});
if (older === newer) {
  // A released version whose installer is built again: nobody updates from it to itself.
  console.log(`both are ${newer}, so there is no older work to open`);
  process.exit(0);
}

const work = join(desktop, "../../.tmp/older data check");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const home = join(work, "Rune");
// PostgreSQL gives up the rights of an administrator, so this must be a folder open to everybody here.
const kept = mkdtempSync(join(tmpdir(), "rune-older-"));
const data = join(kept, "service");
const install = (file) =>
  execFileSync(file, ["/S", "/N", `/D=${home}`], { windowsVerbatimArguments: true, stdio: "pipe" });

const freePort = () =>
  new Promise((ok) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => ok(port));
    });
  });

/** Runs the installed service as the app does (src-tauri/src/service.rs), signed in as its owner. */
async function withService(name, does) {
  const port = await freePort();
  const log = join(work, `${name}.log`);
  const errors = openSync(log, "w");
  const started = Date.now();
  const service = spawn(
    join(home, "service/python/python.exe"),
    ["-X", "utf8", "-m", "app.local", data, String(port)],
    { cwd: join(home, "service"), stdio: ["pipe", "pipe", errors], windowsHide: true },
  );
  closeSync(errors);
  const gone = new Promise((ok) => service.once("exit", ok));
  try {
    const line = await Promise.race([
      new Promise((ok) => service.stdout.once("data", (said) => ok(String(said)))),
      gone.then(() => null),
    ]);
    if (!line) throw new Error(`${name} did not start:\n${readFileSync(log, "utf8").slice(-3000)}`);
    console.log(`${name} answers after ${((Date.now() - started) / 1000).toFixed(1)} s`);
    let token = "";
    const call = async (method, path, body) => {
      const form = body instanceof FormData;
      const answer = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers: {
          "X-Rune-CSRF": "1",
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(body && !form && { "Content-Type": "application/json" }),
        },
        body: body && !form ? JSON.stringify(body) : body,
      });
      const text = await answer.text();
      if (!answer.ok) throw new Error(`${name}: ${method} ${path}: ${answer.status} ${text}`);
      return text ? JSON.parse(text) : {};
    };
    const owner = JSON.parse(line);
    if (name === "older") await call("POST", "/auth/register", owner);
    token = (await call("POST", "/auth/login", { ...owner, client: "desktop" })).access_token;
    return await does(call);
  } finally {
    service.stdin.end();
    await gone;
  }
}

const PAGE = "The page we made";
/** The smallest picture. */
const DOT =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const rows = (answer) => (Array.isArray(answer) ? answer : answer.items);
/** What somebody would look for after the update. */
async function seen(call, org, project) {
  const lists = {};
  for (const [name, field] of [
    ["clients", "name"],
    ["jobs", "title"],
    ["reviews", "title"],
    ["deliveries", "title"],
  ])
    lists[name] = rows(await call("GET", `/orgs/${org}/${name}`)).map((row) => row[field]);
  const { document } = await call("GET", `/projects/${project}`);
  const pages = Object.values(document.pages).map((page) => page.name);
  return JSON.stringify({ ...lists, pages });
}

try {
  console.log(
    execFileSync(process.execPath, [join(desktop, "scripts/make-update.mjs"), from, to, work], {
      encoding: "utf8",
    }).trim(),
  );
  const update = join(
    work,
    readdirSync(work).find((f) => f.includes("update-from")),
  );
  install(from);
  const { org, project, before } = await withService("older", async (call) => {
    const org = (await call("POST", "/orgs", { name: "Northwind", kind: "agency" })).id;
    const at = `/orgs/${org}`;
    const client = (await call("POST", `${at}/clients`, { name: "Müller & Co" })).id;
    const place = { name: "Spring", client_id: client };
    const workspace = (await call("POST", `${at}/workspaces`, place)).id;
    const project = await call("POST", `${at}/projects`, { name: "Site", workspace_id: workspace });
    const { revision, document } = await call("GET", `/projects/${project.id}`);
    Object.values(document.pages)[0].name = PAGE;
    await call("PUT", `/projects/${project.id}/document`, { base_revision: revision, document });
    await call("POST", `${at}/jobs`, { workspace_id: workspace, title: "Banner set" });
    await call("POST", `${at}/reviews`, { project_id: project.id, title: "Proof" });
    const delivery = { workspace_id: workspace, title: "Final files" };
    const { id } = await call("POST", `${at}/deliveries`, delivery);
    const file = new FormData();
    file.set("file", new Blob([Buffer.from(DOT, "base64")], { type: "image/png" }), "dot.png");
    file.set("name", "Dot");
    file.set("project_id", project.id);
    await call("POST", `${at}/deliveries/${id}/items`, file);
    return { org, project: project.id, before: await seen(call, org, project.id) };
  });
  if (!before.includes(PAGE)) throw new Error(`The older version did not keep it: ${before}`);

  install(update);
  // The second start finds nothing left to change in the database.
  for (const name of ["newer", "newer again"]) {
    const after = await withService(name, (call) => seen(call, org, project));
    if (after !== before) throw new Error(`Before: ${before}\nNow: ${after}`);
  }
  console.log(`still there: ${before}\nPASSED`);
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
} catch (error) {
  console.error("FAILED:", error.message);
  process.exitCode = 1;
} finally {
  rmSync(kept, { recursive: true, force: true, maxRetries: 10 });
}
