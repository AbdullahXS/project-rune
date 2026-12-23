import { describe, expect, it } from "vitest";
import { readSso, ssoMessage } from "./sso.ts";

const at = (pathname: string, search: string) => readSso({ pathname, search });
const ORG = "3f0b8a1e-1111-2222-3333-444455556666";

describe("coming back from single sign-on", () => {
  it("reads the three addresses the server and the sign-in link use", () => {
    expect(at("/", "?sso=ok")).toEqual({ done: true });
    expect(at("/login", `?org=${ORG}`)).toEqual({ org: ORG });
    expect(at("/login", "?sso_error=sso_domain")).toEqual({ error: ssoMessage("sso_domain") });
  });
  it("shows a general sentence for an unknown code, never the code itself", () => {
    expect(at("/login", "?sso_error=<script>")).toEqual({ error: "Single sign-on didn't work." });
  });
  it("ignores other addresses and ids that aren't ids", () => {
    expect(at("/", "?org=abc")).toBeNull();
    expect(at("/login", "?org=abc")).toBeNull();
    expect(at("/", "")).toBeNull();
  });
});
