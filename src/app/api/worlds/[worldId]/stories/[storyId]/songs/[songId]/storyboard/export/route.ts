import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { images, songClips, stories, storySongs, videos, worlds } from "@/db/schema";
import type { SongSection } from "@/db/schema";
import { jsonError } from "@/lib/server";
import { getObjectStream, headObject } from "@/lib/storage";
import { selectClipMedia } from "@/lib/utils";
import {
  createZipStream,
  zipStreamContentLength,
  type ZipStreamEntry,
} from "@/lib/zip";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = {
  params: Promise<{ worldId: string; storyId: string; songId: string }>;
};

type ExportClip = {
  id: string;
  name: string;
  description: string;
  sectionIndex: number;
  position: number;
  startSeconds: number;
  durationSeconds: number;
  lane: number;
  kind: "video" | "image";
  zipPath: string;
  resourceId: string;
  transition: string | null;
};

export async function GET(_req: Request, { params }: Ctx) {
  const { worldId, storyId, songId } = await params;

  const [story] = await db
    .select()
    .from(stories)
    .where(and(eq(stories.id, storyId), eq(stories.worldId, worldId)));
  if (!story) return jsonError(404, "Story not found");

  const [world] = await db
    .select()
    .from(worlds)
    .where(eq(worlds.id, story.worldId));

  const [song] = await db
    .select()
    .from(storySongs)
    .where(and(eq(storySongs.id, songId), eq(storySongs.storyId, storyId)));
  if (!song || song.archived) return jsonError(404, "Song not found");

  const clips = await db
    .select()
    .from(songClips)
    .where(eq(songClips.songId, song.id))
    .orderBy(asc(songClips.sectionIndex), asc(songClips.position));

  const clipIds = clips.map((clip) => clip.id);
  const [clipImages, clipVideos] =
    clipIds.length > 0
      ? await Promise.all([
          db.select().from(images).where(inArray(images.ownerId, clipIds)),
          db.select().from(videos).where(inArray(videos.ownerId, clipIds)),
        ])
      : [[], []];

  const baseName = safeName(`${story.name}-${song.name}-storyboard`);
  const songExt = extensionFor(song.s3Key, song.mimeType, "mp3");
  const songPath = `music/${safeName(song.name)}.${songExt}`;
  const songDuration = timelineDuration(song);

  // The ZIP is emitted as a stream, so we can't know per-entry sizes while
  // writing. Cheap HEAD requests collected up front let us send an exact
  // Content-Length for accurate browser download progress. If any size is
  // unknown (HEAD fails or no Content-Length), we fall back to chunked
  // transfer encoding entirely — still a fully valid streamed ZIP.
  const sizeByKey = new Map<string, number>();
  const mediaToSize = new Set<string>([song.s3Key]);
  for (const clip of clips) {
    const selection = selectClipMedia(clipWithMedia(clip, clipVideos, clipImages));
    if (selection.video || selection.image) {
      const media = selection.video ?? selection.image!;
      mediaToSize.add(media.s3Key);
    }
  }
  const missingKeys = new Set<string>();
  await Promise.all(
    [...mediaToSize].map(async (key) => {
      try {
        const { contentLength } = await headObject(key);
        if (contentLength != null) sizeByKey.set(key, contentLength);
      } catch (error) {
        // Definitively missing objects fail the export up front (a ZIP stream
        // can't recover mid-flight). Transient HEAD errors only mean we omit
        // the exact Content-Length and fall back to chunked encoding.
        if (isMissingObject(error)) missingKeys.add(key);
      }
    }),
  );

  if (missingKeys.size > 0) {
    return jsonError(
      409,
      `Some storyboard media is missing from storage: ${[...missingKeys].join(", ")}`,
    );
  }

  const zipEntries: ZipStreamEntry[] = [
    {
      path: songPath,
      stream: () => getObjectStream(song.s3Key),
      sizeBytes: sizeByKey.get(song.s3Key),
    },
  ];

  const exportClips: ExportClip[] = [];
  const missingClips: Array<{ id: string; description: string; sectionIndex: number }> = [];
  // Overlap-aware lane assignment: each clip goes on the first lane whose last
  // clip ends at or before this clip's start; otherwise a new lane is opened.
  // Same-start clips therefore land on separate lanes, and overlapping explicit
  // windows can never share a track.
  const lanes: Array<{ end: number }> = [];
  const laneOf = (start: number, duration: number): number => {
    for (let i = 0; i < lanes.length; i++) {
      if (lanes[i].end <= start) {
        lanes[i] = { end: start + duration };
        return i;
      }
    }
    lanes.push({ end: start + duration });
    return lanes.length - 1;
  };

  for (const clip of clips) {
    const section = song.sections?.[clip.sectionIndex];
    if (!section) {
      missingClips.push({
        id: clip.id,
        description: clip.description,
        sectionIndex: clip.sectionIndex,
      });
      continue;
    }

    const { video, image } = selectClipMedia(clipWithMedia(clip, clipVideos, clipImages));
    const media = video ?? image;

    if (!media) {
      missingClips.push({
        id: clip.id,
        description: clip.description,
        sectionIndex: clip.sectionIndex,
      });
      continue;
    }

    const kind: "video" | "image" = video ? "video" : "image";
    // Explicit per-clip timing wins; otherwise fall back to the song-analysis
    // block (section start, share bounded by the block duration).
    const blockStart = clip.startSeconds ?? section.startSeconds;
    const blockDuration = Math.max(1, section.endSeconds - section.startSeconds);
    // Defaults: videos use their own duration; stills fill the remaining
    // section time from their (possibly explicit) start.
    const remainingInSection = Math.max(1, section.endSeconds - blockStart);
    const defaultMediaDuration =
      kind === "video"
        ? video?.durationSeconds || Math.min(blockDuration, 8)
        : remainingInSection;
    // Never run past the sequence end — a clip placed beyond the song duration
    // would be silently truncated out of the timeline by the NLE.
    const mediaDuration = Math.min(
      clip.durationSeconds ?? defaultMediaDuration,
      Math.max(1, songDuration - blockStart),
    );
    const lane = laneOf(blockStart, mediaDuration) + 1;

    const ext = extensionFor(media.s3Key, media.mimeType, kind === "video" ? "mp4" : "png");
    const fileName = `${String(clip.sectionIndex + 1).padStart(2, "0")}-${String(
      clip.position + 1,
    ).padStart(2, "0")}-${safeName(clip.description).slice(0, 48)}.${ext}`;
    const zipPath = `clips/${fileName}`;

    zipEntries.push({
      path: zipPath,
      stream: () => getObjectStream(media.s3Key),
      sizeBytes: sizeByKey.get(media.s3Key),
    });
    exportClips.push({
      id: clip.id,
      name: fileName,
      description: clip.description,
      sectionIndex: clip.sectionIndex,
      position: clip.position,
      startSeconds: blockStart,
      durationSeconds: mediaDuration,
      lane,
      kind,
      zipPath,
      resourceId: `r${exportClips.length + 3}`,
      transition: clip.transition,
    });
  }

  const hasSubtitles = Boolean(song.subtitles?.trim());

  const manifest = {
    version: 1,
    exportedAt: new Date().toISOString(),
    story: { id: story.id, name: story.name },
    song: {
      id: song.id,
      name: song.name,
      path: songPath,
      durationSeconds: songDuration,
    },
    clips: exportClips.map((clip) => ({
      id: clip.id,
      description: clip.description,
      sectionIndex: clip.sectionIndex,
      position: clip.position,
      startSeconds: clip.startSeconds,
      durationSeconds: clip.durationSeconds,
      lane: clip.lane,
      kind: clip.kind,
      transition: clip.transition,
      path: clip.zipPath,
    })),
    missingClips,
    subtitles: hasSubtitles ? "subtitles.srt" : null,
  };

  zipEntries.push({
    path: "timeline.fcpxml",
    data: buildFcpxml({
      projectName: `${story.name} - ${song.name}`,
      songPath,
      songName: song.name,
      songDuration,
      clips: exportClips,
    }),
  });
  zipEntries.push({ path: "timeline.json", data: JSON.stringify(manifest, null, 2) });

  if (hasSubtitles) {
    zipEntries.push({ path: "subtitles.srt", data: song.subtitles! });
  }

  zipEntries.push({
    path: "metadata.json",
    data: JSON.stringify(
      {
        version: 1,
        exportedAt: manifest.exportedAt,
        world: world ? { id: world.id, name: world.name } : { id: story.worldId },
        story: {
          id: story.id,
          name: story.name,
          description: story.description,
        },
        song: {
          id: song.id,
          name: song.name,
          source: song.source,
          model: song.model,
          prompt: song.prompt,
          transcript: song.transcript,
          costUsd: song.costUsd,
          lengthSeconds: song.lengthSeconds,
          path: songPath,
        },
        sections: song.sections ?? [],
        clips: manifest.clips,
        missingClips,
        subtitles: hasSubtitles ? "subtitles.srt" : null,
      },
      null,
      2,
    ),
  });

  zipEntries.push({
    path: "README.txt",
    data: [
      "Storyboard export",
      "",
      "Import timeline.fcpxml into DaVinci Resolve.",
      "Media paths are relative to this extracted folder.",
      "Each storyboard clip is placed at the start of its song-analysis block",
      "(or at its explicit timeline position when set in the editor).",
      "When multiple clips share the same block start time, they are placed on separate video lanes.",
      "Clips with generated video use that video; otherwise the latest clip image is used as a still.",
      "Captions/subtitles, when present, are exported as subtitles.srt.",
      "Project metadata and generation prompts are exported as metadata.json.",
      "Per-clip transitions (cut/fade/dissolve) are recorded in timeline.json;",
      "the FCPXML import does not encode transition effects yet.",
      "",
    ].join("\n"),
  });

  const headers: Record<string, string> = {
    "content-type": "application/zip",
    "content-disposition": `attachment; filename="${baseName}.zip"`,
  };
  const contentLength = zipStreamContentLength(zipEntries);
  if (contentLength != null) headers["content-length"] = contentLength.toString();

  return new Response(createZipStream(zipEntries), { headers });
}

