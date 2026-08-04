import { count, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { aiCalls } from "@/db/schema";
import type { ListOptions } from "./messages";

export async function getAiCalls(storyId: string, opts?: ListOptions) {
  const query = db
    .select()
    .from(aiCalls)
    .where(eq(aiCalls.storyId, storyId))
    .orderBy(desc(aiCalls.createdAt));

  if (opts?.limit != null) query.limit(opts.limit);
  if (opts?.offset) query.offset(opts.offset);

  return query;
}

export async function countAiCalls(storyId: string) {
  const rows = await db
    .select({ value: count() })
    .from(aiCalls)
    .where(eq(aiCalls.storyId, storyId));
  return rows[0]?.value ?? 0;
}

export async function createAiCall(data: typeof aiCalls.$inferInsert) {
  const [row] = await db.insert(aiCalls).values(data).returning();
  return row;
}
