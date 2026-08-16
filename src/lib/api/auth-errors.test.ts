import { describe, expect, it } from "vitest";
import {
  describeAuthFailure,
  isAuthFailure,
  READ_ONLY_MESSAGE,
  RECONNECT_MESSAGE,
} from "./auth-errors";

describe("describeAuthFailure", () => {
  it("tells a revoked token what to do rather than that something went wrong", () => {
    const message = describeAuthFailure(401, "Request failed with status 401");

    expect(message).toBe(RECONNECT_MESSAGE);
    expect(message).toContain("revoked");
    expect(message).toContain("dashboard");
    expect(message).not.toContain("Request failed");
  });

  it("does not send a read-only token off to reconnect, which would not help", () => {
    expect(describeAuthFailure(403, "Forbidden")).toBe(READ_ONLY_MESSAGE);
    expect(READ_ONLY_MESSAGE).not.toBe(RECONNECT_MESSAGE);
  });

  it("leaves every other failure to the caller's own message", () => {
    expect(describeAuthFailure(404, "No application with that id")).toBe(
      "No application with that id",
    );
    expect(describeAuthFailure(500, "Something went wrong")).toBe("Something went wrong");
    expect(describeAuthFailure(0, "The API did not respond")).toBe("The API did not respond");
  });
});

describe("isAuthFailure", () => {
  it("covers the two statuses a credential can fail with", () => {
    expect(isAuthFailure(401)).toBe(true);
    expect(isAuthFailure(403)).toBe(true);
    expect(isAuthFailure(400)).toBe(false);
    expect(isAuthFailure(404)).toBe(false);
    expect(isAuthFailure(500)).toBe(false);
  });
});
