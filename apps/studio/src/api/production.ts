/**
 * Typed calls for production, reviews, share links and deliveries. They go through the shared
 * client, so refresh, auth headers and the error shape are decided in one place.
 */
import type { Api } from "./client.ts";
import type { components, operations } from "./schema";
import type { UploadOptions } from "./upload.ts";

type S = components["schemas"];
/** The generator marks fields with server defaults as required; only `K` really is. */
type Body<T, K extends keyof T> = Pick<T, K> & Partial<Omit<T, K>>;

export type BriefContent = Partial<S["BriefContent"]>;
export type Brief = S["BriefOut"];
export type Deliverable = S["Deliverable"];
export type BriefTemplate = S["TemplateOut"];
export type CreativeRequest = S["RequestOut"];
/** A brief may leave fields out; the server fills them. */
export type RequestCreate = Body<Omit<S["RequestCreate"], "brief">, "title" | "workspace_id"> & {
  brief?: BriefContent | null;
};
export type OpenLink = S["OpenLink"];
export type Attachment = S["AttachmentOut"];
export type Job = S["JobOut"];
export type JobStatus = Job["status"];
export type Priority = Job["priority"];
export type JobCreate = Body<S["JobCreate"], "title" | "workspace_id">;
export type JobUpdate = Body<S["JobUpdate"], "version">;
export type Task = S["TaskOut"];
export type JobComment = S["JobCommentOut"];
export type Procedure = S["ProcedureOut"];
export type ProcedureInput = Body<
  Omit<S["ProcedureIn"], "brief">,
  "name" | "workspace_id" | "title_template"
> & { brief?: BriefContent | null };
export type MemberLoad = S["MemberLoad"];
export type Review = S["ReviewOut"];
export type ReviewDetail = S["ReviewDetail"];
export type ReviewCreate = Body<S["ReviewCreate"], "project_id" | "title">;
export type ReviewCreated = S["ReviewCreated"];
export type ReviewComment = S["CommentOut"];
export type ReviewCommentInput = Body<S["CommentIn"], "body">;
export type IssuedLink = S["IssuedLink"];
export type ShareLink = S["LinkOut"];
export type LinkCreate = Body<S["LinkCreate"], "permissions">;
export type LinkCreated = S["LinkCreated"];
export type SecurityEntry = S["SecurityEntry"];
export type Takeout = S["TakeoutOut"];
export type Delivery = S["DeliveryOut"];
export type DeliveryDetail = S["DeliveryDetail"];
export type DeliveryItem = S["ItemOut"];
export type Material = S["Material"];
export type FoundFile = S["FoundFile"];
export type DeliverySource = S["SourceOut"];
export type DeletedItem = S["DeletedItem"];
export type DeletedOrganisation = S["DeletedOrganisation"];
export type ContentChange = S["ContentChange"];
export type FoundContent = S["FoundContent"];
export type FoundDelivered = S["FoundDelivered"];
export type OutdatedFile = S["OutdatedFile"];
export type DeliveredQuery = NonNullable<
  operations["deliveries_find_delivered"]["parameters"]["query"]
>;
export type DeliveryCreate = Body<S["DeliveryCreate"], "title" | "workspace_id">;
export type Recipient = Body<S["Recipient"], "email">;
export type Preset = S["PresetOut"];
export type PresetInput = Body<S["PresetIn"], "kind" | "name">;
export type SearchHit = S["SearchHit"];
export type Preferences = Record<string, S["Preference"]>;

export type JobQuery = NonNullable<operations["jobs_list"]["parameters"]["query"]>;

export interface ItemFields {
  name: string;
  project_id?: string | null;
  review_id?: string | null;
  width?: number | null;
  height?: number | null;
  /** Of the project, when the file shows one page. */
  page_id?: string | null;
  /** When it shows several pages. */
  page_ids?: string[];
  /** When it is made from a film. */
  composition_id?: string | null;
  scale?: number | null;
  /** The Studio exporter, so that the file can be made again. */
  export?: DeliverySource["export"];
  /** Made again from the stored design of this delivered file. */
  from_item_id?: string;
  /** The sent file this one takes the place of, and the revision of the design it was made from. */
  renews_item_id?: string;
  revision?: number;
}

