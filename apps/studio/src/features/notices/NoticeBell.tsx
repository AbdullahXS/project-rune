/** The bell of the organisation area, for the start page and the editor. */
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "../../business/query.ts";
import { Notifications } from "../../business/shell/Notifications.tsx";
import "../../business/business.css";

export default function NoticeBell() {
  return (
    <QueryClientProvider client={queryClient}>
      <Notifications />
    </QueryClientProvider>
  );
}
