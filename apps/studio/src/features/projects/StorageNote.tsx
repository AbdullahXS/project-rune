import { useEffect, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { getPlatform } from "../../platform/index.ts";
import type { StorageInfo } from "../../platform/types.ts";
import { Button } from "../../ui/primitives.tsx";

/** A warning, shown only while the browser is allowed to throw projects away. */
export function StorageNote({ revision }: { revision: number }) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [refused, setRefused] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read when the project list changes
  useEffect(() => {
    let live = true;
    void getPlatform()
      .storage.info()
      .then((next) => live && setInfo(next))
      .catch((error) => reportError(error, "storage"));
    return () => {
      live = false;
    };
  }, [revision]);

  if (!info || info.persisted !== false) return null;
  return (
    <p className="home-note">
      <span role="status">
        {refused
          ? "The browser declined. Export .rune files as backups."
          : "This browser may delete your projects."}
      </span>
      {refused ? null : (
        <Button
          onPress={async () => {
            const granted = await getPlatform().storage.persist();
            setRefused(!granted);
            if (granted) setInfo({ ...info, persisted: true });
          }}
        >
          Keep them
        </Button>
      )}
    </p>
  );
}
