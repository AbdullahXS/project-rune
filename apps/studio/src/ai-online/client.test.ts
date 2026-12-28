import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { ask, listModels, planFor, type Request, readAnswer } from "./client.ts";
import { textTokens } from "./estimate.ts";
import { isStop } from "./problem.ts";
import {
  aiSettings,
  aiUsage,
  currentUsage,
  learn,
  monthOf,
  readAiSettings,
  readUsage,
  reserve,
} from "./settings.ts";
import { EventReader, type ServerEvent } from "./sse.ts";
import { fake, MODEL, start, stream } from "./testing.ts";
import { cleanBase, cleanKey } from "./transport.ts";
import { wire } from "./wire.ts";

const question: Request<{ word: string }> = {
  rules: "Say a word.",
  text: "please",
  pictures: [],
  answer: z.strictObject({ word: z.string().max(20) }),
  room: 50,
};
const never = new AbortController().signal;

beforeEach(() => start());

describe("settings", () => {
  it.each([null, "", "[]", '{"provider":"evil","perRequest":"x","model":5}'])(
    "falls back to defaults for %s",
    (text) => {
      expect(readAiSettings(text)).toEqual({
        provider: "anthropic",
        base: "",
        model: null,
        perRequest: 20_000,
        perMonth: 300_000,
      });
    },
  );
  it("starts a new month at nothing", () => {
    const stored = JSON.stringify({ month: "2026-12", tokens: 900, ratio: 1.2, model: "m" });
    expect(readUsage(stored, new Date(2026, 11, 31)).tokens).toBe(900);
    expect(readUsage(stored, new Date(2027, 0, 1)).tokens).toBe(0);
    expect(monthOf(new Date(2027, 0, 1))).toBe("2027-01");
  });
  it("counts the most a request may use until the real number is known", () => {
    const settle = reserve(5_000);
    expect(currentUsage().tokens).toBe(5_000);
    settle(700);
    settle(700);
    expect(currentUsage().tokens).toBe(700);
  });
});

describe("reading the stream", () => {
  const text = '\ufeffevent: a\r\ndata: {"é":1}\r\n\r\n: note\ndata: x\ndata: y\r\rdata: last';
  const expected: ServerEvent[] = [
    { event: "a", data: '{"é":1}' },
    { event: "", data: "x\ny" },
    { event: "", data: "last" },
  ];
  it("gives the same events wherever the bytes are cut", () => {
    const bytes = new TextEncoder().encode(text);
    for (let a = 0; a <= bytes.length; a++) {
      for (let b = a; b <= bytes.length; b += 3) {
        const reader = new EventReader();
        const got = [
          ...reader.push(bytes.slice(0, a)),
          ...reader.push(bytes.slice(a, b)),
          ...reader.push(bytes.slice(b)),
          ...reader.end(),
        ];
        expect(got).toEqual(expected);
      }
    }
  });
  it("refuses a line without end", () => {
    const reader = new EventReader(100);
    expect(() => reader.push(new Uint8Array(200).fill(97))).toThrow();
  });
});

