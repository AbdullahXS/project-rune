import { describe, expect, it } from "vitest";
import { createApi } from "../api/client.ts";
import type { Member, Resource, Workspace } from "../api/endpoints.ts";
import { createEndpoints } from "../api/endpoints.ts";
import { deviceName } from "../features/account/device.ts";
import { qrPath } from "../features/account/QrCode.tsx";
import { sha256Hex } from "../platform/hash.ts";
import { createWebPlatform } from "../platform/web.ts";
import { createShareApi } from "../share/api.ts";
import { takeToken } from "../share/token.ts";
import {
  DEFAULT_PATTERN,
  fileName,
  folderPath,
  patternError,
  previewPath,
} from "./deliveries/naming.ts";
import { describeActivity } from "./home/activity.tsx";
import { isAssetKind, resourceToAsset } from "./library/as-asset.ts";
import { downloadName } from "./library/Detail.tsx";
import { possibleParents } from "./library/organise.tsx";
import { createUploadQueue, type SendResource } from "./library/uploads.ts";
import { registerSection, SECTIONS, sectionsFor } from "./nav.ts";
import {
  assignableRoles,
  canEditLibrary,
  canManageMember,
  editableWorkspaces,
} from "./permissions.ts";
import { mentionsIn } from "./production/JobPage.tsx";
import { parsePath } from "./route.ts";
import { MOVES, parsePeople } from "./work.ts";

const workspace = (id: string, level: Workspace["level"], archived = false): Workspace => ({
  id,
  level,
  name: id,
  client_id: null,
  restricted: false,
  created_at: "2026-01-01T00:00:00Z",
  archived_at: archived ? "2026-02-01T00:00:00Z" : null,
});

describe("routes and sections", () => {
  it("parses business paths", () => {
    expect(parsePath("")).toEqual({ view: "root" });
    expect(parsePath("new")).toEqual({ view: "new" });
    expect(parsePath("account/security")).toEqual({ view: "account", tab: "security" });
    expect(parsePath("notice/n1")).toEqual({ view: "notice", id: "n1" });
    expect(parsePath("o1/clients/c9")).toEqual({
      view: "org",
      orgId: "o1",
      section: "clients",
      id: "c9",
    });
    expect(parsePath("o1")).toMatchObject({ section: "home" });
  });

  it("shows a guest only what they may use", () => {
    expect(sectionsFor("guest").map((s) => s.id)).toEqual([
      "home",
      "production",
      "reviews",
      "projects",
      "resources",
      "deleted",
      "settings",
    ]);
    expect(sectionsFor("viewer").map((s) => s.id)).toContain("clients");
  });

  it("lets a later area register before Settings, once", () => {
    const before = SECTIONS.length;
    const section = {
      id: "partners",
      label: "Integrations",
      icon: SECTIONS[0]?.icon as (typeof SECTIONS)[number]["icon"],
      visible: () => true,
      Component: () => null,
    };
    registerSection(section);
    registerSection({ ...section, label: "Connected apps" });
    expect(SECTIONS.length).toBe(before + 1);
    expect(SECTIONS.at(-2)?.label).toBe("Connected apps");
    SECTIONS.splice(SECTIONS.length - 2, 1);
  });
});

describe("permissions", () => {
  it("never offers a role above your own", () => {
    expect(assignableRoles("manager")).toEqual(["manager", "creator", "viewer", "guest"]);
    expect(canManageMember("admin", "owner")).toBe(false);
    expect(canManageMember("admin", "creator")).toBe(true);
    expect(canManageMember("manager", "viewer")).toBe(false);
  });

  it("knows where someone may write", () => {
    const list = [workspace("a", "edit"), workspace("b", "view"), workspace("c", "edit", true)];
    expect(editableWorkspaces(list).map((w) => w.id)).toEqual(["a"]);
    expect(canEditLibrary("guest", null, list)).toBe(false);
    expect(canEditLibrary("guest", "a", list)).toBe(true);
    expect(canEditLibrary("viewer", null, list)).toBe(false);
    expect(canEditLibrary("creator", null, list)).toBe(true);
    expect(canEditLibrary("creator", "c", list)).toBe(false);
  });
});

