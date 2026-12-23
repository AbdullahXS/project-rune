/**
 * The editor plus what the signed-in area adds to it. The editor never imports business code, so
 * the two are joined here. Loaded with the editor, not with the projects page.
 */
import { lazy, Suspense } from "react";
import { useStore } from "zustand";
import { api } from "../api/client.ts";
import { RequestReview } from "../business/reviews/RequestReview.tsx";
import { EditorRoute } from "../editor/EditorRoute.tsx";
import { editorExtensions } from "../editor/extensions.ts";

const LibraryAssets = lazy(() => import("../business/library/LibraryAssets.tsx"));

function FromLibrary() {
  const signedIn = useStore(api.session, (s) => s.status === "signedIn");
  if (!signedIn) return null;
  return (
    <Suspense fallback={null}>
      <LibraryAssets />
    </Suspense>
  );
}

if (!editorExtensions.assets.some((a) => a.id === "library")) {
  editorExtensions.assets.push({ id: "library", Component: FromLibrary });
}
if (!editorExtensions.topBar.some((a) => a.id === "review")) {
  editorExtensions.topBar.push({ id: "review", Component: RequestReview });
}

export default EditorRoute;
