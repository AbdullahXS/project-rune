/**
 * Films of a review in the built Windows app: they play while they load, and only from the server the
 * person signs in to. Two small servers of this script play the person's own and a stranger's.
 *
 *   pnpm --filter @rune/desktop build:check
 *   pnpm --filter @rune/desktop check:films --exe <copy>/rune.exe --id dev.rune.check
 *
 * The film is made by the app itself while it runs: a minute of noise, so that it is really large.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { createApp, data, exe, expect, root } from "./app-window.mjs";

if (existsSync(data)) throw new Error(`${data} is there already. Use a copy with data of its own.`);
const work = join(root, ".tmp/films-check");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

let film = Buffer.alloc(0);
/** As backend/app/api/routes/play.py: parts of 4 MB at most, here about 20 MB in a second. */
const PART = 4 * 1024 * 1024;
const PACE = 20_000_000;
function serve(port) {
  const state = { asked: [], sent: 0 };
  const server = createServer(async (request, response) => {
    response.setHeader("Access-Control-Allow-Origin", request.headers.origin ?? "*");
    response.setHeader("Access-Control-Allow-Headers", "*");
    response.setHeader("Access-Control-Allow-Methods", "*");
    if (request.method === "OPTIONS") return response.writeHead(204).end();
    const { pathname } = new URL(request.url, "http://here");
    if (pathname === "/health") {
      response.setHeader("Content-Type", "application/json");
      return response.end('{"status":"ok"}');
    }
    if (!pathname.endsWith("/film")) return response.writeHead(404).end();
    if (request.method === "PUT") {
      const parts = [];
      for await (const part of request) parts.push(part);
      film = Buffer.concat(parts);
      return response.writeHead(204).end();
    }
    state.asked.push(pathname);
    const from = Number(/bytes=(\d+)-/.exec(request.headers.range ?? "")?.[1] ?? 0);
    const part = film.subarray(from, from + PART);
    response.writeHead(206, {
      "Content-Type": "video/webm",
      "Accept-Ranges": "bytes",
      "Content-Length": part.length,
      "Content-Range": `bytes ${from}-${from + part.length - 1}/${film.length}`,
    });
    for (let at = 0; at < part.length && !response.destroyed; at += 262_144) {
      const piece = part.subarray(at, at + 262_144);
      response.write(piece);
      state.sent += piece.length;
      await new Promise((next) => setTimeout(next, (piece.length / PACE) * 1000));
    }
    response.end();
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok({ state, server, port })));
}
const own = await serve(9341);
const other = await serve(9342);
const address = (of, path = "/play/film") => `http://127.0.0.1:${of.port}${path}`;

const app = createApp(exe, work);
let current = await app.open();
let page = current.page;
page.on("dialog", (d) => d.accept().catch(() => {}));

