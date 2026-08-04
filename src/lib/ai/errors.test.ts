import { describe, it, expect } from "vitest";
import { GenerationError, requireRow } from "./errors";

describe("GenerationError", () => {
  it("carries status, name and details", () => {
    const err = new GenerationError(400, "boom", { field: "x" });
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("GenerationError");
    expect(err.status).toBe(400);
    expect(err.message).toBe("boom");
    expect(err.details).toEqual({ field: "x" });
  });

  it("defaults details to undefined", () => {
    const err = new GenerationError(404, "missing");
    expect(err.details).toBeUndefined();
  });
});

describe("requireRow", () => {
  it("returns the first row when present", () => {
    const rows = [{ id: 1 }, { id: 2 }];
    expect(requireRow(rows, "msg")).toEqual({ id: 1 });
  });

  it("returns the first row from an empty-but-non-null array", () => {
    expect(requireRow([{ id: "a" }], "msg")).toEqual({ id: "a" });
  });

  it("throws a 404 GenerationError when rows is empty", () => {
    expect(() => requireRow([], "missing row")).toThrow(GenerationError);
  });

  it("throws a 404 GenerationError when rows is null or undefined", () => {
    expect(() => requireRow(null, "m")).toThrow(GenerationError);
    expect(() => requireRow(undefined, "m")).toThrow(GenerationError);
  });

  it("uses the given message for the 404", () => {
    try {
      requireRow([], "custom 404");
    } catch (err) {
      expect((err as GenerationError).status).toBe(404);
      expect((err as GenerationError).message).toBe("custom 404");
    }
  });
});
