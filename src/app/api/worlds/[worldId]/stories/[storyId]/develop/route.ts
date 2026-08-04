import { z } from "zod";
import { getMessages, createMessage } from "@/lib/services/messages";
import { callOpenRouter, OpenRouterError, type ChatMessage, type Tool } from "@/lib/ai/openrouter";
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

const developSchema = z.object({
  message: z.string().trim().min(1),
});

const TOOLS: Tool[] = [
  {
    type: "function",
    function: {
      name: "generate_lyrics",
      description: "Generate or revise the lyrics for the song based on the current story context and user instructions. Use this when the user asks to write, edit, or adjust lyrics.",
      parameters: {
        type: "object",
        properties: {
          instructions: { type: "string", description: "Explicit instructions for the lyrics generation/revision." },
        },
        required: ["instructions"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "generate_mp3",
      description: "Trigger the AI to compose and generate the final MP3 audio for the song. Use this when the user says the lyrics look good and they are ready to hear the song.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
];

export async function POST(req: Request, { params }: Ctx) {
  const { worldId, storyId } = await params;
  const parsed = parseBody(developSchema, await req.json().catch(() => null));
  if (!parsed.success) return parsed.response;

  const { message } = parsed.data;

  // Context loading (story scoped to its world + world ownership)
  const ctx = await loadDevelopContext(worldId, storyId);
  if (ctx instanceof Response) return ctx;

  const config = await getSettings();
  const apiKey = config?.openrouterApiKey?.trim();
  if (!apiKey) {
    return jsonError(400, "OpenRouter API key is not configured. Add one in settings.");
  }

  // Insert User Message
  await createMessage({
    storyId,
    role: "user",
    content: message,
  });

  // Fetch History and window it to control context size
  const history = await getMessages(storyId);
  const { chatMessages, trimmed } = historyToChatMessages(history, DEVELOP_WINDOW_SIZE);
  const systemPrompt = buildDevelopSystemPrompt(ctx.world, ctx.story, trimmed);
  const messages: ChatMessage[] = [{ role: "system", content: systemPrompt }, ...chatMessages];

  try {
    const callStart = Date.now();
    const result = await callOpenRouter({
      apiKey,
      model: getModelForTask("chat", config?.taskModels ?? {}),
      messages,
      tools: TOOLS,
      toolChoice: "auto",
    });

    if (result.usage.costUsd != null || result.usage.promptTokens != null) {
      await createAiCall({
        worldId,
        storyId,
        task: "develop_chat",
        model: getModelForTask("chat", config?.taskModels ?? {}),
        prompt: message.slice(0, 500),
        response: result.text?.slice(0, 1000) ?? null,
        costUsd: result.usage.costUsd != null ? result.usage.costUsd.toString() : null,
        durationMs: Date.now() - callStart,
      }).catch(() => {});
    }

    // Save assistant response
    await createMessage({
      storyId,
      role: "assistant",
      content: result.text || null,
      toolCalls: result.tool_calls || null,
    });

    // If tools were called we STOP here and return them to the client so it
    // can present the Approve/Reject UI — nothing is executed in this step.
    return Response.json(
      { reply: result.text || "Done.", toolsExecuted: false },
      { status: 200 },
    );
  } catch (err) {
    if (err instanceof OpenRouterError) {
      return jsonError(502, err.message, { providerStatus: err.status });
    }
    console.error("develop endpoint error", err);
    return jsonError(500, err instanceof Error ? err.message : "Generation failed");
  }
}
