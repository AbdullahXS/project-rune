/**
 * Typed calls for organisations, the resource library and account security. Every one goes through
 * the shared client, so refresh, auth headers and the error shape are decided in one place.
 */
import type { Api } from "./client.ts";
import type { ApiResult } from "./errors.ts";
import type { components, operations } from "./schema";
import type { UploadOptions } from "./upload.ts";

type S = components["schemas"];
/** The generator marks fields with server defaults as required; only `K` really is. */
type Body<T, K extends keyof T> = Pick<T, K> & Partial<Omit<T, K>>;

export type Org = S["OrgOut"];
export type OrgCreate = Body<S["OrgCreate"], "name">;
export type OrgUpdate = S["OrgUpdate"];
export type Role = Org["role"];
export type Member = S["MemberOut"];
export type Invitation = S["InvitationOut"];
export type InvitationCreate = Body<S["InvitationCreate"], "email">;
export type InvitationCreated = S["InvitationCreated"];
export type InvitationPreview = S["InvitationPreview"];
export type Team = S["TeamOut"];
export type Client = S["ClientOut"];
export type ClientCreate = Body<S["ClientCreate"], "name">;
export type ClientUpdate = S["ClientUpdate"];
export type Workspace = S["WorkspaceOut"];
export type Level = Workspace["level"];
export type Grant = S["GrantOut"];
export type Resource = S["ResourceOut"];
export type ResourceCreated = S["ResourceCreated"];
export type ResourceUpdate = S["ResourceUpdate"];
export type ResourceKind = Resource["kind"];
export type Folder = S["FolderOut"];
export type Collection = S["CollectionOut"];
export type Usage = S["UsageOut"];
export type DuplicateGroup = S["DuplicateGroup"];
export type Activity = S["ActivityOut"];
export type Notification = S["NotificationOut"];
export type Capabilities = S["Capabilities"];
export type Session = S["SessionOut"];
export type MfaStatus = S["MfaStatus"];
export type MfaSetup = S["MfaSetup"];

export type ResourceQuery = NonNullable<operations["resources_search"]["parameters"]["query"]>;

export interface ResourceUploadFields {
  name?: string;
  workspace_id?: string | null;
  folder_id?: string | null;
  tags?: string[];
  description?: string;
  license?: string;
  source_url?: string;
}

