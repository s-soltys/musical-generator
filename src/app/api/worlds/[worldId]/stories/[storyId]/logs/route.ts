import { jsonError } from "@/lib/server";
import { countAiCalls, getAiCalls } from "@/lib/services/aiLogs";
import { paginatedResponse, parsePagination } from "@/lib/pagination";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ worldId: string; storyId: string }> },
) {
  const { storyId } = await params;

  try {
    const pagination = parsePagination(new URL(req.url).searchParams);
    const rows = await getAiCalls(storyId, pagination ?? undefined);

    // Legacy shape (no `limit` param): plain array, fully backward compatible.
    if (!pagination) return Response.json(rows);

    const total = await countAiCalls(storyId);
    return Response.json(paginatedResponse(rows, total, pagination));
  } catch (err) {
    return jsonError(500, err instanceof Error ? err.message : "Failed to load logs");
  }
}
