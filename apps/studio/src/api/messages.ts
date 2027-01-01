import { type ApiError, fieldIssues } from "./errors.ts";

/** One plain sentence per backend error code. */
const BY_CODE: Record<string, string> = {
  open_licences: "Some licences are unknown or have ended. Give a reason to send anyway.",
  already_replaced: "A newer version was sent in the meantime.",
  takeout_waiting: "An archive is being made already.",
  takeout_not_ready: "This archive isn't ready yet.",
  already_started: "Somebody is already preparing a new version.",
  design_moved: "The design was changed while the file was made. Try again.",
  no_source: "The design of this file is no longer there.",
  page_gone: "The page of this file was removed from the design.",
  renewals_missing: "Some files still have to be made again.",
  upload_incomplete: "Some parts of the file didn't arrive. Try again.",
  wrong_hash: "The file arrived damaged. Try again.",
  too_many_uploads: "Wait until the uploads under way are done.",
  archive_not_ready: "The download is still being packed. Try again in a moment.",
  bad_pattern: "That naming pattern has a placeholder or brace that isn't allowed.",
  delivery_sent: "A sent delivery can't be changed.",
  delivery_too_large: "That is more than one delivery can hold.",
  empty_delivery: "Add at least one file first.",
  identity_required: "Tell us your name and email address.",
  illegal_transition: "The job can't move there from where it is now.",
  not_ready: "Mark the delivery ready before sending it.",
  not_sent: "This delivery hasn't been sent yet.",
  project_exists: "This job already has a project.",
  consent_required: "Review and accept the permissions first.",
  already_subscribed: "Change the plan from Manage billing.",
  blocked_address: "That address isn't allowed.",
  bad_subscription: "This browser's answer can't be used. Try another browser.",
  push_needs_session: "Sign in again in this browser, then switch it on.",
  push_not_configured: "This server sends no notices when Rune is closed.",
  no_subscription: "There is no subscription to manage.",
  not_configured: "That isn't set up yet.",
  secret_required: "Enter the secret. It is needed the first time and when the address changes.",
  request_closed: "This request has already been dealt with.",
  review_closed: "This review is closed.",
  review_mismatch: "That review is of another project.",
  start_required: "Choose a start date for a repeating procedure.",
  too_many_items: "A delivery can't hold more files.",
  too_many_reviewers: "This link has been used by too many people.",
  unknown_timezone: "That time zone isn't recognised.",
  version_conflict:
    "Someone else changed this while you were editing. What you typed is still here; save again to apply it.",
  passcode_required: "This link needs a passcode.",
  wrong_passcode: "That passcode is not correct.",
  network: "Can't reach the server. Check your connection and try again.",
  already_member: "That person is already a member of this organisation.",
  bad_cursor: "That list changed while you were reading it. Reload and try again.",
  client_in_use: "This client still has workspaces, so it can't be deleted. Archive it instead.",
  csrf_failed: "The request was blocked for security. Reload the page and try again.",
  document_too_large: "This project is too large for the cloud.",
  design_too_large: "This design is too large to compare.",
  email_not_configured: "This server can't send email, so that isn't available.",
  email_taken: "An account with this email already exists.",
  empty_file: "That file is empty.",
  empty_update: "Nothing was changed.",
  folder_cycle: "A folder can't be moved inside itself.",
  folder_not_empty: "Empty the folder before deleting it.",
  folder_too_deep: "Folders can't be nested any deeper.",
  forbidden: "Your role doesn't allow this.",
  image_too_large: "The image dimensions are too large.",
  invalid_code: "That code isn't right. Check your authenticator app and try again.",
  invalid_credentials: "That email and password don't match an account.",
  rules_kept: "Your role cannot change the rules in this project.",
  invalid_document: "The project didn't pass the server's checks.",
  invalid_image: "That image couldn't be read. The file may be damaged.",
  invalid_refresh_token: "Your session ended. Sign in again.",
  invalid_svg: "That SVG couldn't be read.",
  invalid_token: "That link or session is no longer valid.",
  invalid_upload: "The upload was incomplete. Try again.",
  invitation_email_mismatch: "This invitation was made for a different email address.",
  invitation_unavailable: "This invitation has expired, was revoked, or was already used.",
  last_owner: "An organisation needs at least one active owner. Make someone else an owner first.",
  mfa_already_enabled: "Two-factor sign-in is already on.",
  mfa_locked: "Too many wrong codes. Wait a few minutes, then try again.",
  mfa_not_enabled: "Two-factor sign-in isn't on.",
  mfa_required: "Enter the code from your authenticator app.",
  mfa_setup_required: "Start the two-factor setup again.",
  name_taken: "That name is already in use.",
  not_authenticated: "You're signed out. Sign in to continue.",
  not_found: "That no longer exists, or you don't have access to it.",
  not_personal: "Only personal projects can be moved into a workspace.",
  payload_too_large: "The file is too large.",
  revision_conflict: "The cloud copy changed since you last synced.",
  slug_taken: "That didn't save. Try again.",
  sole_owner: "You are the only owner of an organisation. Transfer ownership or delete it first.",
  unsafe_svg: "That SVG contains scripts or external references, so it was refused.",
  unsupported_media_type: "That file type isn't allowed.",
  unsupported_type: "That file type isn't allowed.",
  workspace_archived: "This workspace is archived. Restore it to make changes.",
  workspace_mismatch: "That folder belongs to a different workspace.",
  wrong_password: "The password is incorrect.",
};