describe("addresses and keys", () => {
  it.each([
    "http://ai.example/v1",
    "http://192.168.1.5/v1",
    "http://127.0.0.1.evil.example/v1",
    "https://me:secret@ai.example/v1",
    "https://ai.example/v1?a=1",
    "javascript:alert(1)",
    "nonsense",
  ])("refuses %s", (base) => expect(() => cleanBase("compatible", base)).toThrow());
  it("accepts encrypted and local ones, and fixes Anthropic's", () => {
    expect(cleanBase("compatible", " https://ai.example/v1/ ")).toBe("https://ai.example/v1");
    expect(cleanBase("compatible", "http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
    expect(cleanBase("anthropic", "https://evil.example")).toBe("https://api.anthropic.com/v1");
  });
  it("refuses keys that could carry other headers", () => {
    for (const bad of ["a\r\nx: y", "a b", "é", "k".repeat(1001)]) {
      expect(() => cleanKey(bad)).toThrow();
    }
  });
});

describe("asking", () => {
  it.each(["anthropic", "compatible"] as const)("%s: one question, one answer", async (id) => {
    const { transport, seen } = await fake(id, [
      new Response(stream(id, { text: '{"word":"yes ✓"}', input: 321, output: 12 })),
    ]);
    const answer = await ask(question, never, undefined, transport);
    expect(answer).toEqual({ value: { word: "yes ✓" }, used: 333, counted: true });
    expect(aiUsage.getState().tokens).toBe(333);
    expect(seen).toHaveLength(1);
    const { url, init, body } = seen[0]!;
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer test-key-not-real");
    expect(init).toMatchObject({ redirect: "error", credentials: "omit", cache: "no-store" });
    expect(JSON.stringify(body)).not.toContain("test-key");
    expect(body.tools).toBeUndefined();
    if (id === "anthropic") {
      expect(url).toBe("https://api.anthropic.com/v1/messages");
      expect(headers["anthropic-version"]).toBe("2026-10-21");
      expect(body.output_config.effort).toBe("low");
      expect(body.output_config.format.schema.additionalProperties).toBe(false);
      expect(body.temperature).toBeUndefined();
    } else {
      expect(url).toBe("https://ai.example/v1/chat/completions");
      expect(headers["anthropic-version"]).toBeUndefined();
      expect(body.max_tokens).toBeGreaterThan(0);
      expect(body.stream_options).toEqual({ include_usage: true });
    }
  });

  it("keeps the key out of storage, settings and errors", async () => {
    const { transport } = await fake("compatible", [
      new Response('{"error":{"message":"bad key test-key-not-real"}}', { status: 400 }),
    ]);
    await expect(ask(question, never, undefined, transport)).rejects.toThrow(
      "The service refused: bad key …",
    );
    const stored = Object.keys(localStorage).map((k) => localStorage.getItem(k));
    expect(stored.join()).not.toContain("test-key");
    expect(JSON.stringify(await transport.connection())).not.toContain("test-key");
    await transport.forget();
    expect(await transport.connection()).toBeNull();
  });

  it.each([401, 402, 403, 404, 413, 429, 500, 529])(
    "asks once, also after a %i",
    async (status) => {
      const { transport, seen } = await fake("anthropic", [new Response("{}", { status })]);
      await expect(ask(question, never, undefined, transport)).rejects.toThrow(/\.$/);
      expect(seen).toHaveLength(1);
      expect(currentUsage().tokens).toBe(0);
    },
  );

  it.each([
    ["max_tokens", /longer than your limit/],
    ["refusal", /declined/],
    ["schema_enforcement_failed", /stopped before/],
    ["something_new", /stopped before/],
  ])("throws an answer away that ended with %s, but counts it", async (stop, words) => {
    const { transport } = await fake("anthropic", [
      new Response(stream("anthropic", { text: '{"word":"a"}', stop })),
    ]);
    await expect(ask(question, never, undefined, transport)).rejects.toThrow(words);
    expect(currentUsage().tokens).toBe(150);
  });

  it("refuses an answer in another form", async () => {
    for (const text of [
      "hello",
      '{"word":5}',
      '{"word":"a","more":1}',
      `{"word":"${"x".repeat(21)}"}`,
    ]) {
      expect(() => readAnswer(text, question.answer)).toThrow(/right form/);
    }
    expect(readAnswer('Here:\n```json\n{"word":"a"}\n```', question.answer)).toEqual({ word: "a" });
  });

  it("stops at once and counts what was sent", async () => {
    const stop = new AbortController();
    const { transport, seen } = await fake("anthropic", [
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              const head = stream("anthropic", { input: 400 }).split("\n\n")[0];
              c.enqueue(new TextEncoder().encode(`${head}\n\n`));
              stop.signal.addEventListener("abort", () =>
                c.error(new DOMException("x", "AbortError")),
              );
            },
          }),
        ),
    ]);
    const asked = ask(question, stop.signal, undefined, transport);
    setTimeout(() => stop.abort(), 20);
    const error = await asked.catch((e: unknown) => e);
    expect(isStop(error)).toBe(true);
    expect(seen).toHaveLength(1);
    expect(currentUsage().tokens).toBe(400);
  });

  it("does not count what could not be sent", async () => {
    const { transport } = await fake("anthropic", [() => Promise.reject(new TypeError("offline"))]);
    await expect(ask(question, never, undefined, transport)).rejects.toThrow(/Could not reach/);
    expect(currentUsage().tokens).toBe(0);
  });

  it("sends nothing over a limit", async () => {
    const { transport, seen } = await fake("anthropic", []);
    const long = { ...question, text: "word ".repeat(20_000) };
    await expect(ask(long, never, undefined, transport)).rejects.toThrow(/limit for one request/);
    reserve(299_500);
    await expect(ask(question, never, undefined, transport)).rejects.toThrow(/this month/);
    expect(seen).toHaveLength(0);
  });

  it("never lets question and answer pass the limits together", () => {
    for (const perRequest of [2_000, 5_000, 200_000]) {
      aiSettings.setState({ perRequest });
      expect(planFor(question).most).toBeLessThanOrEqual(perRequest);
    }
    reserve(298_500);
    expect(planFor(question).most).toBeLessThanOrEqual(1_500);
  });

  it("lists models without the retired ones", async () => {
    const { transport } = await fake("anthropic", [
      Response.json({
        data: [
          {
            id: "new",
            display_name: "New",
            lifecycle: "active",
            max_tokens: 1000,
            capabilities: {
              image_input: { supported: true },
              structured_outputs: { supported: true },
              effort: { supported: true, low: { supported: true } },
            },
          },
          { id: "old", lifecycle: "retired" },
          { nonsense: 1 },
        ],
      }),
    ]);
    expect(await listModels(never, transport)).toEqual([
      { ...MODEL, id: "new", name: "New", longest: 1000 },
    ]);
  });
});

