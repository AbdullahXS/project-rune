import { EditorRoute } from "../editor/EditorRoute.tsx";
import { ProjectsHome } from "../features/projects/ProjectsHome.tsx";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { useRoute } from "./router.ts";

export function App() {
  const route = useRoute();
  return (
    <ErrorBoundary>
      {route.name === "editor" ? <EditorRoute key={route.id} id={route.id} /> : <ProjectsHome />}
    </ErrorBoundary>
  );
}
