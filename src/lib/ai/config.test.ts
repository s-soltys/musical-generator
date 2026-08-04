import { vi, describe, it, expect } from "vitest";
import { GenerationError } from "./errors";

vi.mock("@/db/client", () => ({ db: { select: vi.fn() } }));

import { db } from "@/db/client";
import { getSettings, requireApiKey } from "./config";

describe("getSettings", () => {
  it("returns the first settings row", async () => {
    const settings = { id: 1, openrouterApiKey: "sk-123" };
    vi.mocked(db.select).mockReturnValue({
      from: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([settings]) }),
    } as any);
    await expect(getSettings()).resolves.toEqual(settings);
  });

  it("returns null when the table is empty", async () => {
    vi.mocked(db.select).mockReturnValue({
      from: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }),
    } as any);
    await expect(getSettings()).resolves.toBeNull();
  });
});

describe("requireApiKey", () => {
  it("returns the trimmed API key when present", () => {
    expect(requireApiKey({ openrouterApiKey: "  sk-123  " } as any)).toBe("sk-123");
  });

  it("throws a 400 GenerationError when the key is missing", () => {
    expect(() => requireApiKey(null)).toThrow(GenerationError);
    expect(() => requireApiKey(undefined)).toThrow(GenerationError);
    try {
      requireApiKey({ openrouterApiKey: "   " } as any);
    } catch (err) {
      expect(err).toBeInstanceOf(GenerationError);
      expect((err as GenerationError).status).toBe(400);
    }
  });

  it("throws a 400 GenerationError when the key is blank", () => {
    expect(() => requireApiKey({ openrouterApiKey: "   " } as any)).toThrow(
      GenerationError,
    );
  });

  it("uses a custom message when provided", () => {
    try {
      requireApiKey(null, "custom message");
    } catch (err) {
      expect((err as GenerationError).message).toBe("custom message");
    }
  });
});