function buildFcpxml(args: {
  projectName: string;
  songPath: string;
  songName: string;
  songDuration: number;
  clips: ExportClip[];
}) {
  const audioId = "r2";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="FFVideoFormat1080p30" frameDuration="1/30s" width="1920" height="1080"/>
    <asset id="${audioId}" name="${xmlEscape(args.songName)}" src="${xmlEscape(
      uriPath(args.songPath),
    )}" start="0s" duration="${fcpxTime(args.songDuration)}" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"/>
${args.clips
  .map(
    (clip) =>
      `    <asset id="${clip.resourceId}" name="${xmlEscape(clip.name)}" src="${xmlEscape(
        uriPath(clip.zipPath),
      )}" start="0s" duration="${fcpxTime(clip.durationSeconds)}" hasVideo="1" format="r1"/>`,
  )
  .join("\n")}
  </resources>
  <library>
    <event name="${xmlEscape(args.projectName)}">
      <project name="${xmlEscape(args.projectName)}">
        <sequence format="r1" duration="${fcpxTime(args.songDuration)}" tcStart="0s" tcFormat="NDF">
          <spine>
            <asset-clip name="${xmlEscape(args.songName)}" ref="${audioId}" offset="0s" start="0s" duration="${fcpxTime(
              args.songDuration,
            )}" lane="-1"/>
