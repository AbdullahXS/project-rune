import { describe, expect, it } from "vitest";
import { classify, createErrorLog, isNoise, redact, withRetry } from "../src/errors.ts";

const named = (name: string, message = "") => Object.assign(new Error(message), { name });

describe("classify", () => {
  it.each([
    [named("QuotaExceededError"), "storage-full"],
    // From the app around the page, which says only a sentence.
    ["There is not enough free space on this device to store this file.", "storage-full"],
    [new TypeError("Failed to fetch dynamically imported module: http://x/a.js"), "outdated-app"],
    [new TypeError("Failed to fetch"), "offline"],
    [named("InvalidStateError", "The database connection is closing"), "storage-unavailable"],
    [new RangeError("Array buffer allocation failed"), "out-of-memory"],
    [named("NotSupportedError"), "unsupported"],
    [new Error("Error creating WebGL context."), "no-graphics"],
    ["a plain string", "unknown"],
    [null, "unknown"],
    [undefined, "unknown"],
  ])("%s is %s", (error, code) => {
    expect(classify(error).code).toBe(code);
  });

  it("ignores reports nobody can act on", () => {
    expect(
      isNoise(new Error("ResizeObserver loop completed with undelivered notifications.")),
    ).toBe(true);
    expect(isNoise(named("AbortError"))).toBe(true);
    expect(isNoise(new Error("boom"))).toBe(false);
  });
});

describe("redact", () => {
  it.each([
    ['Cannot read "Harbor Coffee spring launch"', "Harbor"],
    ["mail to sam.lee@example.com failed", "sam.lee"],
    ["Authorization: Bearer abc.def-123", "abc.def"],
    ["open C:\\Users\\sam\\Designs\\secret.rune", "sam"],
    ["open /home/sam/secret.rune", "sam"],
    ["GET https://api.example.com/share?token=s3cret", "s3cret"],
    ["at f (http://localhost:5173/src/app.ts?t=99:10:5)", "localhost"],
    ["data:image/png;base64,iVBORw0KGgo", "iVBOR"],
    [`key ${"rk"}_live_0123456789abcdefghijklmnop`, "0123456789"],
  ])("%s", (text, secret) => {
    expect(redact(text)).not.toContain(secret);
  });

  it("keeps what a developer needs", () => {
    expect(redact("at render (http://localhost:5173/src/Canvas.tsx?t=9:10:5)")).toContain(
      "Canvas.tsx",
    );
    expect(redact("x is not a function")).toBe("x is not a function");
  });

  it("stays fast on hostile input", () => {
    const start = performance.now();
    redact(`${'"'.repeat(50_000)}${"a@".repeat(50_000)}`);
    expect(performance.now() - start).toBeLessThan(200);
  });
});

describe("error log", () => {
  const memory = (text: string | null = null) => {
    const box = { text };
    return {
      box,
      read: () => box.text,
      write: (t: string) => {
        box.text = t;
      },
    };
  };

  it("counts repeats, keeps the newest first and survives a restart", () => {
    const storage = memory();
    const log = createErrorLog({ storage, max: 2 });
    log.report(new Error("one"), "canvas");
    log.report(new Error("two"), "canvas");
    log.report(new Error("one"), "canvas");
    expect(log.entries().map((e) => [e.detail, e.count])).toEqual([
      ["one", 2],
      ["two", 1],
    ]);
    log.report(new Error("three"), "canvas");
    expect(log.entries()).toHaveLength(2);
    expect(createErrorLog({ storage }).entries()).toEqual(log.entries());
  });

  it("stores nothing before it is redacted", () => {
    const storage = memory();
    createErrorLog({ storage }).report(new Error("sam@example.com"), "sync");
    expect(storage.box.text).not.toContain("sam@");
  });

  it("works with a full disk and with damaged data", () => {
    const full = {
      read: () => "{not json",
      write: () => {
        throw named("QuotaExceededError");
      },
    };
    const log = createErrorLog({ storage: full });
    expect(log.report(new Error("x"), "a").code).toBe("unknown");
    expect(log.entries()).toHaveLength(1);
    expect(createErrorLog({ storage: memory('[1,null,{"at":3}]') }).entries()).toEqual([]);
  });
});

describe("withRetry", () => {
  const wait = async () => {};
  it("tries passing problems again and gives up in the end", async () => {
    let calls = 0;
    const closing = named("InvalidStateError", "database is closing");
    expect(
      await withRetry(async () => (++calls < 3 ? Promise.reject(closing) : "ok"), { wait }),
    ).toBe("ok");
    calls = 0;
    await expect(
      withRetry(
        async () => {
          calls++;
          throw closing;
        },
        { wait },
      ),
    ).rejects.toBe(closing);
    expect(calls).toBe(4);
  });
  it("does not repeat what can't succeed", async () => {
    let calls = 0;
    const full = named("QuotaExceededError");
    await expect(
      withRetry(
        async () => {
          calls++;
          throw full;
        },
        { wait },
      ),
    ).rejects.toBe(full);
    expect(calls).toBe(1);
  });
});
