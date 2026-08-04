/**
 * Shared core for the `/develop` and `/develop/execute` endpoints.
 *
 * Both routes previously duplicated ~80% of their logic: identical story+world
 * ownership lookups, an identical system prompt, and an identical
 * history → ChatMessage mapper. This module is the single home for that shared
 * logic so the two routes only differ in their actual behavior (tool-call
 * handling vs. tool-call execution).
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { stories, worlds, type Story, type StoryMessage, type World } from "@/db/schema";
import { jsonError } from "@/lib/server";
import type { ChatMessage } from "@/lib/ai/openrouter";

/** Conversation window: keep the last N messages when building LLM context. */
export const DEVELOP_WINDOW_SIZE = 30;

/**
 * Load the story (scoped to its world) and its world, enforcing ownership.
 * Returns a pre-built 404 `Response` when either row is missing so route
 * handlers can return it directly.
 */
export async function loadDevelopContext(
  worldId: string,
  storyId: string,
): Promise<{ story: Story; world: World } | Response> {
  const [story] = await db
    .select()
    .from(stories)
    .where(and(eq(stories.id, storyId), eq(stories.worldId, worldId)));
  if (!story) return jsonError(404, "Story not found");

  const [world] = await db.select().from(worlds).where(eq(worlds.id, worldId));
  if (!world) return jsonError(404, "World not found");

  return { story, world };
}

/** Build the system prompt for the songwriting partner chat. */
export function buildDevelopSystemPrompt(
  world: Pick<World, "name" | "artStyle">,
  story: Pick<Story, "name" | "description" | "lengthSeconds" | "lyrics">,
  trimmed: boolean,
): string {
  let prompt = [
    `You are an expert songwriter and creative partner. You are helping the user write a song in the world of "${world.name}".`,
    `World style: ${world.artStyle}`,
    `Story name: ${story.name}`,
    `Story description (DO NOT change this, just use it for inspiration): ${story.description}`,
    `Target length: ${story.lengthSeconds}s`,
    `Current lyrics length: ${story.lyrics?.length || 0} chars.`,
    `Your job is to have a conversation with the user to brainstorm ideas, write and revise lyrics, and eventually generate an MP3.`,
    `If the user asks to generate or revise lyrics, call 'generate_lyrics'.`,
    `If the user says the lyrics are good and wants to hear the song, call 'generate_mp3'.`,
    `Be conversational, creative, and lean into your expertise as a professional songwriter.`,
  ].join("\n");

  if (trimmed) {
    prompt += `\n\nThe conversation history has been trimmed to the last ${DEVELOP_WINDOW_SIZE} messages for context management.`;
  }
  return prompt;
}

export type HistoryWindow = {
  /** The windowed slice of history actually sent to the LLM. */
  windowed: StoryMessage[];
  /** The LLM-ready messages (without the leading system message). */
  chatMessages: ChatMessage[];
  /** True when history was longer than the window and got trimmed. */
  trimmed: boolean;
};

/** Map stored conversation rows to LLM `ChatMessage`s, windowed to control context size. */
export function historyToChatMessages(
  history: StoryMessage[],
  windowSize: number = DEVELOP_WINDOW_SIZE,
): HistoryWindow {
  const trimmed = history.length > windowSize;
  const windowed = trimmed ? history.slice(-windowSize) : history;

  const chatMessages: ChatMessage[] = [];
  for (const msg of windowed) {
    if (msg.role === "user" || msg.role === "system") {
      chatMessages.push({ role: msg.role, content: msg.content || "" });
    } else if (msg.role === "assistant") {
      chatMessages.push({
        role: "assistant",
        content: msg.content || null,
        tool_calls: msg.toolCalls || undefined,
      });
    } else if (msg.role === "tool") {
      chatMessages.push({
        role: "tool",
        content: msg.content || "",
        tool_call_id: msg.toolCallId || "",
      });
    }
  }

  return { windowed, chatMessages, trimmed };
}
