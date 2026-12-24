import { describe, expect, it } from "vitest";
import { safeNextPath } from "../../src/features/auth/auth-client";
import { AUTH_COPY, AUTH_MIN_PASSWORD_LENGTH } from "../../src/features/site/data/auth";
import { validateAuth } from "../../src/features/site/lib/auth";

describe("site auth helpers", () => {
  it("accepts only same-origin relative redirect paths", () => {
    expect(safeNextPath("/studio?project=1")).toBe("/studio?project=1");
    expect(safeNextPath("/projects/new")).toBe("/projects/new");
    expect(safeNextPath("https://evil.example")).toBe("/studio");
    expect(safeNextPath("//evil.example")).toBe("/studio");
    expect(safeNextPath("/\\evil.example")).toBe("/studio");
    expect(safeNextPath("javascript:alert(1)")).toBe("/studio");
    expect(safeNextPath(null)).toBe("/studio");
  });

  it("enforces the shared 10-character minimum and confirmation match on sign-up", () => {
    expect(AUTH_MIN_PASSWORD_LENGTH).toBe(10);
    expect(AUTH_COPY["sign-in"].fields.map((field) => field.name)).toEqual(["email", "password"]);
    expect(AUTH_COPY["sign-up"].fields.map((field) => field.name)).toEqual([
      "email",
      "password",
      "confirm",
    ]);
    const short = validateAuth("sign-up", {
      email: "a@b.co",
      password: "short",
      confirm: "short",
    });
    expect(short.errors.password).toBe("password_too_short");
    expect(short.value).toBeUndefined();
    const mismatch = validateAuth("sign-up", {
      email: "a@b.co",
      password: "a-long-enough-password",
      confirm: "another-long-password",
    });
    expect(mismatch.errors.confirm).toBe("confirm_mismatch");
    const valid = validateAuth("sign-up", {
      email: "a@b.co",
      password: "a-long-enough-password",
      confirm: "a-long-enough-password",
    });
    expect(valid.errors).toEqual({});
    expect(valid.value?.email).toBe("a@b.co");
  });

  it("keeps waitlist and pre-launch copy out of every auth screen", () => {
    const copy = JSON.stringify(AUTH_COPY);
    expect(copy).not.toMatch(/waitlist|early access|founding|pilot|preview/i);
  });
});