describe("upload queue", () => {
  const file = (name: string, size = 3) => new File(["x".repeat(size)], name);

  it("sends two at a time, reports progress and errors per file, and retries", async () => {
    const release: ((ok: boolean) => void)[] = [];
    const send: SendResource = (_file, _fields, options) =>
      new Promise((resolve) => {
        options.onProgress?.(0.5);
        release.push((ok) =>
          resolve(
            ok
              ? { ok: true, data: { duplicate_of: ["r0"] } as never }
              : {
                  ok: false,
                  error: { kind: "http", status: 415, code: "unsupported_type", message: "" },
                },
          ),
        );
      });
    let uploaded = 0;
    const queue = createUploadQueue({ send, maxBytes: () => 10, onUploaded: () => uploaded++ });
    queue.add([file("a"), file("b"), file("c"), file("big", 11), file("none", 0)], {});
    expect(queue.items().map((u) => u.status)).toEqual([
      "sending",
      "sending",
      "waiting",
      "failed",
      "failed",
    ]);
    expect(queue.items()[0]?.progress).toBe(0.5);
    release[0]?.(true);
    release[1]?.(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(
      queue
        .items()
        .map((u) => u.status)
        .slice(0, 3),
    ).toEqual(["done", "failed", "sending"]);
    expect(queue.items()[0]?.duplicate).toBe(true);
    expect(queue.items()[1]?.message).toBe("That file type isn't allowed.");
    expect(uploaded).toBe(1);
    queue.retry(2);
    expect(queue.items()[1]?.status).toBe("sending");
    queue.clearFinished();
    expect(queue.items().map((u) => u.file.name)).toEqual(["b", "c"]);
  });

  it("cancels a transfer in flight", async () => {
    const send: SendResource = (_f, _x, options) =>
      new Promise((resolve) =>
        options.signal?.addEventListener("abort", () =>
          resolve({
            ok: false,
            error: { kind: "network", status: 0, code: "network", message: "" },
          }),
        ),
      );
    const queue = createUploadQueue({ send, maxBytes: () => undefined, onUploaded: () => {} });
    queue.add([file("a")], {});
    queue.cancel(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(queue.items()[0]?.status).toBe("cancelled");
  });
});

describe("library files", () => {
  const PIXELS = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const resource = async (over: Partial<Resource> = {}): Promise<Resource> => ({
    id: "r1",
    name: "Mark.png",
    mime: "image/png",
    kind: "image",
    sha256: await sha256Hex(PIXELS),
    seconds: null,
    width: 4,
    height: 2,
    bytes: PIXELS.length,
    license: "CC0",
    source_url: "https://example.org/mark",
    description: "",
    tags: [],
    folder_id: null,
    workspace_id: null,
    owner_id: null,
    has_thumbnail: true,
    created_at: "",
    updated_at: "",
    ...over,
  });
  const deps = () => {
    const endpoints = createEndpoints(createApi({ baseUrl: "http://api.test" }));
    // jsdom's Blob cannot be read back, so the download is stood in for at the endpoint.
    endpoints.resources.download = async () => ({
      ok: true,
      data: { arrayBuffer: async () => PIXELS.slice().buffer } as Blob,
    });
    const known: string[] = [];
    return {
      known,
      endpoints,
      platform: createWebPlatform(`asset-${Math.random()}`),
      knowFile: (tenant: string, sha: string) => void known.push(`${tenant}:${sha}`),
    };
  };

  it("brings a file into the local store as a credited asset", async () => {
    const d = deps();
    const r = await resourceToAsset(await resource(), "o1", d);
    if (!r.ok) throw new Error(r.message);
    expect(r.asset).toMatchObject({
      kind: "image",
      origin: "library",
      name: "Mark",
      storage: { width: 4, height: 2, mime: "image/png" },
      credit: { license: "CC0", sourceUrl: "https://example.org/mark" },
    });
    const sha = (await resource()).sha256;
    expect(await d.platform.blobs.has(sha)).toBe(true);
    expect(d.known).toEqual([`o1:${sha}`]);
  });

  it("rejects bytes that do not match the checksum, and kinds it cannot hold", async () => {
    const d = deps();
    const bad = await resourceToAsset(await resource({ sha256: "0".repeat(64) }), "o1", d);
    expect(bad.ok).toBe(false);
    expect(isAssetKind(await resource({ mime: "image/svg+xml" }))).toBe(true);
    expect(isAssetKind(await resource({ mime: "application/pdf" }))).toBe(false);
  });

  it("names downloads and keeps folders from moving into themselves", async () => {
    expect(downloadName(await resource({ name: "Mark" }))).toBe("Mark.png");
    expect(downloadName(await resource())).toBe("Mark.png");
    const folder = (id: string, parent_id: string | null) => ({
      id,
      parent_id,
      name: id,
      workspace_id: null,
      created_at: "",
    });
    const all = [folder("a", null), folder("b", "a"), folder("c", "b"), folder("d", null)];
    expect(possibleParents(all, all[0] as (typeof all)[number]).map((f) => f.id)).toEqual(["d"]);
  });
});

describe("small things", () => {
  it("words activity, including verbs it has not met", () => {
    const base = { id: "1", actor_id: null, object_id: "x", object_type: "x", workspace_id: null };
    expect(
      describeActivity({
        ...base,
        verb: "project.created",
        meta: { name: "Site" },
        created_at: "",
      }),
    ).toEqual({ verb: "created a project", subject: "Site" });
    expect(describeActivity({ ...base, verb: "job.closed", meta: {}, created_at: "" }).verb).toBe(
      "job closed",
    );
  });

  it("names devices and draws the QR code locally", () => {
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/130 Safari/537")).toBe(
      "Chrome on Windows",
    );
    expect(deviceName(null)).toBe("Unknown device");
    const { size, path } = qrPath("otpauth://totp/Rune:a@b.co?secret=JBSWY3DPEHPK3PXP");
    expect(size).toBeGreaterThan(20);
    expect(path.startsWith("M")).toBe(true);
  });
});

describe("production rules", () => {
  it("offers only the moves the server allows", () => {
    expect(MOVES.backlog).toEqual(["in_production", "cancelled"]);
    expect(MOVES.delivered).toEqual(["in_production"]);
  });

  it("reads recipient lines and reports the bad ones", () => {
    expect(parsePeople("Sam Rivera <sam@x.co>\nlee@y.io, nonsense")).toEqual({
      people: [
        { name: "Sam Rivera", email: "sam@x.co" },
        { name: "lee", email: "lee@y.io" },
      ],
      bad: ["nonsense"],
    });
  });

  it("previews file names the way the server builds them", () => {
    const values = { client: "Harbor", project: "Spring", name: "Story", n: "1" };
    // No size: the size placeholder disappears with its separator.
    expect(previewPath("{format}", DEFAULT_PATTERN, { ...values, format: "png" }, "png")).toBe(
      "png/Harbor_Spring_Story_v1.png",
    );
    expect(
      fileName(
        "{name}_{width}x{height}.{ext}",
        { name: "a/b:c", width: "10", height: "20" },
        "svg",
      ),
    ).toBe("a-b-c_10x20.svg");
    expect(folderPath("../{client}/con", { client: "A" })).toBe("A/_con");
    expect(patternError("{nope}")).not.toBeNull();
    expect(patternError("{name}.{ext}")).toBeNull();
  });

  it("finds mentions by the inserted names", () => {
    const member = (user_id: string, display_name: string) =>
      ({ user_id, display_name, email: `${user_id}@x.co` }) as Member;
    expect(mentionsIn("@Ada please look", [member("a", "Ada"), member("b", "Bo")])).toEqual(["a"]);
  });

  it("takes the share token out of the address bar and keeps it for the tab", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    let address = "";
    const history = {
      replaceState: (_: unknown, __: string, url?: string | URL | null) => {
        address = String(url);
      },
    };
    const at = (hash: string) => ({ hash, pathname: "/", search: "" });
    expect(takeToken(at("#/share?token=secret"), history, storage)).toBe("secret");
    expect(address).toBe("/#/share");
    expect(takeToken(at("#/share"), history, storage)).toBe("secret");
  });

  it("sends the portal's requests without cookies or referrer, with the passcode once set", async () => {
    const seen: RequestInit[] = [];
    const share = createShareApi("/api", "tok/en", (async (url: string, init: RequestInit) => {
      seen.push(init);
      expect(url).toBe("/api/share/tok%2Fen");
      return new Response(JSON.stringify({ error: { code: "passcode_required" } }), {
        status: 401,
      });
    }) as unknown as typeof fetch);
    expect(await share.describe()).toEqual({ ok: false, status: 401, code: "passcode_required" });
    share.setPasscode("1234");
    await share.describe();
    expect(seen[0]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
    expect(seen[1]?.headers).toEqual({ "X-Share-Passcode": "1234" });
  });
});
