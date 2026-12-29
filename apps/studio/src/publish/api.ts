/** The server's side of publishing: status, publish, settings, versions, unpublish. */
import { api } from "../api/client.ts";
import { createEndpoints } from "../api/endpoints.ts";
import type { ApiError, ApiResult } from "../api/errors.ts";
import { errorMessage } from "../api/messages.ts";
import type { components } from "../api/schema";
import { EXPORTER } from "./build.ts";

export type Status = components["schemas"]["PublicationStatus"];
export type Site = components["schemas"]["PublishedSite"];
export type Change = Partial<components["schemas"]["PublicationChange"]>;
export type Inbox = components["schemas"]["FormMessages"];
export type VisitsData = components["schemas"]["Visits"];
export type SiteCheck = components["schemas"]["SiteCheck"];

export interface Upload {
  /** ZIP of a website export. */
  archive: Blob;
  home: string;
  name: string;
  password: string;
  indexable: boolean;
}

const PATH = "/projects/{project_id}/publication" as const;
const of = (project_id: string) => ({ params: { path: { project_id } } });
const { client, call, upload } = api.http;

export const publishing = {
  /** Whether this server has a publishing address at all. */
  async configured(): Promise<ApiResult<boolean>> {
    const r = await createEndpoints(api).capabilities();
    return r.ok ? { ok: true, data: r.data.publishing } : r;
  },
  status: (id: string): Promise<ApiResult<Status>> => call(() => client.GET(PATH, of(id))),
  publish(id: string, site: Upload): Promise<ApiResult<Status>> {
    const form = new FormData();
    form.set("file", site.archive, "site.zip");
    form.set("home", site.home);
    // Left out, the address and password stay as they are.
    if (site.name) form.set("name", site.name);
    if (site.password) form.set("password", site.password);
    form.set("indexable", String(site.indexable));
    form.set("exporter", String(EXPORTER));
    return upload(`/projects/${id}/publication`, form);
  },
  change: (id: string, body: Change): Promise<ApiResult<Status>> =>
    call(() => client.PATCH(PATH, { ...of(id), body })),
  unpublish: (id: string): Promise<ApiResult<Status>> => call(() => client.DELETE(PATH, of(id))),
  restore: (id: string, number: number): Promise<ApiResult<Status>> =>
    call(() =>
      client.POST(`${PATH}/versions/{number}/restore`, {
        params: { path: { project_id: id, number } },
      }),
    ),
  removeVersion: (id: string, number: number): Promise<ApiResult<Status>> =>
    call(() =>
      client.DELETE(`${PATH}/versions/{number}`, {
        params: { path: { project_id: id, number } },
      }),
    ),
  messages: (id: string, offset: number): Promise<ApiResult<Inbox>> =>
    call(() =>
      client.GET(`${PATH}/messages`, {
        params: { path: { project_id: id }, query: { offset } },
      }),
    ),
  exportMessages: (id: string): Promise<ApiResult<Blob>> =>
    call(
      () =>
        client.GET(`${PATH}/messages.csv`, {
          ...of(id),
          parseAs: "blob",
        }) as Promise<{ data?: Blob; error?: unknown; response: Response }>,
    ),
  /** One message, or every one of them. */
  removeMessages: (id: string, message?: string): Promise<ApiResult<unknown>> =>
    call(() =>
      message
        ? client.DELETE(`${PATH}/messages/{message_id}`, {
            params: { path: { project_id: id, message_id: message } },
          })
        : client.DELETE(`${PATH}/messages`, of(id)),
    ),
  visits: (id: string): Promise<ApiResult<VisitsData>> =>
    call(() => client.GET(`${PATH}/visits`, of(id))),
  check: (id: string): Promise<ApiResult<SiteCheck>> =>
    call(() => client.POST(`${PATH}/check`, of(id))),
};

/** The server's own words for what only publishing refuses. */
const OWN = new Set([
  "invalid_name",
  "reserved_name",
  "weak_password",
  "publication_blocked",
  "version_on_show",
  "publishing_not_configured",
  "site_too_large",
  "unsafe_site",
  "no_home_page",
  "secret_field",
  "too_many_forms",
  "not_published",
  "rate_limited",
]);

export const refusal = (error: ApiError): string =>
  error.code === "name_taken"
    ? "That address is taken."
    : OWN.has(error.code)
      ? error.message
      : errorMessage(error);
