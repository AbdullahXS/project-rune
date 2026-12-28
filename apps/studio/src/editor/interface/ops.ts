import type { Operation } from "@rune/document";

export const op = (type: string, params: Record<string, unknown>): Operation => ({ type, params });
