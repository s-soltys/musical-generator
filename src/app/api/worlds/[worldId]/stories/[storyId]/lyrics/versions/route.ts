import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { stories } from "@/db/schema";
import { countLyricsVersions, getLyricsVersions } from "@/lib/services/lyricsVersions";
import { jsonError } from "@/lib/server";
import { paginatedResponse, parsePagination } from "@/lib/pagination";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ worldId: string; storyId: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { worldId, storyId } = await params;

  const [story] = await db
    .select({ id: stories.id })
    .from(stories)
    .where(and(eq(stories.id, storyId), eq(stories.worldId, worldId)));

  if (!story) {
    return jsonError(404, "Story not found");
  }

  const pagination = parsePagination(new URL(req.url).searchParams);
  const versions = await getLyricsVersions(storyId, pagination ?? undefined);

  // Legacy shape (no `limit` param): plain array, fully backward compatible.
  if (!pagination) return Response.json(versions);

  const total = await countLyricsVersions(storyId);
  return Response.json(paginatedResponse(versions, total, pagination));
}
