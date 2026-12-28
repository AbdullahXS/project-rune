/** One question, one answer: checked against the limits, counted, and never sent twice. */
import type { z } from "zod";
import { questionTokens } from "./estimate.ts";
import { AiProblem, isStop, stopped, Unreached } from "./problem.ts";
import { providerOf } from "./providers/index.ts";
import { type Ending, json, object, type Picture, string } from "./providers/types.ts";
import {
  type AiSettings,
  aiSettings,
  currentUsage,
  learn,
  type Model,
  reserve,
} from "./settings.ts";
import { EventReader } from "./sse.ts";
import { getTransport, type Transport, textOf } from "./transport.ts";
import { wire } from "./wire.ts";

export interface Request<T> {
  rules: string;
  text: string;
  pictures: readonly Picture[];
  answer: z.ZodType<T>;
  /** Tokens a good answer needs. */
  room: number;
}

export interface Plan {
  /** Tokens of the question, guessed. */
  question: number;
  /** Most tokens of question and answer together. */
  most: number;
}

/** Room for a model that thinks before it answers. */
const THINKING = 1_000;
/** Silence after which a request counts as lost. A model on this computer loads for minutes. */
const SILENCE = 5 * 60_000;
export const LARGE = 6_000;

const tokens = (n: number) => n.toLocaleString("en-GB");

export function planFor<T>(
  request: Request<T>,
  settings: AiSettings = aiSettings.getState(),
): Plan {
  const { model, perRequest, perMonth } = settings;
  const usage = currentUsage();
  const question = questionTokens(
    { ...request, schema: wire(request.answer) },
    model && usage.model === model.id ? usage.ratio : 1,
  );
  const needs = question + request.room + THINKING;
  if (needs > perRequest) {
    throw new AiProblem(
      `This needs about ${tokens(needs)} tokens. Your limit for one request is ${tokens(perRequest)}.`,
    );
  }
  const left = perMonth - usage.tokens;
  if (needs > left) {
    throw new AiProblem(
      `This needs about ${tokens(needs)} tokens. ${tokens(Math.max(0, left))} are left of your limit for this month.`,
    );
  }
  const longest = model?.longest ?? Number.POSITIVE_INFINITY;
  // Four times what is needed is generous; more only makes a runaway answer dearer.
  const answer = Math.min(
    perRequest - question,
    left - question,
    longest,
    request.room * 4 + 4_000,
  );
  return { question, most: question + answer };
}

/** The service's own words are kept short and shown as text only. */
function refusal(status: number, said: string | null): string {
  if (status === 401) return "The service did not accept the key.";
  if (status === 402) return "Your account with the service has no credit left.";
  if (status === 403) return "The service does not allow this key to do this.";
  if (status === 404) return "The service does not know this address or model.";
  if (status === 413) return "The question is too large for this service.";
  if (status === 429) return "The service is busy, or a limit of your account is reached.";
  if (status >= 500) return "The service has a problem at the moment.";
  const error = object(json(said ?? "").error);
  const words = string(error.message, 240).trim();
  return words ? `The service refused: ${words}` : `The service refused (${status}).`;
}

/** Some models wrap their JSON in a sentence or a fence. */
export function readAnswer<T>(text: string, form: z.ZodType<T>): T {
  const from = text.indexOf("{");
  const to = text.lastIndexOf("}");
  let value: unknown;
  try {
    value = JSON.parse(text.slice(from, to + 1));
  } catch {
    throw new AiProblem("The answer was not in the right form. Nothing was changed.");
  }
  const checked = form.safeParse(value);
  if (!checked.success) {
    throw new AiProblem("The answer was not in the right form. Nothing was changed.");
  }
  return checked.data;
}

const ENDED: Record<Exclude<Ending, "whole">, string> = {
  cut: "The answer was longer than your limit allows. Nothing was changed.",
  refused: "The service declined this request. Nothing was changed.",
  broken: "The service stopped before the answer was complete. Nothing was changed.",
};

export interface Answer<T> {
  value: T;
  /** Tokens the service counted, or the guess if it did not say. */
  used: number;
  counted: boolean;
}

export async function ask<T>(
  request: Request<T>,
  signal: AbortSignal,
  onWords: (letters: number) => void = () => {},
  given?: Transport,
): Promise<Answer<T>> {
  const settings = aiSettings.getState();
  const { model } = settings;
  if (!model) throw new AiProblem("Choose a model first.");
  if (signal.aborted) throw stopped();
  const plan = planFor(request, settings);
  const transport = given ?? (await getTransport());
  const connection = await transport.connection();
  if (!connection) throw new AiProblem("Online AI is not set up.");
  const provider = providerOf(connection.provider);
  const body = JSON.stringify(
    provider.body(
      { ...request, schema: wire(request.answer), model, most: plan.most - plan.question },
      connection.base,
    ),
  );

  const stop = new AbortController();
  const end = () => stop.abort();
  signal.addEventListener("abort", end, { once: true });
  let silent = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      silent = true;
      end();
    }, SILENCE);
  };

  const reader = new EventReader();
  let text = "";
  let input = 0;
  let output: number | undefined;
  let ending: Ending | undefined;
  let failed = "";
  const read = (events: ReturnType<EventReader["push"]>) => {
    for (const event of events) {
      const part = provider.read(event);
      if (part.text) text += part.text;
      if (part.input) input = part.input;
      if (part.output !== undefined) output = part.output;
      ending = part.ending ?? ending;
      failed = part.error ?? failed;
    }
    onWords(text.length);
  };

  const settle = reserve(plan.most);
  let free = false;
  try {
    heard();
    const reply = await transport.send(
      "message",
      body,
      (bytes) => {
        heard();
        read(reader.push(bytes));
      },
      stop.signal,
    );
    if (reply.status < 200 || reply.status > 299) {
      free = true;
      throw new AiProblem(refusal(reply.status, reply.error));
    }
    read(reader.end());
    if (failed) throw new AiProblem("The service broke off with an error. Nothing was changed.");
    if (ending !== "whole") throw new AiProblem(ENDED[ending ?? "broken"]);
    return {
      value: readAnswer(text, request.answer),
      used: used(),
      counted: input > 0 && output !== undefined,
    };
  } catch (error) {
    if (silent) throw new AiProblem("The service went silent. The request was stopped.");
    if (signal.aborted) throw stopped();
    if (error instanceof Unreached) free = true;
    if (error instanceof AiProblem || isStop(error)) throw error;
    throw new AiProblem("The answer could not be read. Nothing was changed.");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", end);
    settle(free ? 0 : used());
    // Services count pictures too differently to learn from.
    if (input > 0 && request.pictures.length === 0)
      learn(model.id, plan.question / ratioFor(model), input);
  }

  function used() {
    return (input || plan.question) + (output ?? Math.ceil(text.length / 3));
  }
}

const ratioFor = (model: Model) => {
  const usage = currentUsage();
  return usage.model === model.id ? usage.ratio : 1;
};

/** Costs nothing: it only lists what the key may use. */
export async function listModels(signal: AbortSignal, given?: Transport): Promise<Model[]> {
  const transport = given ?? (await getTransport());
  const connection = await transport.connection();
  if (!connection) throw new AiProblem("Online AI is not set up.");
  const parts: Uint8Array[] = [];
  const reply = await transport.send("models", "", (bytes) => parts.push(bytes), signal);
  if (reply.status < 200 || reply.status > 299) {
    throw new AiProblem(refusal(reply.status, reply.error));
  }
  return providerOf(connection.provider)
    .models(json(textOf(parts)))
    .slice(0, 500);
}
