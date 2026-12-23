import { expect, it, vi } from "vitest";
import { enterLocal } from "./local.ts";

const owner = { email: "you@this-computer.local", password: "p" };
const start = async () => owner;
const no = (code: string) => ({ ok: false, error: { code } });

it("makes the account the first time and signs in afterwards", async () => {
  const api = {
    login: vi.fn().mockResolvedValueOnce(no("invalid_credentials")).mockResolvedValue({ ok: true }),
    register: vi.fn().mockResolvedValue({ ok: true }),
  };
  expect(await enterLocal(api, start)).toBeNull();
  expect(api.register).toHaveBeenCalledWith(owner.email, owner.password, "Owner");
  expect(await enterLocal(api, start)).toBeNull();
  expect(api.register).toHaveBeenCalledTimes(1);
});

it("never makes a second account, and says what went wrong", async () => {
  const api = { login: vi.fn().mockResolvedValue(no("network")), register: vi.fn() };
  expect(await enterLocal(api, start)).toContain("did not open");
  expect(api.register).not.toHaveBeenCalled();
  const broken = async () => Promise.reject(new Error("The service could not start."));
  expect(await enterLocal(api, broken)).toBe("The service could not start.");
});
