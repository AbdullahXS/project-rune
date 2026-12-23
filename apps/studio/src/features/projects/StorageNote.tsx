import { useEffect, useState } from "react";
import { getPlatform } from "../../platform/index.ts";
import type { StorageInfo } from "../../platform/types.ts";
import { Button } from "../../ui/primitives.tsx";

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[i]}`;
}

/** How much space projects take, and whether the browser may throw them away. */
export function StorageNote({ revision }: { revision: number }) {
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [refused, setRefused] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read when the project list changes
  useEffect(() => {
    let live = true;
    void getPlatform()
      .storage.info()
      .then((next) => live && setInfo(next))
      .catch((error) => console.error("Storage information unavailable", error));
    return () => {
      live = false;
    };
  }, [revision]);

  if (!info || info.usage === undefined) return null;
  return (
    <p className="hint storage-note">
      <span>
        Using {formatBytes(info.usage)}
        {info.quota === undefined ? "" : ` of ${formatBytes(info.quota)} available`}.{" "}
        {info.persisted
          ? "This browser will keep your projects."
          : "This browser may clear projects if the device runs low on space."}
      </span>
      {info.persisted ? null : (
        <Button
          onPress={async () => {
            const granted = await getPlatform().storage.persist();
            setRefused(!granted);
            if (granted) setInfo({ ...info, persisted: true });
          }}
        >
          Keep my projects
        </Button>
      )}
      {refused ? (
        <span role="status">
          The browser did not agree. Export .rune files to keep backup copies.
        </span>
      ) : null}
    </p>
  );
}
