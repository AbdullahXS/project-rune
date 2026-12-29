import { GOODS, PACKAGING } from "./goods.ts";
import type { Mockup } from "./kit.ts";
import { PLACES } from "./places.ts";
import { PRINT } from "./print.ts";
import { SCREENS } from "./screens.ts";

export const MOCKUPS: readonly Mockup[] = [...SCREENS, ...PRINT, ...PACKAGING, ...GOODS, ...PLACES];
export const mockup = (id: string) => MOCKUPS.find((m) => m.id === id);
