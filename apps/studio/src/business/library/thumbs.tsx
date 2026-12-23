import { useQuery } from "@tanstack/react-query";
import { File, FileText, Type } from "lucide-react";
import { useEffect, useState } from "react";
import type { Resource } from "../../api/endpoints.ts";
import { endpoints, keys, unwrap } from "../query.ts";

export function useObjectUrl(blob: Blob | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) return setUrl(null);
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

/** Fetched through the API client so an expired session is refreshed like any other call. */
export function Thumb({ orgId, resource }: { orgId: string; resource: Resource }) {
  const query = useQuery({
    queryKey: keys.of(orgId, "thumb", resource.sha256),
    queryFn: () => unwrap(endpoints.resources.thumbnail(orgId, resource.id)),
    enabled: resource.has_thumbnail,
    staleTime: Number.POSITIVE_INFINITY,
  });
  const url = useObjectUrl(query.data);
  const Icon = resource.kind === "font" ? Type : resource.kind === "document" ? FileText : File;
  return (
    <span className="bz-thumb">
      {url ? (
        <img src={url} alt="" />
      ) : resource.has_thumbnail ? null : (
        <>
          <Icon size={20} strokeWidth={1.5} aria-hidden />
          <small>{resource.mime.split("/")[1]?.replace("+xml", "").toUpperCase()}</small>
        </>
      )}
    </span>
  );
}
