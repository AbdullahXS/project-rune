import { z } from "zod";
import type { Request } from "../client.ts";

/** The smallest question that shows key, model and form of answer to work. */
export const TEST: Request<{ ok: boolean }> = {
  rules: "Answer with ok set to true.",
  text: "Test",
  pictures: [],
  answer: z.strictObject({ ok: z.boolean() }),
  room: 20,
};
