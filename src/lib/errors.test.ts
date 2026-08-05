import { describe, it, expect } from "vitest";
import { friendlyError, getErrorDetails, friendlyErrorWithDetails } from "./errors";

describe("friendlyError", () => {
  it("maps 'Owner not found' to a gone-item message", () => {
    expect(friendlyError(new Error("Owner not found: 42"))).toBe(
      "This item no longer exists. Refresh and try again.",
    );
  });

  it("maps 'object missing or size mismatch' to an upload failure message", () => {
    expect(friendlyError(new Error("The object missing or size mismatch on upload"))).toBe(
      "The upload did not go through. Please try again.",
    );
  });

  it("maps 'verification failed' to an upload failure message", () => {
    expect(friendlyError("verification failed for part 3")).toBe(
      "The upload did not go through. Please try again.",
    );
  });

  it("maps 'missing from storage' to a re-generate message", () => {
    expect(friendlyError(new Error("image.png is missing from storage"))).toBe(
      "Some media is missing from storage. Re-generate the missing images and try again.",
    );
  });

  it("maps 'permission denied' to a setup-check message", () => {
    expect(friendlyError(new Error("permission denied on bucket access"))).toBe(
      "The server rejected this action. Check your setup and try again.",
    );
  });

  it("maps a network TypeError to a connection message", () => {
    expect(friendlyError(new TypeError("fetch failed"))).toBe(
      "Could not reach the server. Check your connection and try again.",
    );
    expect(friendlyError(new TypeError("Failed to fetch"))).toBe(
      "Could not reach the server. Check your connection and try again.",
    );
  });

  it("uses the provided fallback for unknown errors", () => {
    expect(friendlyError(new Error("some random failure"), "Custom fallback")).toBe("Custom fallback");
  });

  it("falls back to the raw message when it is a string and no fallback is given", () => {
    expect(friendlyError("raw string message")).toBe("raw string message");
  });

  it("falls back to the Error message when no fallback is given", () => {
    expect(friendlyError(new Error("raw error message"))).toBe("raw error message");
  });

  it("returns 'Something went wrong.' for non-string, non-Error input without a fallback", () => {
    expect(friendlyError(null)).toBe("Something went wrong.");
    expect(friendlyError(undefined)).toBe("Something went wrong.");
    expect(friendlyError(42)).toBe("Something went wrong.");
    expect(friendlyError({ code: 500 })).toBe("Something went wrong.");
  });

  it("does not treat a non-TypeError with 'fetch failed' text as a network error", () => {
    expect(friendlyError(new Error("fetch failed"), "Fallback")).toBe("Fallback");
  });
});

describe("getErrorDetails", () => {
  it("returns err.details when it is a string", () => {
    expect(getErrorDetails(new Error("boom"))).toBeNull();
    const withDetails = Object.assign(new Error("boom"), { details: "extra info" });
    expect(getErrorDetails(withDetails)).toBe("extra info");
  });

  it("returns null when details is missing or not a string", () => {
    expect(getErrorDetails({ details: 42 })).toBeNull();
    expect(getErrorDetails({ details: undefined })).toBeNull();
    expect(getErrorDetails({})).toBeNull();
    expect(getErrorDetails("just a string")).toBeNull();
    expect(getErrorDetails(null)).toBeNull();
    expect(getErrorDetails(undefined)).toBeNull();
  });
});

describe("friendlyErrorWithDetails", () => {
  it("returns the friendly message and string details", () => {
    const err = Object.assign(new Error("Owner not found: 7"), { details: "story id 7" });
    expect(friendlyErrorWithDetails(err)).toEqual({
      message: "This item no longer exists. Refresh and try again.",
      details: "story id 7",
    });
  });

  it("returns null details when none are present", () => {
    expect(friendlyErrorWithDetails(new Error("verification failed"), "Fallback")).toEqual({
      message: "The upload did not go through. Please try again.",
      details: null,
    });
  });
});