export function createProductionEndpoints(api: Api) {
  const { client, call, upload } = api.http;
  const org = (org_id: string) => ({ path: { org_id } });
  const inRequest = (org_id: string, request_id: string) => ({ path: { org_id, request_id } });
  const inJob = (org_id: string, job_id: string) => ({ path: { org_id, job_id } });
  const inReview = (org_id: string, review_id: string) => ({ path: { org_id, review_id } });
  const inDelivery = (org_id: string, delivery_id: string) => ({ path: { org_id, delivery_id } });
  const blob = "blob" as const;

  return {
    deleted: {
      /** Personal projects, or the projects and library files of an organisation. */
      list: (org_id?: string) =>
        call(() =>
          client.GET("/deleted", { params: { query: org_id === undefined ? {} : { org_id } } }),
        ),
      restore: (body: S["DeletedRef"]) => call(() => client.POST("/deleted/restore", { body })),
      erase: (body: S["DeletedRef"]) => call(() => client.POST("/deleted/erase", { body })),
      organisations: () => call(() => client.GET("/deleted/organisations")),
      restoreOrganisation: (org_id: string) =>
        call(() => client.POST("/deleted/organisations/{org_id}/restore", { params: org(org_id) })),
      eraseOrganisation: (org_id: string, password: string) =>
        call(() =>
          client.POST("/deleted/organisations/{org_id}/erase", {
            params: org(org_id),
            body: { password },
          }),
        ),
    },
    securityLog: (org_id: string, kind: string[], cursor?: string) =>
      call(() =>
        client.GET("/orgs/{org_id}/security-log", {
          params: { path: { org_id }, query: { kind, ...(cursor && { cursor }) } },
        }),
      ),
    /** The last tries at this account. */
    signIns: () => call(() => client.GET("/auth/sign-ins")),
    takeouts: {
      list: (o: string) => call(() => client.GET("/orgs/{org_id}/takeouts", { params: org(o) })),
      ask: (o: string) => call(() => client.POST("/orgs/{org_id}/takeouts", { params: org(o) })),
      file: (org_id: string, takeout_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/takeouts/{takeout_id}/file", {
            params: { path: { org_id, takeout_id } },
            parseAs: blob,
          }),
        ),
      remove: (org_id: string, takeout_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/takeouts/{takeout_id}", {
            params: { path: { org_id, takeout_id } },
          }),
        ),
      /** Links of clients that stop working when the organisation goes. */
      clientLinks: (o: string) =>
        call(() => client.GET("/orgs/{org_id}/client-links", { params: org(o) })),
      /** Review links that stop working when the project goes. */
      reviewLinks: (project_id: string) =>
        call(() =>
          client.GET("/projects/{project_id}/client-links", { params: { path: { project_id } } }),
        ),
    },
    templates: {
      list: (o: string) =>
        call(() => client.GET("/orgs/{org_id}/brief-templates", { params: org(o) })),
      create: (o: string, name: string, content: BriefContent) =>
        call(() =>
          client.POST("/orgs/{org_id}/brief-templates", {
            params: org(o),
            body: { name, content: content as S["BriefContent"] },
          }),
        ),
      update: (org_id: string, template_id: string, name: string, content: BriefContent) =>
        call(() =>
          client.PUT("/orgs/{org_id}/brief-templates/{template_id}", {
            params: { path: { org_id, template_id } },
            body: { name, content: content as S["BriefContent"] },
          }),
        ),
      remove: (org_id: string, template_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/brief-templates/{template_id}", {
            params: { path: { org_id, template_id } },
          }),
        ),
    },

    requests: {
      list: (o: string, query: NonNullable<operations["requests_list"]["parameters"]["query"]>) =>
        call(() => client.GET("/orgs/{org_id}/requests", { params: { ...org(o), query } })),
      get: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/requests/{request_id}", { params: inRequest(o, id) }),
        ),
      create: (o: string, body: RequestCreate) =>
        call(() =>
          client.POST("/orgs/{org_id}/requests", {
            params: org(o),
            body: body as S["RequestCreate"],
          }),
        ),
      accept: (o: string, id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/requests/{request_id}/accept", { params: inRequest(o, id) }),
        ),
      decline: (o: string, id: string, reason: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/requests/{request_id}/decline", {
            params: inRequest(o, id),
            body: { reason },
          }),
        ),
      withdraw: (o: string, id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/requests/{request_id}/withdraw", {
            params: inRequest(o, id),
          }),
        ),
      brief: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/requests/{request_id}/brief", { params: inRequest(o, id) }),
        ),
      putBrief: (o: string, id: string, content: BriefContent) =>
        call(() =>
          client.PUT("/orgs/{org_id}/requests/{request_id}/brief", {
            params: inRequest(o, id),
            body: content as S["BriefContent"],
          }),
        ),
      attachments: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/requests/{request_id}/attachments", {
            params: inRequest(o, id),
          }),
        ),
      attach: (o: string, id: string, file: File, options?: UploadOptions) => {
        const form = new FormData();
        form.append("file", file);
        return upload<Attachment>(`/orgs/${o}/requests/${id}/attachments`, form, options);
      },
      attachment: (org_id: string, request_id: string, attachment_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/requests/{request_id}/attachments/{attachment_id}", {
            params: { path: { org_id, request_id, attachment_id } },
            parseAs: blob,
          }),
        ),
    },

    jobs: {
      list: (o: string, query: JobQuery) =>
        call(() => client.GET("/orgs/{org_id}/jobs", { params: { ...org(o), query } })),
      get: (o: string, id: string) =>
        call(() => client.GET("/orgs/{org_id}/jobs/{job_id}", { params: inJob(o, id) })),
      create: (o: string, body: JobCreate) =>
        call(() =>
          client.POST("/orgs/{org_id}/jobs", { params: org(o), body: body as S["JobCreate"] }),
        ),
      update: (o: string, id: string, body: JobUpdate) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/jobs/{job_id}", {
            params: inJob(o, id),
            body: body as S["JobUpdate"],
          }),
        ),
      move: (o: string, id: string, to: JobStatus, version: number) =>
        call(() =>
          client.POST("/orgs/{org_id}/jobs/{job_id}/transition", {
            params: inJob(o, id),
            body: { to, version },
          }),
        ),
      project: (o: string, id: string, body: S["JobProjectIn"]) =>
        call(() =>
          client.POST("/orgs/{org_id}/jobs/{job_id}/project", { params: inJob(o, id), body }),
        ),
      brief: (o: string, id: string) =>
        call(() => client.GET("/orgs/{org_id}/jobs/{job_id}/brief", { params: inJob(o, id) })),
      putBrief: (o: string, id: string, content: BriefContent) =>
        call(() =>
          client.PUT("/orgs/{org_id}/jobs/{job_id}/brief", {
            params: inJob(o, id),
            body: content as S["BriefContent"],
          }),
        ),
      workload: (o: string) =>
        call(() => client.GET("/orgs/{org_id}/workload", { params: org(o) })),
    },

    tasks: {
      list: (o: string, job: string) =>
        call(() => client.GET("/orgs/{org_id}/jobs/{job_id}/tasks", { params: inJob(o, job) })),
      create: (o: string, job: string, body: Body<S["TaskCreate"], "title">) =>
        call(() =>
          client.POST("/orgs/{org_id}/jobs/{job_id}/tasks", {
            params: inJob(o, job),
            body: body as S["TaskCreate"],
          }),
        ),
      update: (org_id: string, job_id: string, task_id: string, body: S["TaskUpdate"]) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/jobs/{job_id}/tasks/{task_id}", {
            params: { path: { org_id, job_id, task_id } },
            body,
          }),
        ),
      remove: (org_id: string, job_id: string, task_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/jobs/{job_id}/tasks/{task_id}", {
            params: { path: { org_id, job_id, task_id } },
          }),
        ),
    },

    discussion: {
      list: (o: string, job: string) =>
        call(() => client.GET("/orgs/{org_id}/jobs/{job_id}/comments", { params: inJob(o, job) })),
      add: (o: string, job: string, body: string, mentions: string[]) =>
        call(() =>
          client.POST("/orgs/{org_id}/jobs/{job_id}/comments", {
            params: inJob(o, job),
            body: { body, mentions },
          }),
        ),
      edit: (org_id: string, job_id: string, comment_id: string, body: string, m: string[]) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/jobs/{job_id}/comments/{comment_id}", {
            params: { path: { org_id, job_id, comment_id } },
            body: { body, mentions: m },
          }),
        ),
      remove: (org_id: string, job_id: string, comment_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/jobs/{job_id}/comments/{comment_id}", {
            params: { path: { org_id, job_id, comment_id } },
          }),
        ),
    },

    procedures: {
      list: (o: string) => call(() => client.GET("/orgs/{org_id}/procedures", { params: org(o) })),
      create: (o: string, body: ProcedureInput) =>
        call(() =>
          client.POST("/orgs/{org_id}/procedures", {
            params: org(o),
            body: body as S["ProcedureIn"],
          }),
        ),
      update: (org_id: string, procedure_id: string, body: ProcedureInput) =>
        call(() =>
          client.PUT("/orgs/{org_id}/procedures/{procedure_id}", {
            params: { path: { org_id, procedure_id } },
            body: body as S["ProcedureIn"],
          }),
        ),
      remove: (org_id: string, procedure_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/procedures/{procedure_id}", {
            params: { path: { org_id, procedure_id } },
          }),
        ),
      run: (org_id: string, procedure_id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/procedures/{procedure_id}/run", {
            params: { path: { org_id, procedure_id } },
          }),
        ),
    },

    reviews: {
      list: (o: string, query: NonNullable<operations["reviews_list"]["parameters"]["query"]>) =>
        call(() => client.GET("/orgs/{org_id}/reviews", { params: { ...org(o), query } })),
      get: (o: string, id: string) =>
        call(() => client.GET("/orgs/{org_id}/reviews/{review_id}", { params: inReview(o, id) })),
      create: (o: string, body: ReviewCreate) =>
        call(() =>
          client.POST("/orgs/{org_id}/reviews", {
            params: org(o),
            body: body as S["ReviewCreate"],
          }),
        ),
      /** A rendered film that arrived in pieces, for the review that is opened next. */
      addFilm: (o: string, body: S["FilmCreate"]) =>
        call(() => client.POST("/orgs/{org_id}/reviews/films", { params: org(o), body })),
      /** What clients see of a review, drawn by `reviews/view`. */
      addView: (
        o: string,
        body: { upload_id: string } & (
          | { project_id: string; revision: number }
          | { review_id: string }
        ),
      ) => call(() => client.POST("/orgs/{org_id}/reviews/views", { params: org(o), body })),
      /** Reviews whose links show nothing until that is done. */
      waiting: (o: string) =>
        call(() => client.GET("/orgs/{org_id}/reviews/waiting", { params: org(o) })),
      /** An address for the player, good for a short time. `ticket`: the one it has. */
      film: (org_id: string, review_id: string, film_id: string, ticket: string | null) =>
        call(() =>
          client.POST("/orgs/{org_id}/reviews/{review_id}/films/{film_id}/ticket", {
            params: { path: { org_id, review_id, film_id } },
            body: { ticket },
          }),
        ),
      document: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/reviews/{review_id}/document", { params: inReview(o, id) }),
        ),
      earlierComments: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/reviews/{review_id}/earlier-comments", {
            params: inReview(o, id),
          }),
        ),
      decide: (o: string, id: string, decision: S["DecisionIn"]["decision"], note: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/reviews/{review_id}/decision", {
            params: inReview(o, id),
            body: { decision, note },
          }),
        ),
      newRound: (o: string, id: string, body: Partial<S["RoundCreate"]>) =>
        call(() =>
          client.POST("/orgs/{org_id}/reviews/{review_id}/rounds", {
            params: inReview(o, id),
            body: body as S["RoundCreate"],
          }),
        ),
      cancel: (o: string, id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/reviews/{review_id}/cancel", { params: inReview(o, id) }),
        ),
      comments: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/reviews/{review_id}/comments", { params: inReview(o, id) }),
        ),
      comment: (o: string, id: string, body: ReviewCommentInput) =>
        call(() =>
          client.POST("/orgs/{org_id}/reviews/{review_id}/comments", {
            params: inReview(o, id),
            body: body as S["CommentIn"],
          }),
        ),
      editComment: (org_id: string, review_id: string, comment_id: string, body: string) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/reviews/{review_id}/comments/{comment_id}", {
            params: { path: { org_id, review_id, comment_id } },
            body: { body },
          }),
        ),
      removeComment: (org_id: string, review_id: string, comment_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/reviews/{review_id}/comments/{comment_id}", {
            params: { path: { org_id, review_id, comment_id } },
          }),
        ),
      resolve: (org_id: string, review_id: string, comment_id: string, resolved: boolean) =>
        call(() =>
          client.POST("/orgs/{org_id}/reviews/{review_id}/comments/{comment_id}/resolve", {
            params: { path: { org_id, review_id, comment_id } },
            body: { resolved },
          }),
        ),
      links: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/reviews/{review_id}/links", { params: inReview(o, id) }),
        ),
      link: (o: string, id: string, body: LinkCreate) =>
        call(() =>
          client.POST("/orgs/{org_id}/reviews/{review_id}/links", {
            params: inReview(o, id),
            body: body as S["LinkCreate"],
          }),
        ),
    },

    openLinks: (org_id: string) =>
      call(() => client.GET("/orgs/{org_id}/open-links", { params: { path: { org_id } } })),
    revokeLink: (org_id: string, link_id: string) =>
      call(() =>
        client.DELETE("/orgs/{org_id}/share-links/{link_id}", {
          params: { path: { org_id, link_id } },
        }),
      ),

    deliveries: {
      list: (o: string, query: NonNullable<operations["deliveries_list"]["parameters"]["query"]>) =>
        call(() => client.GET("/orgs/{org_id}/deliveries", { params: { ...org(o), query } })),
      get: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/deliveries/{delivery_id}", { params: inDelivery(o, id) }),
        ),
      create: (o: string, body: DeliveryCreate) =>
        call(() =>
          client.POST("/orgs/{org_id}/deliveries", {
            params: org(o),
            body: body as S["DeliveryCreate"],
          }),
        ),
      update: (o: string, id: string, body: Partial<S["DeliveryUpdate"]>) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/deliveries/{delivery_id}", {
            params: inDelivery(o, id),
            body: body as S["DeliveryUpdate"],
          }),
        ),
      remove: (o: string, id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/deliveries/{delivery_id}", { params: inDelivery(o, id) }),
        ),
      addItem: (o: string, id: string, file: File, f: ItemFields, options?: UploadOptions) => {
        const form = new FormData();
        for (const [key, value] of Object.entries(f)) {
          if (value !== undefined && value !== null && value !== "") form.append(key, `${value}`);
        }
        form.append("file", file);
        return upload<DeliveryItem>(`/orgs/${o}/deliveries/${id}/items`, form, options);
      },
      /** A file that was sent in pieces before. */
      addUploaded: (o: string, id: string, upload_id: string, f: ItemFields) =>
        call(() =>
          client.POST("/orgs/{org_id}/deliveries/{delivery_id}/items/from-upload", {
            params: inDelivery(o, id),
            body: { page_ids: [], ...f, upload_id } as S["ItemFromUpload"],
          }),
        ),
      /** What the server cannot draw itself: a page of a PDF, a still of a film. */
      setPreview: (o: string, id: string, item: string, picture: Blob) => {
        const form = new FormData();
        form.append("file", new File([picture], "preview.png", { type: picture.type }));
        return call(() =>
          client.PUT("/orgs/{org_id}/deliveries/{delivery_id}/items/{item_id}/preview", {
            params: { path: { org_id: o, delivery_id: id, item_id: item } },
            body: form as unknown as { file: string },
            bodySerializer: (body: unknown) => body as FormData,
          }),
        );
      },
      preview: (org_id: string, delivery_id: string, item_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/deliveries/{delivery_id}/items/{item_id}/preview", {
            params: { path: { org_id, delivery_id, item_id } },
            parseAs: blob,
          }),
        ),
      find: (org_id: string, sha256: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/deliveries/by-hash/{sha256}", {
            params: { path: { org_id, sha256 } },
          }),
        ),
      files: (o: string, query: DeliveredQuery, signal?: AbortSignal) =>
        call(() =>
          client.GET("/orgs/{org_id}/deliveries/files", {
            params: { ...org(o), query },
            ...(signal && { signal }),
          }),
        ),
      outdated: (o: string, query: { project_id?: string } = {}) =>
        call(() =>
          client.GET("/orgs/{org_id}/deliveries/outdated", { params: { ...org(o), query } }),
        ),
      reissue: (o: string, item_ids: string[]) =>
        call(() =>
          client.POST("/orgs/{org_id}/deliveries/reissue", { params: org(o), body: { item_ids } }),
        ),
      sendTogether: (o: string, body: Body<S["SendTogetherIn"], "delivery_ids">) =>
        call(() =>
          client.POST("/orgs/{org_id}/deliveries/send-together", {
            params: org(o),
            body: body as S["SendTogetherIn"],
          }),
        ),
      leaveOut: (org_id: string, delivery_id: string, item_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/deliveries/{delivery_id}/renewals/{item_id}", {
            params: { path: { org_id, delivery_id, item_id } },
          }),
        ),
      /** The design a file was made from; with `today`, that design as it is now. */
      source: (org_id: string, delivery_id: string, item_id: string, today = false) =>
        call(() =>
          client.GET("/orgs/{org_id}/deliveries/{delivery_id}/items/{item_id}/source", {
            params: { path: { org_id, delivery_id, item_id }, query: { today } },
          }),
        ),
      intended: (org_id: string, delivery_id: string, item_id: string, intended: boolean) =>
        call(() =>
          client.PUT("/orgs/{org_id}/deliveries/{delivery_id}/items/{item_id}/intended", {
            params: { path: { org_id, delivery_id, item_id } },
            body: { intended },
          }),
        ),
      removeItem: (org_id: string, delivery_id: string, item_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/deliveries/{delivery_id}/items/{item_id}", {
            params: { path: { org_id, delivery_id, item_id } },
          }),
        ),
      item: (org_id: string, delivery_id: string, item_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/deliveries/{delivery_id}/items/{item_id}/download", {
            params: { path: { org_id, delivery_id, item_id } },
            parseAs: blob,
          }),
        ),
      archive: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/deliveries/{delivery_id}/archive", {
            params: inDelivery(o, id),
            parseAs: blob,
          }),
        ),
      ready: (o: string, id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/deliveries/{delivery_id}/ready", {
            params: inDelivery(o, id),
          }),
        ),
      send: (o: string, id: string, body: Partial<S["SendIn"]>) =>
        call(() =>
          client.POST("/orgs/{org_id}/deliveries/{delivery_id}/send", {
            params: inDelivery(o, id),
            body: body as S["SendIn"],
          }),
        ),
      links: (o: string, id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/deliveries/{delivery_id}/links", {
            params: inDelivery(o, id),
          }),
        ),
      link: (o: string, id: string, body: LinkCreate) =>
        call(() =>
          client.POST("/orgs/{org_id}/deliveries/{delivery_id}/links", {
            params: inDelivery(o, id),
            body: body as S["LinkCreate"],
          }),
        ),
    },

    presets: {
      list: (o: string) =>
        call(() => client.GET("/orgs/{org_id}/export-presets", { params: org(o) })),
      create: (o: string, body: PresetInput) =>
        call(() =>
          client.POST("/orgs/{org_id}/export-presets", {
            params: org(o),
            body: body as S["PresetIn"],
          }),
        ),
      remove: (org_id: string, preset_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/export-presets/{preset_id}", {
            params: { path: { org_id, preset_id } },
          }),
        ),
    },

    search: (o: string, q: string) =>
      call(() =>
        client.GET("/orgs/{org_id}/search", { params: { ...org(o), query: { q, limit: 30 } } }),
      ),
    preferences: () => call(() => client.GET("/notifications/preferences")),
    setPreferences: (body: Record<string, Partial<S["Preference"]>>) =>
      call(() =>
        client.PUT("/notifications/preferences", {
          body: body as Record<string, S["PreferencePatch"]>,
        }),
      ),
  };
}
