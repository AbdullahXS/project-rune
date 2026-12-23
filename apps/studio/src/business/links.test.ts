import { afterEach, describe, expect, it, vi } from "vitest";
import { siteUrl, visit } from "../api/server.ts";
import { shareUrl } from "./parts.tsx";
import { invitationLink } from "./team/Invitations.tsx";

const tauri = vi.hoisted(() => ({ on: false, invoke: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => tauri.on, invoke: tauri.invoke }));

afterEach(() => {
  tauri.on = false;
  localStorage.clear();
});

describe("links for other people", () => {
  it("start at this page in the browser", () => {
    expect(siteUrl("https://ignored.example")).toBe(`${window.location.origin}/`);
  });

  it("start at the server's site in the Windows app", () => {
    tauri.on = true;
    const site = siteUrl("https://studio.example.com");
    expect(shareUrl(site, "a/b")).toBe("https://studio.example.com/#/share?token=a%2Fb");
    expect(invitationLink(site, "t")).toBe("https://studio.example.com/#/invite?token=t");
  });

  it("fall back to the chosen server until it has named its site", () => {
    tauri.on = true;
    localStorage.setItem("rune.server", "https://studio.example.com/api");
    expect(siteUrl()).toBe("https://studio.example.com/");
  });

  it("other sites open outside the Windows app", async () => {
    tauri.on = true;
    await visit("https://pay.example.com/x");
    expect(tauri.invoke).toHaveBeenCalledWith("plugin:opener|open_url", {
      url: "https://pay.example.com/x",
    });
  });
});
