import { z } from "zod";
import { db } from "@/db/client";
import { stories } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getMessages, createMessage } from "@/lib/services/messages";
import { generateLyrics } from "@/lib/ai/songScript";
import { generateStorySong } from "@/lib/ai/song";
import { callOpenRouter, OpenRouterError, type ChatMessage, type ToolCall } from "@/lib/ai/openrouter";
import { getModelForTask } from "@/lib/ai/tasks";
import { getSettings } from "@/lib/ai/config";
import { createAiCall } from "@/lib/services/aiLogs";
import { parseBody, jsonError } from "@/lib/server";
import {
  loadDevelopContext,
  buildDevelopSystemPrompt,
  historyToChatMessages,
  DEVELOP_WINDOW_SIZE,
} from "@/lib/develop";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

type Ctx = { params: Promise<{ worldId: string; storyId: string }> };

const executeSchema = z.object({
  toolCallId: z.string().min(1),
  approved: z.boolean(),
});

export async function POST(req: Request, { params }: Ctx) {
  const { worldId, storyId } = await params;
  const parsed = parseBody(executeSchema, await req.json().catch(() => null));
  if (!parsed.success) return parsed.response;

  const { toolCallId, approved } = parsed.data;

  // Context loading (story scoped to its world + world ownership)
  const ctx = await loadDevelopContext(worldId, storyId);
  if (ctx instanceof Response) return ctx;

  const config = await getSettings();
  const apiKey = config?.openrouterApiKey?.trim();
  if (!apiKey) {
    return jsonError(400, "OpenRouter API key is not configured. Add one in settings.");
  }

  // Fetch History to find the tool call
  const history = await getMessages(storyId);

  // Find the assistant message containing this toolCallId
  let targetCall: ToolCall | null = null;
  for (const msg of history) {
    if (msg.role === "assistant" && msg.toolCalls) {
      const call = msg.toolCalls.find((c) => c.id === toolCallId);
      if (call) {
        targetCall = call;
        break;
      }
    }
  }

  if (!targetCall) {
    return jsonError(404, "Tool call not found");
  }

  // Check if tool is already executed
  const alreadyExecuted = history.some((m) => m.role === "tool" && m.toolCallId === toolCallId);
  if (alreadyExecuted) {
    return jsonError(400, "Tool call already executed or rejected");
  }

  let toolResult = "";
  let newLyrics: string | undefined;

  if (!approved) {
    toolResult = "User rejected this action.";
  } else {
    try {
      const args = JSON.parse(targetCall.function.arguments || "{}");
      if (targetCall.function.name === "generate_lyrics") {
        const res = await generateLyrics({
          worldId,
          storyId,
          lengthSeconds: ctx.story.lengthSeconds,
          instructions: args.instructions,
        });
        await db.update(stories).set({ lyrics: res.lyrics }).where(eq(stories.id, storyId));
        newLyrics = res.lyrics;
        toolResult = `Lyrics generated successfully:\n\n${res.lyrics}`;
      } else if (targetCall.function.name === "generate_mp3") {
        await generateStorySong({
          worldId,
          storyId,
          lengthSeconds: ctx.story.lengthSeconds,
        });
        toolResult = "MP3 generated successfully and added to the Songs panel.";
      } else {
        toolResult = "Unknown tool.";
      }
    } catch (err) {
      toolResult = `Error executing tool: ${(err as Error).message}`;
    }
  }

  // Save the tool message
  await createMessage({
    storyId,
    role: "tool",
    content: toolResult,
    toolCallId: targetCall.id,
  });

  // Ask the LLM to summarize the execution: rebuild history (windowed), then
  // append the freshly saved tool message.
  const { chatMessages, trimmed } = historyToChatMessages(history, DEVELOP_WINDOW_SIZE);
  const systemPrompt = buildDevelopSystemPrompt(ctx.world, ctx.story, trimmed);
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    ...chatMessages,
    { role: "tool", content: toolResult, tool_call_id: targetCall.id },
  ];

  try {
    const callStart = Date.now();
    const result = await callOpenRouter({
      apiKey,
      model: getModelForTask("chat", config?.taskModels ?? {}),
      messages,
      // Not providing tools on the summarize step to prevent infinite loops.
    });

    if (result.usage.costUsd != null || result.usage.promptTokens != null) {
      await createAiCall({
        worldId,
        storyId,
        task: "develop_chat",
        model: getModelForTask("chat", config?.taskModels ?? {}),
        prompt: `${targetCall.function.name} ${targetCall.function.arguments?.slice(0, 400) ?? ""}`,
        response: result.text?.slice(0, 1000) ?? null,
        costUsd: result.usage.costUsd != null ? result.usage.costUsd.toString() : null,
        durationMs: Date.now() - callStart,
      }).catch(() => {});
    }

    await createMessage({
      storyId,
      role: "assistant",
      content: result.text || null,
      toolCalls: result.tool_calls || null,
    });

    return Response.json(
      { reply: result.text || "Done.", toolsExecuted: approved, lyrics: newLyrics },
      { status: 200 },
    );
  } catch (err) {
    if (err instanceof OpenRouterError) {
      return jsonError(502, err.message, { providerStatus: err.status });
    }
    console.error("develop execute endpoint error", err);
    return jsonError(500, err instanceof Error ? err.message : "Execution summary failed");
  }
}