describe("the guess", () => {
  it("does not take other writing for a quarter of its size", () => {
    // Four letters a token, the usual rule, would say 5 for this; it is at least one a letter.
    const chinese = "我们每天早上烘烤新鲜面包并送到您家";
    expect(textTokens(chinese)).toBeGreaterThanOrEqual([...chinese].length);
    expect(textTokens("Fresh bread every morning")).toBeGreaterThanOrEqual(5);
  });

  it("learns how a model counts: after four answers it is off by under 5%, not 35%", () => {
    const real = (guess: number) => guess * 1.35;
    const error = () => Math.abs(1 - currentUsage().ratio / 1.35);
    learn("other", 100, 90);
    expect(Math.abs(1 - 1 / 1.35)).toBeGreaterThan(0.25);
    for (let i = 0; i < 4; i++) learn("m", 1000 + i, real(1000 + i) * (i % 2 ? 1.03 : 0.97));
    expect(error()).toBeLessThan(0.05);
  });
});

describe("the form sent to a service", () => {
  it("holds nothing the services refuse", () => {
    const schema = z.strictObject({
      minLength: z.string().max(5).min(1),
      n: z.number().int().min(1).max(6),
      list: z.array(z.union([z.literal("a"), z.enum(["b", "c"])])).max(3),
    });
    expect(wire(schema)).toEqual({
      type: "object",
      properties: {
        minLength: { type: "string" },
        n: { type: "integer" },
        list: {
          type: "array",
          items: {
            anyOf: [
              { type: "string", const: "a" },
              { type: "string", enum: ["b", "c"] },
            ],
          },
        },
      },
      required: ["minLength", "n", "list"],
      additionalProperties: false,
    });
  });
});
