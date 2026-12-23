// Kept apart from the components so hot reloading them does not replace the context.
import { createContext } from "react";
import type { AssetUrls } from "../../features/assets/asset-urls.ts";
import type { NodeStyles } from "./node-styles.ts";

export interface CanvasEnv {
  urls: AssetUrls;
  styles: NodeStyles;
}
export const CanvasEnvContext = createContext<CanvasEnv | null>(null);
