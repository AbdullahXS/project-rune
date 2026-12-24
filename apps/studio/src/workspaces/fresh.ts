/** Projects made in this window that have not been opened yet: some start with a tool in hand. */
const fresh = new Set<string>();
export const markFresh = (projectId: string) => void fresh.add(projectId);
/** True once, the first time the project opens. */
export const takeFresh = (projectId: string) => fresh.delete(projectId);
