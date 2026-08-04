import { NextResponse } from "next/server";
import { analyzeSongStructure } from "@/lib/ai/analyze";
import { GenerationError } from "@/lib/ai/errors";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ worldId: string; storyId: string; songId: string }> },
) {
  try {
    const { worldId, storyId, songId } = await params;
    await analyzeSongStructure({ worldId, storyId, songId });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Analysis error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to analyze song" },
      { status: err instanceof GenerationError ? err.status : 500 },
    );
  }
}
