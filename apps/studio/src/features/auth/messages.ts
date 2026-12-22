import { type ApiError, fieldIssues } from "../../api/errors.ts";

export type AuthMode = "signIn" | "register";
export type AuthField = "email" | "password" | "displayName";

export interface AuthFeedback {
  form?: string;
  fields: Partial<Record<AuthField, string>>;
}

const FIELD_OF: Record<string, AuthField> = {
  email: "email",
  password: "password",
  display_name: "displayName",
};

const FIELD_TEXT: Record<AuthField, string> = {
  email: "Enter a valid email address.",
  password: "Use between 10 and 128 characters for the password.",
  displayName: "That name is too long (120 characters at most).",
};

/** Turns an API failure into plain-language text, attached to the field it concerns when known. */
export function authFeedback(error: ApiError, mode: AuthMode): AuthFeedback {
  switch (error.kind) {
    case "network":
      return {
        fields: {},
        form: "Can't reach the server. You can keep working offline and try again later.",
      };
    case "unauthorized":
      return { fields: {}, form: "That email and password don't match an account." };
    case "rate_limited":
      return { fields: {}, form: "Too many attempts. Wait a minute, then try again." };
    case "conflict":
      return {
        fields: { email: "An account with this email already exists. Try signing in instead." },
      };
    case "validation": {
      const fields: AuthFeedback["fields"] = {};
      for (const issue of fieldIssues(error)) {
        const field = FIELD_OF[issue.field];
        // Sign-in only requires a non-empty password; don't leak length rules there.
        if (field && !fields[field]) {
          fields[field] =
            mode === "signIn" && field === "password" ? "Enter your password." : FIELD_TEXT[field];
        }
      }
      return Object.keys(fields).length > 0
        ? { fields }
        : { fields: {}, form: "Check the details and try again." };
    }
    default:
      return { fields: {}, form: "Something went wrong on our side. Try again shortly." };
  }
}
