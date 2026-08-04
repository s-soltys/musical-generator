import { eq, and } from "drizzle-orm";
import { db } from "@/db/client";
import { stories } from "@/db/schema";
import { countMessages, getMessages } from "@/lib/services/messages";
import { jsonError } from "@/lib/server";
import { paginatedResponse, parsePagination } from "@/lib/pagination";

type Ctx = { params: Promise<{ worldId: string; storyId: string }> };

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: Ctx) {
  const { worldId, storyId } = await params;

  const [story] = await db
    .select()
    .from(stories)
    .where(and(eq(stories.id, storyId), eq(stories.worldId, worldId)));
  if (!story) return jsonError(404, "Story not found");

  const pagination = parsePagination(new URL(req.url).searchParams);
  const messages = await getMessages(storyId, pagination ?? undefined);

  // Legacy shape (no `limit` param): plain array, fully backward compatible.
  if (!pagination) return Response.json(messages, { status: 200 });

  const total = await countMessages(storyId);
  return Response.json(paginatedResponse(messages, total, pagination), { status: 200 });
}
