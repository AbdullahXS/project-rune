/** OpenAI's chat completions, which many services and programs on one's own computer speak too. */
import {
  count,
  type Ending,
  json,
  list,
  object,
  type Provider,
  piece,
  string,
  withForm,
} from "./types.ts";

const ENDINGS: Record<string, Ending> = {
  stop: "whole",
  length: "cut",
  content_filter: "refused",
};

export const compatible: Provider = {
  id: "compatible",
  body({ model, rules, text, pictures, schema, most }, base) {
    // OpenAI's newer models refuse the old name; most other servers know only that one.
    const openai = /^https:\/\/api\.openai\.com(\/|$)/.test(base);
    return {
      model: model.id,
      [openai ? "max_completion_tokens" : "max_tokens"]: most,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        // Servers that ignore `response_format` still learn the form of the answer here.
        { role: "system", content: openai ? rules : withForm(rules, schema) },
        {
          role: "user",
          content:
            pictures.length === 0
              ? text
              : [
                  ...pictures.map((p) => ({
                    type: "image_url",
                    image_url: { url: `data:${p.mime};base64,${p.base64}` },
                  })),
                  { type: "text", text },
                ],
        },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "answer", strict: true, schema },
      },
    };
  },
  read({ data }) {
    if (data.trim() === "[DONE]") return {};
    const event = json(data);
    if (event.error) return { error: string(object(event.error).type) || "error" };
    const usage = object(event.usage);
    const choice = object(list(event.choices)[0]);
    const delta = object(choice.delta);
    const reason = choice.finish_reason;
    const refused = typeof delta.refusal === "string" && delta.refusal !== "";
    return piece({
      text: typeof delta.content === "string" ? delta.content : undefined,
      input: count(usage.prompt_tokens),
      output: count(usage.completion_tokens),
      ending: refused
        ? "refused"
        : typeof reason === "string"
          ? (ENDINGS[reason] ?? "broken")
          : undefined,
    });
  },
  models: (answer) =>
    list(object(answer).data).flatMap((entry) => {
      const id = string(object(entry).id);
      return id ? [{ id, name: id, longest: null, pictures: null, brief: false, exact: true }] : [];
    }),
};