/** Private memory of the app and everything it started, in MB. */
const memory = () =>
  Number(
    execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, ExecutablePath
         $ids = @(($all | Where-Object ExecutablePath -eq $env:RUNE_EXE).ProcessId)
         do { $n = $ids.Count; $ids = @($ids + ($all | Where-Object { $ids -contains $_.ParentProcessId }).ProcessId | Select-Object -Unique) } while ($ids.Count -gt $n)
         [long]((Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB); exit 0`,
      ],
      { env: { ...process.env, RUNE_EXE: exe }, encoding: "utf8" },
    ),
  );
async function highest(during) {
  const before = memory();
  let most = before;
  let going = true;
  const watch = (async () => {
    while (going) {
      most = Math.max(most, memory());
      await new Promise((next) => setTimeout(next, 200));
    }
  })();
  const result = await during();
  going = false;
  await watch;
  return { result, more: most - before };
}

/** Plays it in the app's own page, under the app's own policy. */
const play = (url, whole = false) =>
  page.evaluate(
    async ([url, whole]) => {
      const refused = [];
      const heard = (e) => refused.push(e.effectiveDirective);
      document.addEventListener("securitypolicyviolation", heard);
      const started = performance.now();
      const video = document.createElement("video");
      video.muted = true;
      document.body.append(video);
      const shown = new Promise((ok) => {
        video.addEventListener("error", () => ok(false), { once: true });
        video.requestVideoFrameCallback(() => ok(true));
        setTimeout(() => ok(false), 120_000);
      });
      video.src = whole ? URL.createObjectURL(await (await fetch(url)).blob()) : url;
      video.play().catch(() => {});
      const ok = await shown;
      const seconds = (performance.now() - started) / 1000;
      window.__sent = seconds;
      // It has to go on, not only show its first picture.
      const from = video.currentTime;
      await new Promise((next) => setTimeout(next, ok ? 3000 : 300));
      const went = video.currentTime - from;
      video.removeAttribute("src");
      video.load();
      video.remove();
      document.removeEventListener("securitypolicyviolation", heard);
      return { ok, seconds, went, refused };
    },
    [url, whole],
  );

const faults = [];
async function part(name, does) {
  try {
    console.log(`${name}: ${(await does()) ?? "yes"}`);
  } catch (error) {
    faults.push(name);
    console.log(
      `::error title=${name}::${String(error.message).split("\n").slice(0, 6).join(" ")}`,
    );
    await page.screenshot({ path: join(work, `failed-${faults.length}.png`) }).catch(() => {});
  }
}
const need = (what, message) => {
  if (!what) throw new Error(message);
};
/** Chooses a server as a person does. The page loads again by itself. */
async function choose(of) {
  await page.evaluate(() => {
    location.hash = "#/";
  });
  // The app speaks of servers only where one is in use (ADR-0060), so it knows this one already.
  const again = page.waitForEvent("load");
  await page.evaluate((address) => {
    if (!localStorage.getItem("rune.server")) localStorage.setItem("rune.server", address);
    location.reload();
  }, `http://127.0.0.1:${of.port}`);
  await again;
  await page.getByRole("button", { name: "Sign in" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Change server" }).click();
  await dialog.getByRole("textbox", { name: "Server address" }).fill(`http://127.0.0.1:${of.port}`);
  const connected = page.waitForEvent("load");
  await dialog.getByRole("button", { name: "Connect" }).click();
  await connected;
  await expect(page.locator("#root")).not.toBeEmpty();
}

try {
  await part("A film of a minute is made", async () => {
    const size = await page.evaluate(
      async (to) => {
        const canvas = document.createElement("canvas");
        canvas.width = 1280;
        canvas.height = 720;
        const g = canvas.getContext("2d");
        const noise = Array.from({ length: 8 }, () => {
          const picture = g.createImageData(1280, 720);
          const bytes = new Uint32Array(picture.data.buffer);
          for (let i = 0; i < bytes.length; i++) bytes[i] = (Math.random() * 0xffffff) | 0xff000000;
          return picture;
        });
        const recorder = new MediaRecorder(canvas.captureStream(30), {
          mimeType: "video/webm;codecs=vp8",
          videoBitsPerSecond: 60_000_000,
        });
        const parts = [];
        recorder.ondataavailable = (e) => parts.push(e.data);
        const done = new Promise((ok) => (recorder.onstop = ok));
        recorder.start(1000);
        const started = performance.now();
        let n = 0;
        while (performance.now() - started < 60_000) {
          g.putImageData(noise[n++ % 8], (n * 37) % 64, (n * 53) % 64);
          await new Promise((next) => setTimeout(next, 33));
        }
        recorder.stop();
        await done;
        const film = new Blob(parts);
        await fetch(to, { method: "PUT", body: film });
        return film.size;
      },
      address(own, "/film"),
    );
    need(film.length === size, "The film did not arrive");
    // The page would load a film above 100 MB in no other way.
    need(size > 100 * 1024 * 1024, `Only ${Math.round(size / 1e6)} MB`);
    return `${Math.round(size / 1e6)} MB`;
  });

  await part("Before a server is chosen none may play", async () => {
    const seen = await play(address(own));
    need(!seen.ok && seen.refused.includes("media-src"), JSON.stringify(seen));
    need(own.state.asked.length === 0, "The server was asked all the same");
  });

  await part("It plays before it has arrived", async () => {
    await choose(own);
    own.state.sent = 0;
    const { result, more } = await highest(() => play(address(own)));
    need(result.ok && result.went > 1, JSON.stringify(result));
    need(own.state.sent < film.length / 2, `${own.state.sent} of ${film.length} bytes were sent`);
    return `first picture after ${result.seconds.toFixed(1)} s, ${Math.round(own.state.sent / 1e6)} of ${Math.round(film.length / 1e6)} MB sent by the end, ${more} MB more memory at the highest`;
  });

  await part("For comparison, loaded whole", async () => {
    const { result, more } = await highest(() => play(address(own), true));
    need(result.ok, JSON.stringify(result));
    return `first picture after ${result.seconds.toFixed(1)} s, ${more} MB more memory at the highest`;
  });

  await part("Not from a stranger, and not from another place of the same server", async () => {
    for (const url of [address(other), address(own, "/elsewhere/film")]) {
      const asked = own.state.asked.filter((p) => p !== "/play/film").length;
      const seen = await play(url);
      need(!seen.ok && seen.refused.includes("media-src"), `${url}: ${JSON.stringify(seen)}`);
      need(other.state.asked.length === 0, "The stranger learned of it");
      need(
        own.state.asked.filter((p) => p !== "/play/film").length === asked,
        "The other place was asked",
      );
    }
  });

  await part("It still plays after Rune was closed", async () => {
    await current.closeWindow();
    current = await app.open();
    page = current.page;
    need((await play(address(own))).ok, "It did not play");
  });

  await part("Another server takes the place of the first", async () => {
    await choose(other);
    need((await play(address(other))).ok, "The new one does not play");
    const old = await play(address(own));
    need(!old.ok && old.refused.includes("media-src"), "The old one still plays");
  });

  if (faults.length) throw new Error(faults.join(", "));
  console.log("PASSED");
} catch (error) {
  console.error("FAILED:", error.message);
  process.exitCode = 1;
} finally {
  await current.close();
  own.server.close();
  other.server.close();
  own.server.closeAllConnections();
  other.server.closeAllConnections();
  // Only what this run made: it did not exist when it started.
  rmSync(data, { recursive: true, force: true, maxRetries: 10 });
}
