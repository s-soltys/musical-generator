import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { images, type ImageOwnerKind } from "@/db/schema";
import { presignedGetUrl } from "@/lib/storage";

export type HydratedImage = {
  id: string;
  url: string;
  s3Key: string;
  position: number;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  ownerId: string;
};

// Simple in-memory cache for presigned URLs (1-hour TTL)
const urlCache = new Map<string, { url: string; expires: number }>();
const CACHE_TTL = 3_600_000; // 1 hour

function getCachedUrl(s3Key: string): string | null {
  const entry = urlCache.get(s3Key);
  if (entry && entry.expires > Date.now()) return entry.url;
  urlCache.delete(s3Key);
  return null;
}

function setCachedUrl(s3Key: string, url: string) {
  urlCache.set(s3Key, { url, expires: Date.now() + CACHE_TTL });
  // Evict stale entries if cache grows too large
  if (urlCache.size > 1000) {
    const now = Date.now();
    for (const [key, entry] of urlCache) {
      if (entry.expires <= now) urlCache.delete(key);
    }
  }
}

export async function loadImages(
  ownerKind: ImageOwnerKind,
  ownerIds: string | string[],
): Promise<HydratedImage[]> {
  const ids = Array.isArray(ownerIds) ? ownerIds : [ownerIds];
  if (ids.length === 0) return [];

  const rows = await db
    .select()
    .from(images)
    .where(
      and(eq(images.ownerKind, ownerKind), inArray(images.ownerId, ids)),
    )
    .orderBy(asc(images.position), asc(images.createdAt));

  return Promise.all(
    rows.map(async (r) => {
      const cached = getCachedUrl(r.s3Key);
      const url = cached ?? await presignedGetUrl(r.s3Key);
      if (!cached) setCachedUrl(r.s3Key, url);
      return {
        id: r.id,
        url,
        s3Key: r.s3Key,
        position: r.position,
        mimeType: r.mimeType,
        width: r.width,
        height: r.height,
        ownerId: r.ownerId,
      };
    }),
  );
}

export function jsonError(status: number, message: string, details?: unknown) {
  return new Response(JSON.stringify({ error: message, details }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Parse a request body with a zod schema, returning the typed data or a
 * pre-built 400 `Response`. Replaces the per-route boilerplate:
 * `req.json().catch(() => null)` + `schema.safeParse()` + `jsonError(400, ...)`.
 */
export function parseBody<S extends z.ZodTypeAny>(
  schema: S,
  body: unknown,
): { success: true; data: z.infer<S> } | { success: false; response: Response } {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { success: false, response: jsonError(400, "Invalid input", parsed.error.flatten()) };
  }
  return { success: true, data: parsed.data };
}

/** Group hydrated items by their polymorphic `ownerId`. */
export function groupByOwner<T extends { ownerId: string }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const bucket = map.get(item.ownerId);
    if (bucket) bucket.push(item);
    else map.set(item.ownerId, [item]);
  }
  return map;
}

/**
 * Load and presign images for a set of owners, grouped by `ownerId`.
 * Consolidates the identical loadImages + Map group-by-ownerId hydration loop
 * that was previously repeated in the worlds/stories/characters/locations/clips
 * services. Empty owner lists short-circuit without a DB query.
 */
export async function hydrateImages(
  ownerKind: ImageOwnerKind,
  ownerIds: string[],
): Promise<Map<string, HydratedImage[]>> {
  if (ownerIds.length === 0) return new Map();
  return groupByOwner(await loadImages(ownerKind, ownerIds));
}

export function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code: unknown }).code === "23505"
  );
}
