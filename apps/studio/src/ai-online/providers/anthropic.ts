/** Anthropic's Messages API, as documented at platform.claude.com/docs in December 2026. */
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
  end_turn: "whole",
  stop_sequence: "whole",
  max_tokens: "cut",
  model_context_window_exceeded: "cut",
  refusal: "refused",
  schema_enforcement_failed: "broken",
};

export const anthropic: Provider = {
  id: "anthropic",
  body: ({ model, rules, text, pictures, schema, most }) => ({
    model: model.id,
    max_tokens: most,
    stream: true,
    system: model.exact ? rules : withForm(rules, schema),
    messages: [
      {
        role: "user",
        content: [
          ...pictures.map((p) => ({
            type: "image",
            source: { type: "base64", media_type: p.mime, data: p.base64 },
          })),
          { type: "text", text },
        ],
      },
    ],
    ...((model.brief || model.exact) && {
      output_config: {
        ...(model.brief && { effort: "low" }),
        ...(model.exact && { format: { type: "json_schema", schema } }),
      },
    }),
  }),
  read({ data }) {
    const event = json(data);
    if (event.type === "message_start") {
      const usage = object(object(event.message).usage);
      const parts = [
        usage.input_tokens,
        usage.cache_creation_input_tokens,
        usage.cache_read_input_tokens,
      ].map((n) => count(n) ?? 0);
      return { input: parts.reduce((a, b) => a + b, 0) };
    }
    if (event.type === "content_block_delta") {
      const delta = object(event.delta);
      return delta.type === "text_delta" ? { text: string(delta.text, 1_000_000) } : {};
    }
    if (event.type === "message_delta") {
      const reason = object(event.delta).stop_reason;
      return piece({
        output: count(object(event.usage).output_tokens),
        ending: typeof reason === "string" ? (ENDINGS[reason] ?? "broken") : undefined,
      });
    }
    if (event.type === "error") return { error: string(object(event.error).type) || "error" };
    return {};
  },
  models: (answer) =>
    list(object(answer).data).flatMap((entry) => {
      const raw = object(entry);
      const id = string(raw.id);
      if (!id || raw.lifecycle === "retired") return [];
      const can = object(raw.capabilities);
      const effort = object(can.effort);
      return [
        {
          id,
          name: string(raw.display_name) || id,
          longest: count(raw.max_tokens) || null,
          pictures:
            typeof object(can.image_input).supported === "boolean"
              ? object(can.image_input).supported === true
              : null,
          brief: effort.supported === true && object(effort.low).supported === true,
          exact: object(can.structured_outputs).supported === true,
        },
      ];
    }),
};
