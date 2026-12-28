/** Hand-written answers in the form the services document. For tests only; nothing here is real. */
import type { ProviderId } from "./settings.ts";
import { aiSettings, aiUsage, LIMITS, type Model, readUsage } from "./settings.ts";
import type { Transport } from "./transport.ts";
import { webTransport } from "./transport-web.ts";

export const MODEL: Model = {
  id: "made-up-model",
  name: "Made-up model",
  longest: 32_000,
  pictures: true,
  brief: true,
  exact: true,
};

export interface Script {
  text?: string;
  input?: number;
  output?: number;
  stop?: string;
}

/** The events of one answer, its text cut into small pieces. */
export function stream(provider: ProviderId, script: Script): string {
  const { text = "", input = 100, output = 50 } = script;
  const parts = text.match(/[\s\S]{1,7}/g) ?? [];
  if (provider === "compatible") {
    const line = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
    return [
      ...parts.map((content) => line({ choices: [{ delta: { content }, finish_reason: null }] })),
      line({ choices: [{ delta: {}, finish_reason: script.stop ?? "stop" }] }),
      line({ choices: [], usage: { prompt_tokens: input, completion_tokens: output } }),
      "data: [DONE]\n\n",
    ].join("");
  }
  const event = (type: string, more: object) =>
    `event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`;
  return [
    event("message_start", { message: { usage: { input_tokens: input, output_tokens: 1 } } }),
    event("ping", {}),
    event("content_block_start", { index: 0, content_block: { type: "text", text: "" } }),
    ...parts.map((t) =>
      event("content_block_delta", { index: 0, delta: { type: "text_delta", text: t } }),
    ),
    event("content_block_stop", { index: 0 }),
    event("message_delta", {
      delta: { stop_reason: script.stop ?? "end_turn" },
      usage: { output_tokens: output },
    }),
    event("message_stop", {}),
  ].join("");
}

export interface Seen {
  url: string;
  init: RequestInit;
  // biome-ignore lint/suspicious/noExplicitAny: whatever was sent
  body: any;
}

/** The browser's transport in front of a service that answers with these, one after another. */
export async function fake(
  provider: ProviderId,
  answers: (Response | (() => Promise<Response>))[],
): Promise<{ transport: Transport; seen: Seen[] }> {
  const seen: Seen[] = [];
  const transport = webTransport(async (url, init = {}) => {
    seen.push({
      url: String(url),
      init,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    });
    const next = answers.shift();
    if (!next) throw new Error("asked more often than expected");
    return typeof next === "function" ? next() : next;
  });
  await transport.connect(provider, "https://ai.example/v1", "test-key-not-real");
  return { transport, seen };
}

export function start(more: Partial<ReturnType<typeof aiSettings.getState>> = {}) {
  localStorage.clear();
  aiUsage.setState(readUsage(null), true);
  aiSettings.setState({
    provider: "anthropic",
    base: "",
    model: MODEL,
    perRequest: LIMITS.perRequest.start,
    perMonth: LIMITS.perMonth.start,
    ...more,
  });
}
