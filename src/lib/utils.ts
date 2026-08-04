import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Picks the newest item from a position-ordered collection (images/videos).
 * Positions are assigned monotonically increasing per owner (max+1) both for
 * uploads and AI-generated media, so the highest position is always the most
 * recent. Returns null for an empty list.
 */
export function pickLatest<T extends { position: number }>(items: readonly T[]): T | null {
  let best: T | null = null;
  for (const item of items) {
    if (!best || item.position > best.position) best = item;
  }
  return best;
}

/**
 * Map an array with a bounded number of concurrent async operations.
 * Preserves input order in the result. Falls back to sequential when
 * `concurrency` is 1 or the array is empty.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  const workerCount = Math.min(Math.max(1, Math.floor(concurrency)), items.length);
  let nextIndex = 0;

  const worker = async () => {
    for (;;) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
