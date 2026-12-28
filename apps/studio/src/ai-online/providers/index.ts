import type { ProviderId } from "../settings.ts";
import { anthropic } from "./anthropic.ts";
import { compatible } from "./compatible.ts";
import type { Provider } from "./types.ts";

const ALL: Record<ProviderId, Provider> = { anthropic, compatible };
export const providerOf = (id: ProviderId): Provider => ALL[id];
