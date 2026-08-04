import { count, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { storyLyricsVersions } from "@/db/schema";
import type { ListOptions } from "./messages";

export async function getLyricsVersions(storyId: string, opts?: ListOptions) {
  const query = db
    .select()
    .from(storyLyricsVersions)
    .where(eq(storyLyricsVersions.storyId, storyId))
    .orderBy(desc(storyLyricsVersions.createdAt));

  if (opts?.limit != null) query.limit(opts.limit);
  if (opts?.offset) query.offset(opts.offset);

  return query;
}

export async function countLyricsVersions(storyId: string) {
  const rows = await db
    .select({ value: count() })
    .from(storyLyricsVersions)
    .where(eq(storyLyricsVersions.storyId, storyId));
  return rows[0]?.value ?? 0;
}

export async function createLyricsVersion(data: typeof storyLyricsVersions.$inferInsert) {
  const [row] = await db.insert(storyLyricsVersions).values(data).returning();
  return row;
}
