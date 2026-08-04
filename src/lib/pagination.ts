/**
 * Shared pagination helpers for list API routes.
 *
 * Routes keep full backward compatibility: when the caller does not pass a
 * `limit` query param, they return a plain array exactly as before. When
 * `limit` is present, they return a `{ items, total, limit, offset, hasMore }`
 * envelope so clients can implement "load more" without unbounded payloads.
 */

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

export type PaginationParams = {
  limit: number;
  offset: number;
};

export type Paginated<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
};

/**
 * Parse `limit`/`offset` query params.
 * Returns null when no `limit` param is present (caller should return the
 * legacy unbounded array shape). Invalid values fall back to defaults rather
 * than erroring, and `limit` is clamped to [1, MAX_PAGE_SIZE].
 */
export function parsePagination(
  searchParams: URLSearchParams | null | undefined,
): PaginationParams | null {
  const rawLimit = searchParams?.get("limit");
  if (rawLimit === null || rawLimit === undefined || rawLimit === "") return null;

  const parsedLimit = Number.parseInt(rawLimit, 10);
  const parsedOffset = Number.parseInt(searchParams?.get("offset") ?? "0", 10);

  const limit = Number.isFinite(parsedLimit)
    ? Math.min(Math.max(1, parsedLimit), MAX_PAGE_SIZE)
    : DEFAULT_PAGE_SIZE;
  const offset = Number.isFinite(parsedOffset) ? Math.max(0, parsedOffset) : 0;

  return { limit, offset };
}

export function paginatedResponse<T>(
  items: T[],
  total: number,
  params: PaginationParams,
): Paginated<T> {
  return {
    items,
    total,
    limit: params.limit,
    offset: params.offset,
    hasMore: params.offset + items.length < total,
  };
}

/** Response for routes that still want a sane cap on the legacy unbounded shape. */
export function pageSizeOrDefault(limit: number | null): number {
  return limit ?? MAX_PAGE_SIZE;
}
