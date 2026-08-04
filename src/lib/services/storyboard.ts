import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { images, songClips, storySongs, videos, type SongSection } from "@/db/schema";
import { deleteObject } from "@/lib/storage";

export type NewClipSpec = {
  description: string;
  position: number;
  sectionIndex: number;
};

/**
 * Atomically replaces a song's storyboard: sections + clips are swapped in a
 * single DB transaction so the song can never end up with new sections but no
 * clips (or vice versa). Old media is cleaned up SAFELY: the replaced clips'
 * image/video S3 keys are snapshotted first, rows are removed in the
 * transaction (video rows cascade via FK; orphaned image rows are deleted
 * explicitly since `images` has no FK to `song_clips`), and only AFTER the
 * transaction commits are the old objects best-effort deleted from storage.
 * If the transaction fails, nothing is deleted from storage.
 */
export async function replaceStoryboard(args: {
  songId: string;
  sections: SongSection[];
  prompt: string | null;
  clips: NewClipSpec[];
}): Promise<void> {
  const { songId, sections, prompt, clips } = args;

  // Snapshot the old clips' media keys BEFORE deleting anything, so we know
  // exactly which storage objects to remove after the transaction commits.
  const oldClips = await db
    .select({ id: songClips.id })
    .from(songClips)
    .where(eq(songClips.songId, songId));
  const oldClipIds = oldClips.map((c) => c.id);

  const oldS3Keys: string[] = [];
  if (oldClipIds.length > 0) {
    const [oldImages, oldVideos] = await Promise.all([
      db
        .select({ s3Key: images.s3Key })
        .from(images)
        .where(and(eq(images.ownerKind, "song_clip"), inArray(images.ownerId, oldClipIds))),
      db
        .select({ s3Key: videos.s3Key })
        .from(videos)
        .where(and(eq(videos.ownerKind, "song_clip"), inArray(videos.ownerId, oldClipIds))),
    ]);
    oldS3Keys.push(...oldImages.map((r) => r.s3Key), ...oldVideos.map((r) => r.s3Key));
  }

  await db.transaction(async (tx) => {
    await tx
      .update(storySongs)
      .set({ sections, prompt, updatedAt: new Date() })
      .where(eq(storySongs.id, songId));

    if (oldClipIds.length > 0) {
      // Deleting clips removes their video rows via the FK cascade.
      await tx.delete(songClips).where(eq(songClips.songId, songId));
      // images has no FK to song_clips — remove the orphaned rows explicitly
      // so they don't linger after their clips are gone.
      await tx
        .delete(images)
        .where(and(eq(images.ownerKind, "song_clip"), inArray(images.ownerId, oldClipIds)));
    }

    if (clips.length > 0) {
      await tx.insert(songClips).values(clips.map((c) => ({ songId, ...c })));
    }
  });

  // Safe cleanup phase: the new storyboard is committed, so the old objects
  // can no longer be referenced. Best-effort — a storage hiccup must never
  // fail the regeneration itself.
  await Promise.all(oldS3Keys.map((key) => deleteObject(key).catch(() => {})));
}