/** 402: the organisation's plan is full. Says which limit and how full it is. */
function planLimit(details: unknown): string {
  const d = (details ?? {}) as { plan?: unknown; limit?: unknown; used?: unknown; max?: unknown };
  const what = typeof d.limit === "string" ? d.limit.replaceAll("_", " ") : "resources";
  const plan = typeof d.plan === "string" ? `the ${d.plan} plan` : "your plan";
  if (typeof d.used !== "number" || typeof d.max !== "number")
    return `That isn't included in ${plan}.`;
  const show = (n: number) =>
    d.limit === "storage_bytes" ? `${Math.round(n / 1024 ** 2)} MB` : String(n);
  return `Plan limit reached: ${show(d.used)} of ${show(d.max)} ${
    d.limit === "storage_bytes" ? "storage" : what
  } on ${plan}.`;
}

/** 402 outside an organisation: whoever runs the server set how much one account may keep. */
function personalLimit(details: unknown): string {
  const d = (details ?? {}) as { max?: unknown };
  const max = typeof d.max === "number" ? ` The limit is ${Math.round(d.max / 1024 ** 2)} MB.` : "";
  return `Your storage on this server is full.${max} Delete something for good to make room.`;
}

function tooMany(details: unknown): string {
  const wait = Number((details as { retry_after?: unknown } | null)?.retry_after) || 60;
  const minutes = Math.ceil(wait / 60);
  return `Too many requests. Wait ${minutes === 1 ? "a minute" : `${minutes} minutes`}, then try again.`;
}

export function errorMessage(error: ApiError): string {
  if (error.code === "plan_limit") return planLimit(error.details);
  if (error.code === "storage_full") return personalLimit(error.details);
  if (error.code === "rate_limited") return tooMany(error.details);
  const known = BY_CODE[error.code];
  if (known) return known;
  switch (error.kind) {
    case "validation": {
      const first = fieldIssues(error)[0];
      return first
        ? `Check ${first.field.replaceAll("_", " ")}: ${first.message.replace(/^Value error, /, "")}.`
        : "Check the details and try again.";
    }
    case "unauthorized":
      return "You're signed out. Sign in to continue.";
    case "forbidden":
      return "Your role doesn't allow this.";
    case "not_found":
      return "That no longer exists, or you don't have access to it.";
    case "too_large":
      return "The file is too large.";
    case "rate_limited":
      return "Too many requests. Wait a minute, then try again.";
    case "server":
      return "The server had a problem. Try again shortly.";
    default:
      return "That didn't work. Try again.";
  }
}
