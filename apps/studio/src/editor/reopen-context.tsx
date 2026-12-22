import { createContext, useContext } from "react";

/** Lets the top bar ask the route to reload the project from storage (after a sync resolution). */
export const ReopenEditorContext = createContext<() => void>(() => {});
export const useReopenEditor = () => useContext(ReopenEditorContext);
