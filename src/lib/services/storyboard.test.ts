import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("@/db/client", () => ({ db: { select: vi.fn(), transaction: vi.fn() } }));
vi.mock("@/lib/storage", () => ({ deleteObject: vi.fn() }));

import { db } from "@/db/client";
import { deleteObject } from "@/lib/storage";
import { replaceStoryboard } from "./storyboard";

const chainFor = (value: unknown): any =>
  new Proxy(Promise.resolve(value), {
    get(target, prop) {
      if (prop === "then" || prop === "catch" || prop === "finally") {
        return target[prop as "then" | "catch" | "finally"].bind(target);
      }
      return () => chainFor(value);
    },
  });

/** A transaction mock that exposes update/delete/insert and forwards them through the chain. */
function txMock() {
  const calls = { update: 0, delete: 0, insert: 0 };
  const tx: any = {
    update: vi.fn(() => {
      calls.update++;
      return chainFor(undefined);
    }),
    delete: vi.fn(() => {
      calls.delete++;
      return chainFor(undefined);
    }),
    insert: vi.fn(() => {
      calls.insert++;
      return chainFor(undefined);
    }),
  };
  return { tx, calls };
}

const sections = [
  { startSeconds: 0, endSeconds: 10, description: "block", mood: "x", characters: "", scenes: "" },
];
const clipSpecs = [
  { description: "Opening", position: 0, sectionIndex: 0 },
  { description: "Middle", position: 1, sectionIndex: 1 },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(deleteObject).mockResolvedValue(undefined as any);
});

describe("replaceStoryboard", () => {
  it("replaces clips and cleans up old media after commit", async () => {
    // Snapshot query: existing clips for the song.
    vi.mocked(db.select).mockImplementationOnce(() => chainFor([{ id: "c1" }]));
    // Old media lookup (images + videos, Promise.all).
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([{ s3Key: "clips/c1.png" }]))
      .mockImplementationOnce(() => chainFor([{ s3Key: "clips/c1.mp4" }]));

    const { tx, calls } = txMock();
    vi.mocked(db.transaction).mockImplementation(async (cb: any) => cb(tx));

    await replaceStoryboard({ songId: "s1", sections, prompt: "p", clips: clipSpecs });

    expect(tx.update).toHaveBeenCalled();
    expect(tx.delete).toHaveBeenCalled();
    expect(tx.insert).toHaveBeenCalled();
    expect(calls.delete).toBe(2); // song_clips + orphaned images
    expect(calls.insert).toBe(1);
    // Old objects are deleted best-effort after the transaction commits.
    expect(deleteObject).toHaveBeenCalledWith("clips/c1.png");
    expect(deleteObject).toHaveBeenCalledWith("clips/c1.mp4");
  });

  it("updates sections without touching clips when there are no clips", async () => {
    vi.mocked(db.select).mockImplementationOnce(() => chainFor([])); // no existing clips

    const { tx, calls } = txMock();
    vi.mocked(db.transaction).mockImplementation(async (cb: any) => cb(tx));

    await replaceStoryboard({ songId: "s1", sections, prompt: null, clips: [] });

    expect(tx.update).toHaveBeenCalled();
    expect(calls.delete).toBe(0);
    expect(calls.insert).toBe(0);
    expect(deleteObject).not.toHaveBeenCalled();
  });
});
