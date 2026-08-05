import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("@/db/client", () => ({ db: { select: vi.fn(), transaction: vi.fn() } }));

import { db } from "@/db/client";
import { reorderClips } from "./clips";

const chainFor = (value: unknown): any =>
  new Proxy(Promise.resolve(value), {
    get(target, prop) {
      if (prop === "then" || prop === "catch" || prop === "finally") {
        return target[prop as "then" | "catch" | "finally"].bind(target);
      }
      return () => chainFor(value);
    },
  });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("reorderClips", () => {
  it("returns not_found when the song does not exist in this world/story", async () => {
    // songExists: select().from(storySongs).innerJoin(stories).where(...)
    vi.mocked(db.select).mockImplementationOnce(() => chainFor([]));

    const result = await reorderClips("w1", "s1", "song1", 0, ["c1"]);
    expect(result).toBe("not_found");
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("returns mismatch when the ids are not a permutation of the section clips", async () => {
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([{ id: "song1" }])) // songExists
      .mockImplementationOnce(() => chainFor([{ id: "c1" }, { id: "c2" }])); // section clips

    const result = await reorderClips("w1", "s1", "song1", 0, ["c1"]);
    expect(result).toBe("mismatch");
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("returns mismatch for duplicate ids", async () => {
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([{ id: "song1" }])) // songExists
      .mockImplementationOnce(() => chainFor([{ id: "c1" }, { id: "c2" }])); // section clips

    const result = await reorderClips("w1", "s1", "song1", 0, ["c1", "c1"]);
    expect(result).toBe("mismatch");
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("reorders a valid permutation in a transaction by assigning positions 0..n-1", async () => {
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([{ id: "song1" }])) // songExists
      .mockImplementationOnce(() => chainFor([{ id: "c1" }, { id: "c2" }])); // section clips

    const setCalls: Array<Record<string, unknown>> = [];
    vi.mocked(db.transaction).mockImplementation(async (fn: any) => {
      await fn({
        update: () => ({
          set: (data: Record<string, unknown>) => {
            setCalls.push(data);
            return { where: () => chainFor([{}]) };
          },
        }),
      });
    });

    const result = await reorderClips("w1", "s1", "song1", 0, ["c2", "c1"]);
    expect(result).toBe("ok");
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(setCalls.map((call) => call.position)).toEqual([0, 1]);
    expect(setCalls[0].updatedAt).toBeInstanceOf(Date);
  });
});
