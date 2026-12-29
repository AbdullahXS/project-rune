import { lazy, Suspense } from "react";
import { Region } from "../../engine/Region.tsx";
import { useSession } from "../../sync/hooks.ts";

const NoticeBell = lazy(() => import("./NoticeBell.tsx"));

/** Nothing for whoever works alone; loaded only for whoever is signed in. */
export function Notices() {
  const { status, user } = useSession();
  if (status !== "signedIn") return null;
  return (
    <Region name="Notifications">
      <Suspense fallback={null}>
        <NoticeBell key={user.id} />
      </Suspense>
    </Region>
  );
}