${args.clips
  .map(
    (clip) =>
      `            <asset-clip name="${xmlEscape(clip.name)}" ref="${clip.resourceId}" offset="${fcpxTime(
        clip.startSeconds,
      )}" start="0s" duration="${fcpxTime(clip.durationSeconds)}" lane="${clip.lane}"/>`,
  )
  .join("\n")}
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
}

function timelineDuration(song: typeof storySongs.$inferSelect) {
  const sectionsEnd = Math.max(0, ...(song.sections || []).map((section: SongSection) => section.endSeconds));
  return Math.max(1, song.lengthSeconds || sectionsEnd);
}

function fcpxTime(seconds: number) {
  if (seconds <= 0) return "0s";
  return `${Math.max(1, Math.round(seconds * 1000))}/1000s`;
}

function safeName(value: string) {
  return (
    value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "storyboard"
  );
}

function extensionFor(s3Key: string, mimeType: string | null, fallback: string) {
  const fromKey = s3Key.split(".").pop()?.toLowerCase();
  if (fromKey && /^[a-z0-9]{2,5}$/.test(fromKey)) return fromKey;
  const normalized = mimeType?.split(";")[0]?.trim().toLowerCase();
  if (normalized === "audio/mpeg") return "mp3";
  if (normalized === "video/mp4") return "mp4";
  if (normalized === "video/webm") return "webm";
  if (normalized === "image/jpeg") return "jpg";
  if (normalized === "image/png") return "png";
  if (normalized === "image/webp") return "webp";
  return fallback;
}

function uriPath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

function xmlEscape(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** True when the S3 error means the object does not exist (404 / NoSuchKey). */
function isMissingObject(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { Code?: string; $metadata?: { httpStatusCode?: number } };
  return err.Code === "NoSuchKey" || err.$metadata?.httpStatusCode === 404;
}

/**
 * Attaches a clip's media arrays (filtered from the batch queries) so the
 * shared `selectClipMedia` hierarchy can be applied server-side — the single
 * source of truth for asset selection shared with the client preview.
 */
function clipWithMedia(
  clip: { id: string; selectedVideoId: string | null; selectedImageId: string | null },
  clipVideos: Array<{ id: string; ownerKind: string; ownerId: string; position: number; s3Key: string; mimeType: string | null; durationSeconds: number | null }>,
  clipImages: Array<{ id: string; ownerKind: string; ownerId: string; position: number; s3Key: string; mimeType: string | null }>,
) {
  return {
    ...clip,
    videos: clipVideos.filter((item) => item.ownerKind === "song_clip" && item.ownerId === clip.id),
    images: clipImages.filter((item) => item.ownerKind === "song_clip" && item.ownerId === clip.id),
  };
}
