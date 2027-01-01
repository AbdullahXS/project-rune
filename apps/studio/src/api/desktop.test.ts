import { describe, expect, it, vi } from "vitest";
import { createDesktopTokens } from "./desktop-tokens.ts";
import { findApi, parseServer } from "./server.ts";

function credentialStore(initial: string | null = null) {
  let value = initial;
  const call = vi.fn(async (command: string, args: Record<string, unknown>) => {
    await new Promise((r) => setTimeout(r, command === "secret_delete" ? 5 : 1));
    if (command === "secret_get") return value;
    value = command === "secret_set" ? (args.value as string) : null;
    return null;
  });
  return { call, read: () => value };
}

describe("desktop tokens", () => {
  it("resumes from the stored refresh token and keeps the access token out of the store", async () => {
    const store = credentialStore("r0");
    const tokens = createDesktopTokens(store.call);
    expect(await tokens.headers("GET")).toEqual({});
    expect(await tokens.refreshBody()).toEqual({ client: "desktop", refresh_token: "r0" });
    await tokens.accept({ access_token: "a1", refresh_token: "r1" });
    expect(await tokens.headers("POST")).toEqual({ authorization: "Bearer a1" });
    expect(store.read()).toBe("r1");
    expect(JSON.stringify(store.call.mock.calls)).not.toContain("a1");
  });

  it("does not lose a new sign-in to an earlier sign-out", async () => {
    const store = credentialStore("r0");
    const tokens = createDesktopTokens(store.call);
    void tokens.clear();
    await tokens.accept({ access_token: "a2", refresh_token: "r2" });
    expect(store.read()).toBe("r2");
    await tokens.clear();
    expect(store.read()).toBeNull();
    expect(await tokens.headers("GET")).toEqual({});
    expect(await tokens.refreshBody()).toEqual({ client: "desktop" });
  });

  it("uses the token another window has renewed, and notices when that one signed out", async () => {
    const store = credentialStore("r0");
    const [one, two] = [createDesktopTokens(store.call), createDesktopTokens(store.call)];
    await two.refreshBody();
    await one.accept({ access_token: "a1", refresh_token: "r1" });
    expect(await two.refreshBody()).toEqual({ client: "desktop", refresh_token: "r1" });
    await one.clear();
    expect(await two.refreshBody()).toEqual({ client: "desktop" });
  });

  it("stays signed in for this run when the credential store fails", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const tokens = createDesktopTokens(async () => Promise.reject(new Error("locked")));
    await tokens.accept({ access_token: "a", refresh_token: "r" });
    expect(await tokens.headers("GET")).toEqual({ authorization: "Bearer a" });
    expect(await tokens.refreshBody()).toEqual({ client: "desktop", refresh_token: "r" });
    await tokens.clear();
    expect(await tokens.refreshBody()).toEqual({ client: "desktop" });
    quiet.mockRestore();
  });
});

describe("server address", () => {
  it("accepts HTTPS and this computer only", () => {
    expect(parseServer("studio.example.com/")).toBe("https://studio.example.com");
    expect(parseServer("http://localhost:8000")).toBe("http://localhost:8000");
    for (const bad of [
      "",
      "http://studio.example.com",
      "javascript:alert(1)",
      "https://me:pw@example.com",
      "http://localhost.example.com",
    ])
      expect(parseServer(bad), bad).toBeNull();
  });

  it("finds the API under the site or at the address itself", async () => {
    const at = (base: string) =>
      (async (url: string) =>
        url === `${base}/health`
          ? Response.json({ status: "ok" })
          : new Response("<html>", { status: 200 })) as unknown as typeof fetch;
    expect(await findApi("https://a.test", at("https://a.test/api"))).toBe("https://a.test/api");
    expect(await findApi("https://a.test", at("https://a.test"))).toBe("https://a.test");
    expect(await findApi("https://a.test", at("https://other.test"))).toBeNull();
  });
});
