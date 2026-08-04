import { vi, describe, it, expect } from "vitest";

vi.mock("@/db/client", () => ({ db: { select: vi.fn() } }));
vi.mock("@/lib/server", () => ({
  jsonError: vi.fn(
    (status: number, message: string) =>
      new Response(JSON.stringify({ error: message }), { status }),
  ),
}));

import { db } from "@/db/client";
import {
  DEVELOP_WINDOW_SIZE,
  buildDevelopSystemPrompt,
  historyToChatMessages,
  loadDevelopContext,
} from "./develop";

const chainFor = (value: unknown): any =>
  new Proxy(Promise.resolve(value), {
    get(target, prop) {
      if (prop === "then" || prop === "catch" || prop === "finally") {
        return target[prop as "then" | "catch" | "finally"].bind(target);
      }
      return () => chainFor(value);
    },
  });

describe("loadDevelopContext", () => {
  it("returns the story and world on success", async () => {
    const story = { id: "s1", worldId: "w1", name: "N" };
    const world = { id: "w1", name: "W" };
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([story])) // stories
      .mockImplementationOnce(() => chainFor([world])); // worlds
    const res = await loadDevelopContext("w1", "s1");
    expect(res).toEqual({ story, world });
  });

  it("returns a 404 response when the story is missing", async () => {
    vi.mocked(db.select).mockImplementationOnce(() => chainFor([]));
    const res = await loadDevelopContext("w1", "s1");
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(404);
  });

  it("returns a 404 response when the world is missing", async () => {
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([{ id: "s1", worldId: "w1" }]))
      .mockImplementationOnce(() => chainFor([]));
    const res = await loadDevelopContext("w1", "s1");
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).status).toBe(404);
  });
});

describe("buildDevelopSystemPrompt", () => {
  const world = { name: "My World", artStyle: "cyberpunk" };
  const story = {
    name: "My Story",
    description: "A tale.",
    lengthSeconds: 60,
    lyrics: "la la",
  } as any;

  it("builds a prompt including world and story details", () => {
    const prompt = buildDevelopSystemPrompt(world, story, false);
    expect(prompt).toContain('"My World"');
    expect(prompt).toContain("cyberpunk");
    expect(prompt).toContain("My Story");
    expect(prompt).toContain("A tale.");
    expect(prompt).toContain("60s");
    expect(prompt).not.toContain("trimmed");
  });

  it("appends a trimming note when trimmed is true", () => {
    const prompt = buildDevelopSystemPrompt(world, story, true);
    expect(prompt).toContain(`trimmed to the last ${DEVELOP_WINDOW_SIZE} messages`);
  });

  it("handles missing lyrics as 0 chars", () => {
    const prompt = buildDevelopSystemPrompt(world, { ...story, lyrics: undefined }, false);
    expect(prompt).toContain("0 chars");
  });
});

describe("historyToChatMessages", () => {
  it("maps user, system, assistant and tool messages with no trimming", () => {
    const history = [
      { role: "user", content: "hi" },
      { role: "system", content: "sys" },
      { role: "assistant", content: "hey", toolCalls: [{ id: "t" }] },
      { role: "assistant", content: null, toolCalls: undefined },
      { role: "tool", content: "result", toolCallId: "tc1" },
    ] as any;
    const { windowed, chatMessages, trimmed } = historyToChatMessages(history, 10);
    expect(trimmed).toBe(false);
    expect(windowed).toHaveLength(5);
    expect(chatMessages).toEqual([
      { role: "user", content: "hi" },
      { role: "system", content: "sys" },
      { role: "assistant", content: "hey", tool_calls: [{ id: "t" }] },
      { role: "assistant", content: null },
      { role: "tool", content: "result", tool_call_id: "tc1" },
    ]);
  });

  it("trims history to the window and flags it", () => {
    const many = Array.from({ length: 35 }, (_, i) => ({
      role: "user",
      content: `msg ${i}`,
    })) as any;
    const { windowed, trimmed } = historyToChatMessages(many, 10);
    expect(trimmed).toBe(true);
    expect(windowed).toHaveLength(10);
    expect(windowed[0].content).toBe("msg 25");
  });
});
