import { NextResponse } from "next/server";
import { z } from "zod";
import { transcribeSong } from "@/lib/ai/analyze";
import { GenerationError } from "@/lib/ai/errors";

const transcribeSchema = z.object({
  language: z.string().trim().min(1).max(50).optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ worldId: string; storyId: string; songId: string }> },
) {
  try {
    const { worldId, storyId, songId } = await params;
    const body = await req.json().catch(() => null);
    const parsed = transcribeSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid input", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    await transcribeSong({
      worldId,
      storyId,
      songId,
      language: parsed.data.language,
    });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("Transcription error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to transcribe song" },
      { status: err instanceof GenerationError ? err.status : 500 },
    );
  }
}
