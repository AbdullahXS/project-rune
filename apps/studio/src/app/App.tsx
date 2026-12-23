import { lazy, Suspense } from "react";
import { AuthDialog } from "../features/auth/AuthDialog.tsx";
import { OpenedFiles } from "../features/desktop/OpenedFiles.tsx";
import { ProjectsHome } from "../features/projects/ProjectsHome.tsx";
import { useSyncLifecycle } from "../sync/hooks.ts";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { type Route, useRoute } from "./router.ts";
import { EXTRA_ROUTES } from "./routes.ts";

// The editor is the heaviest part of the app; the projects page does not need it.
const EditorRoute = lazy(() =>
  import("../editor/EditorRoute.tsx").then((m) => ({ default: m.EditorRoute })),
);

function Screen({ route }: { route: Route }) {
  if (route.name === "editor") return <EditorRoute key={route.id} id={route.id} />;
  if (route.name === "extra") {
    const extra = EXTRA_ROUTES.find((r) => r.prefix === route.prefix);
    if (extra) return <extra.Component path={route.path} />;
  }
  return <ProjectsHome />;
}

export function App() {
  const route = useRoute();
  useSyncLifecycle();
  return (
    <ErrorBoundary>
      <Suspense
        fallback={
          <div className="screen-center">
            <p className="hint">Loading…</p>
          </div>
        }
      >
        <Screen route={route} />
      </Suspense>
      <AuthDialog />
      <OpenedFiles />
    </ErrorBoundary>
  );
}
