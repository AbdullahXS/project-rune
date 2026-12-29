import { describe, expect, it } from "vitest";
import { toApiError } from "../../api/errors.ts";
import { authFeedback } from "./messages.ts";

describe("authFeedback", () => {
  it("maps 422 field errors to the right field in plain language", () => {
    const err = toApiError(422, {
      error: {
        code: "validation_error",
        message: "Request validation failed",
        details: [
          {
            loc: ["body", "password"],
            msg: "String should have at least 10 characters",
            type: "x",
          },
        ],
      },
    });
    expect(authFeedback(err, "register").fields.password).toMatch(/10 and 128/);
    expect(authFeedback(err, "signIn").fields.password).toBe("Enter your password.");
  });
  it("says why a server does not take everybody", () => {
    const refused = (code: string) => toApiError(403, { error: { code, message: "" } });
    expect(authFeedback(refused("sign_up_invited"), "register").form).toMatch(/invitation/);
    expect(authFeedback(refused("sign_up_domain"), "register").fields.email).toMatch(/addresses/);
    expect(authFeedback(refused("email_unconfirmed"), "signIn").form).toMatch(/Confirm/);
    expect(authFeedback(refused("something"), "signIn").form).toMatch(/went wrong/);
  });
  it("maps 401, 409, 429 and network failures", () => {
    expect(authFeedback(toApiError(401, {}), "signIn").form).toMatch(/don't match/);
    expect(
      authFeedback(toApiError(409, { error: { code: "email_taken" } }), "register").fields.email,
    ).toMatch(/already exists/);
    expect(authFeedback(toApiError(429, {}), "signIn").form).toMatch(/Too many attempts/);
    expect(
      authFeedback({ kind: "network", status: 0, code: "network", message: "x" }, "signIn").form,
    ).toMatch(/offline/);
  });
});