export function createEndpoints(api: Api) {
  const { client, call, upload } = api.http;
  const org = (org_id: string) => ({ path: { org_id } });

  return {
    capabilities: () => call(() => client.GET("/capabilities")),

    orgs: {
      list: () => call(() => client.GET("/orgs")),
      get: (id: string) => call(() => client.GET("/orgs/{org_id}", { params: org(id) })),
      create: (body: OrgCreate) =>
        call(() => client.POST("/orgs", { body: body as S["OrgCreate"] })),
      update: (id: string, body: OrgUpdate) =>
        call(() => client.PATCH("/orgs/{org_id}", { params: org(id), body })),
      remove: (id: string) => call(() => client.DELETE("/orgs/{org_id}", { params: org(id) })),
      leave: (id: string) => call(() => client.POST("/orgs/{org_id}/leave", { params: org(id) })),
    },

    members: {
      list: (id: string) => call(() => client.GET("/orgs/{org_id}/members", { params: org(id) })),
      update: (org_id: string, user_id: string, body: S["MemberUpdate"]) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/members/{user_id}", {
            params: { path: { org_id, user_id } },
            body,
          }),
        ),
      /** `links`: what happens to the links they made for clients. Kept ones are told about. */
      remove: (org_id: string, user_id: string, links?: "keep" | "end") =>
        call(() =>
          client.DELETE("/orgs/{org_id}/members/{user_id}", {
            params: { path: { org_id, user_id }, query: { links } },
          }),
        ),
    },

    invitations: {
      list: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/invitations", { params: org(id) })),
      create: (id: string, body: InvitationCreate) =>
        call(() =>
          client.POST("/orgs/{org_id}/invitations", {
            params: org(id),
            body: body as S["InvitationCreate"],
          }),
        ),
      revoke: (org_id: string, invitation_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/invitations/{invitation_id}", {
            params: { path: { org_id, invitation_id } },
          }),
        ),
      preview: (token: string) =>
        call(() => client.POST("/invitations/preview", { body: { token } })),
      accept: (token: string) =>
        call(() => client.POST("/invitations/accept", { body: { token } })),
    },

    teams: {
      list: (id: string) => call(() => client.GET("/orgs/{org_id}/teams", { params: org(id) })),
      create: (id: string, body: Body<S["TeamCreate"], "name">) =>
        call(() =>
          client.POST("/orgs/{org_id}/teams", {
            params: org(id),
            body: body as S["TeamCreate"],
          }),
        ),
      update: (org_id: string, team_id: string, body: S["TeamUpdate"]) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/teams/{team_id}", {
            params: { path: { org_id, team_id } },
            body,
          }),
        ),
      remove: (org_id: string, team_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/teams/{team_id}", {
            params: { path: { org_id, team_id } },
          }),
        ),
      members: (org_id: string, team_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/teams/{team_id}/members", {
            params: { path: { org_id, team_id } },
          }),
        ),
      addMember: (org_id: string, team_id: string, user_id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/teams/{team_id}/members", {
            params: { path: { org_id, team_id } },
            body: { user_id },
          }),
        ),
      removeMember: (org_id: string, team_id: string, user_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/teams/{team_id}/members/{user_id}", {
            params: { path: { org_id, team_id, user_id } },
          }),
        ),
    },

    clients: {
      list: (id: string) => call(() => client.GET("/orgs/{org_id}/clients", { params: org(id) })),
      get: (org_id: string, client_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/clients/{client_id}", {
            params: { path: { org_id, client_id } },
          }),
        ),
      create: (id: string, body: ClientCreate) =>
        call(() =>
          client.POST("/orgs/{org_id}/clients", {
            params: org(id),
            body: body as S["ClientCreate"],
          }),
        ),
      update: (org_id: string, client_id: string, body: ClientUpdate) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/clients/{client_id}", {
            params: { path: { org_id, client_id } },
            body,
          }),
        ),
      remove: (org_id: string, client_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/clients/{client_id}", {
            params: { path: { org_id, client_id } },
          }),
        ),
    },

    workspaces: {
      list: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/workspaces", { params: org(id) })),
      create: (id: string, body: Body<S["WorkspaceCreate"], "name">) =>
        call(() =>
          client.POST("/orgs/{org_id}/workspaces", {
            params: org(id),
            body: body as S["WorkspaceCreate"],
          }),
        ),
      update: (org_id: string, workspace_id: string, body: S["WorkspaceUpdate"]) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/workspaces/{workspace_id}", {
            params: { path: { org_id, workspace_id } },
            body,
          }),
        ),
      grants: (org_id: string, workspace_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/workspaces/{workspace_id}/grants", {
            params: { path: { org_id, workspace_id } },
          }),
        ),
      setGrant: (org_id: string, workspace_id: string, user_id: string, level: Level) =>
        call(() =>
          client.PUT("/orgs/{org_id}/workspaces/{workspace_id}/grants/{user_id}", {
            params: { path: { org_id, workspace_id, user_id } },
            body: { level },
          }),
        ),
      removeGrant: (org_id: string, workspace_id: string, user_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/workspaces/{workspace_id}/grants/{user_id}", {
            params: { path: { org_id, workspace_id, user_id } },
          }),
        ),
    },

    resources: {
      search: (id: string, query: ResourceQuery) =>
        call(() => client.GET("/orgs/{org_id}/resources", { params: { ...org(id), query } })),
      get: (org_id: string, resource_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/resources/{resource_id}", {
            params: { path: { org_id, resource_id } },
          }),
        ),
      upload: (
        id: string,
        file: File,
        fields: ResourceUploadFields,
        options?: UploadOptions,
      ): Promise<ApiResult<ResourceCreated>> => {
        const form = new FormData();
        for (const [name, value] of Object.entries(fields)) {
          const text = Array.isArray(value) ? value.join(",") : value;
          if (text) form.append(name, text);
        }
        form.append("file", file, file.name);
        return upload(`/orgs/${encodeURIComponent(id)}/resources`, form, options);
      },
      update: (org_id: string, resource_id: string, body: ResourceUpdate) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/resources/{resource_id}", {
            params: { path: { org_id, resource_id } },
            body,
          }),
        ),
      remove: (org_id: string, resource_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/resources/{resource_id}", {
            params: { path: { org_id, resource_id } },
          }),
        ),
      duplicates: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/resources/duplicates", { params: org(id) })),
      usage: (org_id: string, resource_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/resources/{resource_id}/usage", {
            params: { path: { org_id, resource_id } },
          }),
        ),
      download: (org_id: string, resource_id: string) =>
        call(
          () =>
            client.GET("/orgs/{org_id}/resources/{resource_id}/download", {
              params: { path: { org_id, resource_id } },
              parseAs: "blob",
            }) as Promise<{ data?: Blob; error?: unknown; response: Response }>,
        ),
      thumbnail: (org_id: string, resource_id: string) =>
        call(
          () =>
            client.GET("/orgs/{org_id}/resources/{resource_id}/thumbnail", {
              params: { path: { org_id, resource_id } },
              parseAs: "blob",
            }) as Promise<{ data?: Blob; error?: unknown; response: Response }>,
        ),
    },

    folders: {
      list: (id: string) => call(() => client.GET("/orgs/{org_id}/folders", { params: org(id) })),
      create: (id: string, body: Body<S["FolderCreate"], "name">) =>
        call(() =>
          client.POST("/orgs/{org_id}/folders", {
            params: org(id),
            body: body as S["FolderCreate"],
          }),
        ),
      update: (org_id: string, folder_id: string, body: S["FolderUpdate"]) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/folders/{folder_id}", {
            params: { path: { org_id, folder_id } },
            body,
          }),
        ),
      remove: (org_id: string, folder_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/folders/{folder_id}", {
            params: { path: { org_id, folder_id } },
          }),
        ),
    },

    collections: {
      list: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/collections", { params: org(id) })),
      create: (id: string, body: Body<S["CollectionCreate"], "name">) =>
        call(() =>
          client.POST("/orgs/{org_id}/collections", {
            params: org(id),
            body: body as S["CollectionCreate"],
          }),
        ),
      update: (org_id: string, collection_id: string, body: S["CollectionUpdate"]) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/collections/{collection_id}", {
            params: { path: { org_id, collection_id } },
            body,
          }),
        ),
      remove: (org_id: string, collection_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/collections/{collection_id}", {
            params: { path: { org_id, collection_id } },
          }),
        ),
      add: (org_id: string, collection_id: string, resource_id: string) =>
        call(() =>
          client.PUT("/orgs/{org_id}/collections/{collection_id}/items/{resource_id}", {
            params: { path: { org_id, collection_id, resource_id } },
          }),
        ),
      removeItem: (org_id: string, collection_id: string, resource_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/collections/{collection_id}/items/{resource_id}", {
            params: { path: { org_id, collection_id, resource_id } },
          }),
        ),
    },

    storageUsage: (id: string) =>
      call(() => client.GET("/orgs/{org_id}/storage-usage", { params: org(id) })),

    onboarding: (id: string) =>
      call(() => client.GET("/orgs/{org_id}/onboarding", { params: org(id) })),

    billing: {
      plan: (id: string) => call(() => client.GET("/orgs/{org_id}/plan", { params: org(id) })),
      portal: (id: string) =>
        call(() => client.POST("/orgs/{org_id}/billing/portal", { params: org(id) })),
      checkout: (id: string, plan: S["CheckoutIn"]["plan"]) =>
        call(() =>
          client.POST("/orgs/{org_id}/billing/checkout", { params: org(id), body: { plan } }),
        ),
    },

    sso: {
      /** POST, so the CSRF header applies and no other site can begin a sign-in. */
      start: (id: string) =>
        call(() => client.POST("/auth/oidc/{org_id}/start", { params: org(id) })),
      link: (id: string) => call(() => client.POST("/orgs/{org_id}/sso/link", { params: org(id) })),
    },

    integrations: {
      connections: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/integrations", { params: org(id) })),
      saveChat: (
        org_id: string,
        kind: "slack" | "teams" | "discord",
        body: Body<S["ChatIn"], "events">,
      ) =>
        call(() =>
          client.PUT("/orgs/{org_id}/integrations/chat/{kind}", {
            params: { path: { org_id, kind } },
            body: body as S["ChatIn"],
          }),
        ),
      saveS3: (id: string, body: Body<S["S3In"], "endpoint" | "bucket" | "access_key_id">) =>
        call(() =>
          client.PUT("/orgs/{org_id}/integrations/s3_export", {
            params: org(id),
            body: body as S["S3In"],
          }),
        ),
      saveSso: (id: string, body: Body<S["OidcIn"], "issuer" | "client_id" | "domains">) =>
        call(() =>
          client.PUT("/orgs/{org_id}/integrations/oidc", {
            params: org(id),
            body: body as S["OidcIn"],
          }),
        ),
      testConnection: (org_id: string, kind: S["IntegrationOut"]["kind"]) =>
        call(() =>
          client.POST("/orgs/{org_id}/integrations/{kind}/test", {
            params: { path: { org_id, kind } },
          }),
        ),
      removeConnection: (org_id: string, kind: S["IntegrationOut"]["kind"]) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/integrations/{kind}", {
            params: { path: { org_id, kind } },
          }),
        ),
      exportDelivery: (org_id: string, delivery_id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/integrations/s3_export/deliveries/{delivery_id}", {
            params: { path: { org_id, delivery_id } },
          }),
        ),
      keys: (id: string) => call(() => client.GET("/orgs/{org_id}/api-keys", { params: org(id) })),
      scopes: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/api-keys/scopes", { params: org(id) })),
      createKey: (
        org_id: string,
        body: {
          name: string;
          scopes: string[];
          workspace_ids: string[] | null;
          expires_in_days: number | null;
        },
      ) =>
        call(() => client.POST("/orgs/{org_id}/api-keys", { params: { path: { org_id } }, body })),
      revokeKey: (org_id: string, key_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/api-keys/{key_id}", {
            params: { path: { org_id, key_id } },
          }),
        ),
      webhooks: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/webhooks", { params: org(id) })),
      events: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/webhooks/events", { params: org(id) })),
      createWebhook: (
        org_id: string,
        body: { url: string; events: string[]; description: string },
      ) =>
        call(() => client.POST("/orgs/{org_id}/webhooks", { params: { path: { org_id } }, body })),
      updateWebhook: (
        org_id: string,
        webhook_id: string,
        body: { url?: string; events?: string[]; description?: string; active?: boolean },
      ) =>
        call(() =>
          client.PATCH("/orgs/{org_id}/webhooks/{webhook_id}", {
            params: { path: { org_id, webhook_id } },
            body,
          }),
        ),
      removeWebhook: (org_id: string, webhook_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/webhooks/{webhook_id}", {
            params: { path: { org_id, webhook_id } },
          }),
        ),
      rotateSecret: (org_id: string, webhook_id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/webhooks/{webhook_id}/rotate-secret", {
            params: { path: { org_id, webhook_id } },
          }),
        ),
      testWebhook: (org_id: string, webhook_id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/webhooks/{webhook_id}/test", {
            params: { path: { org_id, webhook_id } },
          }),
        ),
      deliveries: (org_id: string, webhook_id: string, cursor?: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/webhooks/{webhook_id}/deliveries", {
            params: { path: { org_id, webhook_id }, query: { ...(cursor && { cursor }) } },
          }),
        ),
      redeliver: (org_id: string, webhook_id: string, delivery_id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/webhooks/{webhook_id}/deliveries/{delivery_id}/redeliver", {
            params: { path: { org_id, webhook_id, delivery_id } },
          }),
        ),
      catalogue: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/extensions/catalogue", { params: org(id) })),
      installed: (id: string) =>
        call(() => client.GET("/orgs/{org_id}/extensions", { params: org(id) })),
      install: (org_id: string, extension_id: string, accepted_permissions: string[]) =>
        call(() =>
          client.POST("/orgs/{org_id}/extensions", {
            params: { path: { org_id } },
            body: { extension_id, accepted_permissions },
          }),
        ),
      update: (org_id: string, extension_id: string, accepted_permissions: string[]) =>
        call(() =>
          client.POST("/orgs/{org_id}/extensions/{extension_id}/update", {
            params: { path: { org_id, extension_id } },
            body: { accepted_permissions },
          }),
        ),
      setEnabled: (org_id: string, extension_id: string, enabled: boolean) => {
        const params = { path: { org_id, extension_id } };
        return call(() =>
          enabled
            ? client.POST("/orgs/{org_id}/extensions/{extension_id}/enable", { params })
            : client.POST("/orgs/{org_id}/extensions/{extension_id}/disable", { params }),
        );
      },
      configure: (
        org_id: string,
        extension_id: string,
        config: Record<string, string | number | boolean | null>,
      ) =>
        call(() =>
          client.PUT("/orgs/{org_id}/extensions/{extension_id}/config", {
            params: { path: { org_id, extension_id } },
            body: config,
          }),
        ),
      uninstall: (org_id: string, extension_id: string) =>
        call(() =>
          client.DELETE("/orgs/{org_id}/extensions/{extension_id}", {
            params: { path: { org_id, extension_id } },
          }),
        ),
      package: (org_id: string, extension_id: string) =>
        call(() =>
          client.GET("/orgs/{org_id}/extensions/{extension_id}/package", {
            params: { path: { org_id, extension_id } },
          }),
        ),
      grant: (org_id: string, extension_id: string) =>
        call(() =>
          client.POST("/orgs/{org_id}/extensions/{extension_id}/token", {
            params: { path: { org_id, extension_id } },
          }),
        ),
    },

    activity: (id: string, limit = 30, cursor?: string) =>
      call(() =>
        client.GET("/orgs/{org_id}/activity", {
          params: { ...org(id), query: { limit, ...(cursor && { cursor }) } },
        }),
      ),

    notifications: {
      list: (limit = 30) =>
        call(() => client.GET("/notifications", { params: { query: { limit } } })),
      read: (notification_id: string) =>
        call(() =>
          client.POST("/notifications/{notification_id}/read", {
            params: { path: { notification_id } },
          }),
        ),
      readAll: () => call(() => client.POST("/notifications/read-all")),
    },

    account: {
      me: () => call(() => client.GET("/auth/me")),
      updateProfile: (display_name: string) =>
        call(() => client.PATCH("/auth/me", { body: { display_name } })),
      storage: () => call(() => client.GET("/auth/storage")),
      sessions: () => call(() => client.GET("/auth/sessions")),
      revokeSession: (session_id: string) =>
        call(() =>
          client.DELETE("/auth/sessions/{session_id}", { params: { path: { session_id } } }),
        ),
      revokeOtherSessions: () => call(() => client.DELETE("/auth/sessions")),
      changePassword: (current_password: string, new_password: string) =>
        call(() =>
          client.POST("/auth/password/change", { body: { current_password, new_password } }),
        ),
      forgotPassword: (email: string) =>
        call(() => client.POST("/auth/password/forgot", { body: { email } })),
      resetPassword: (token: string, password: string) =>
        call(() => client.POST("/auth/password/reset", { body: { token, password } })),
      requestVerification: () => call(() => client.POST("/auth/email/verify/request")),
      verifyEmail: (token: string) =>
        call(() => client.POST("/auth/email/verify", { body: { token } })),
      mfa: () => call(() => client.GET("/auth/mfa")),
      mfaSetup: (password: string) =>
        call(() => client.POST("/auth/mfa/setup", { body: { password } })),
      mfaEnable: (code: string) => call(() => client.POST("/auth/mfa/enable", { body: { code } })),
      mfaDisable: (password: string, code: string) =>
        call(() => client.POST("/auth/mfa/disable", { body: { password, code } })),
      recoveryCodes: (code: string) =>
        call(() => client.POST("/auth/mfa/recovery-codes", { body: { code } })),
      exportData: () => call(() => client.GET("/account/export")),
      remove: (password: string) =>
        call(() => client.POST("/account/delete", { body: { password } })),
    },
  };
}

export type Endpoints = ReturnType<typeof createEndpoints>;
