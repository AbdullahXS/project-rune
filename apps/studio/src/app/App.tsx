import { EditorRoute } from "../editor/EditorRoute.tsx";
import { AuthDialog } from "../features/auth/AuthDialog.tsx";
import { ProjectsHome } from "../features/projects/ProjectsHome.tsx";
import { useSyncLifecycle } from "../sync/hooks.ts";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { useRoute } from "./router.ts";

export function App() {
  const route = useRoute();
  useSyncLifecycle();
  return (
    <ErrorBoundary>
      {route.name === "editor" ? <EditorRoute key={route.id} id={route.id} /> : <ProjectsHome />}
      <AuthDialog />
    </ErrorBoundary>
  );
}
