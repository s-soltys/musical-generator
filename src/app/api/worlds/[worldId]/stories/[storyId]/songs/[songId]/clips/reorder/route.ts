import { jsonError } from "@/lib/server";
import { reorderClips } from "@/lib/services/clips";
import { clipReorderSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  {
    params,
  }: {
    params: Promise<{ worldId: string; storyId: string; songId: string }>;
  },
) {
  const { worldId, storyId, songId } = await params;

  try {
    const body = await request.json();
    const parsed = clipReorderSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError(400, "Invalid reorder request", parsed.error.flatten());
    }

    const { sectionIndex, orderedClipIds } = parsed.data;
    const result = await reorderClips(worldId, storyId, songId, sectionIndex, orderedClipIds);

    if (result === "not_found") return jsonError(404, "Song not found");
    if (result === "mismatch") {
      return jsonError(400, "Clip ids must be a permutation of this section's clips");
    }

    return Response.json({ ok: true });
  } catch (error) {
    console.error("Failed to reorder clips:", error);
    return jsonError(500, "Failed to reorder clips");
  }
}
