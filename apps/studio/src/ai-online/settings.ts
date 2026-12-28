/** What the person chose for online AI and how much of it was used. Never the key itself. */
import { createStore } from "zustand";

export const PROVIDERS = ["anthropic", "compatible"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

export interface Model {
  id: string;
  name: string;
  /** The longest answer it can give, if the service says so. */
  longest: number | null;
  /** Whether it can look at pictures; null if the service does not say. */
  pictures: boolean | null;
  /** Can be told to think briefly, which costs less. */
  brief: boolean;
  /** Can be held to a fixed form of answer. */
  exact: boolean;
}

export interface AiSettings {
  provider: ProviderId;
  /** Address of a compatible service. */
  base: string;
  model: Model | null;
  /** Most tokens one request may use, question and answer together. */
  perRequest: number;
  perMonth: number;
}

export interface Usage {
  /** Such as 2026-12. */
  month: string;
  tokens: number;
  /** Real size of this model's questions against the guess, learned from earlier answers. */
  ratio: number;
  model: string;
}

const KEY = "rune.ai-online";
const USED = "rune.ai-online.used";
export const LIMITS = {
  perRequest: { least: 2_000, most: 200_000, start: 20_000 },
  perMonth: { least: 2_000, most: 50_000_000, start: 300_000 },
} as const;

type Loose = Record<string, unknown>;
const record = (value: unknown): Loose =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Loose) : {};
const parse = (text: string | null): Loose => {
  try {
    return record(JSON.parse(text ?? "{}"));
  } catch {
    return {};
  }
};
const text = (value: unknown, most: number) =>
  typeof value === "string" && value.length <= most ? value : "";
const whole = (value: unknown, least: number, most: number, otherwise: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(most, Math.max(least, Math.round(value)))
    : otherwise;

function readModel(value: unknown): Model | null {
  const raw = record(value);
  const id = text(raw.id, 200);
  if (!id) return null;
  return {
    id,
    name: text(raw.name, 200) || id,
    longest: typeof raw.longest === "number" && raw.longest > 0 ? raw.longest : null,
    pictures: typeof raw.pictures === "boolean" ? raw.pictures : null,
    brief: raw.brief === true,
    exact: raw.exact === true,
  };
}

/** Stored text is untrusted: anything unknown falls back to the default. */
export function readAiSettings(stored: string | null): AiSettings {
  const raw = parse(stored);
  const limit = (name: keyof typeof LIMITS) =>
    whole(raw[name], LIMITS[name].least, LIMITS[name].most, LIMITS[name].start);
  return {
    provider: PROVIDERS.find((p) => p === raw.provider) ?? "anthropic",
    base: text(raw.base, 500),
    model: readModel(raw.model),
    perRequest: limit("perRequest"),
    perMonth: limit("perMonth"),
  };
}

const load = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Holds until the window closes.
  }
};

export const aiSettings = createStore<AiSettings>(() => readAiSettings(load(KEY)));
aiSettings.subscribe((state) => save(KEY, state));

export const monthOf = (at: Date) =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}`;

export function readUsage(stored: string | null, at = new Date()): Usage {
  const raw = parse(stored);
  const month = monthOf(at);
  return {
    month,
    tokens: raw.month === month ? whole(raw.tokens, 0, Number.MAX_SAFE_INTEGER, 0) : 0,
    ratio:
      typeof raw.ratio === "number" && Number.isFinite(raw.ratio)
        ? Math.min(3, Math.max(0.5, raw.ratio))
        : 1,
    model: text(raw.model, 200),
  };
}

export const aiUsage = createStore<Usage>(() => readUsage(load(USED)));

/** Read again every time, because another window may have used some. */
export function currentUsage(): Usage {
  const usage = readUsage(load(USED));
  // Where nothing can be stored, this window still counts.
  const here = aiUsage.getState();
  if (here.month === usage.month && here.tokens > usage.tokens && load(USED) === null) return here;
  aiUsage.setState(usage);
  return usage;
}

/**
 * Counts the most a request may use before it is sent, so that closing the window half way cannot
 * hide it. The returned function puts the real number in its place.
 */
export function reserve(tokens: number): (used: number) => void {
  const add = (more: number) => {
    const usage = currentUsage();
    const next = { ...usage, tokens: Math.max(0, usage.tokens + Math.round(more)) };
    save(USED, next);
    aiUsage.setState(next);
  };
  add(tokens);
  let open = true;
  return (used) => {
    if (open) add(used - tokens);
    open = false;
  };
}

/** Learns how this model counts. The guess for another model starts afresh. */
export function learn(model: string, guessed: number, real: number) {
  if (guessed <= 0 || real <= 0) return;
  const usage = currentUsage();
  const seen = real / guessed;
  const ratio = usage.model === model ? usage.ratio * 0.5 + seen * 0.5 : seen;
  const next = { ...usage, model, ratio: Math.min(3, Math.max(0.5, ratio)) };
  save(USED, next);
  aiUsage.setState(next);
}

export function forgetAiSettings() {
  aiSettings.setState(readAiSettings(null), true);
}
