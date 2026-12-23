import { useCallback, useEffect, useState } from "react";
import { getPlatform, type ProjectSummary } from "../../platform/index.ts";
import { getSyncEngine } from "../../sync/instance.ts";

/** Projects stored in this browser, kept current as the sync engine works. */
export function useLocalProjects() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const refresh = useCallback(async () => {
    try {
      setProjects(await getPlatform().projects.list());
    } catch (error) {
      console.error("Could not list local projects", error);
    }
  }, []);
  useEffect(() => {
    void refresh();
    return getSyncEngine().subscribe(() => void refresh());
  }, [refresh]);
  return { projects, refresh };
}
