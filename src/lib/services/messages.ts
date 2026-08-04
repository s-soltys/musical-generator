import { count, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { storyMessages } from "@/db/schema";

export type ListOptions = { limit?: number | null; offset?: number };

export async function getMessages(storyId: string, opts?: ListOptions) {
  const query = db
    .select()
    .from(storyMessages)
    .where(eq(storyMessages.storyId, storyId))
    .orderBy(storyMessages.createdAt);

  if (opts?.limit != null) query.limit(opts.limit);
  if (opts?.offset) query.offset(opts.offset);

  return query;
}

export async function countMessages(storyId: string) {
  const rows = await db
    .select({ value: count() })
    .from(storyMessages)
    .where(eq(storyMessages.storyId, storyId));
  return rows[0]?.value ?? 0;
}

export async function createMessage(data: typeof storyMessages.$inferInsert) {
  const [row] = await db.insert(storyMessages).values(data).returning();
  return row;
}
