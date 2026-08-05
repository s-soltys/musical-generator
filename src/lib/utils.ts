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

type SelectableAsset = {
  id: string;
  position: number;
};

/**
 * Picks the media a clip should display/export: the EXPLICITLY selected
 * video/image (selectedVideoId wins over selectedImageId), otherwise the newest
 * generated video, otherwise the newest generated image. Mirrors the ZIP export
 * selection so the preview and the export always agree.
 */
export function selectClipMedia<
  V extends SelectableAsset,
  I extends SelectableAsset,
>(clip: {
  videos?: readonly V[];
  images?: readonly I[];
  selectedVideoId?: string | null;
  selectedImageId?: string | null;
}): { video: V | null; image: I | null } {
  const videos = clip.videos ?? [];
  const images = clip.images ?? [];

  if (clip.selectedVideoId) {
    const selected = videos.find((video) => video.id === clip.selectedVideoId);
    if (selected) return { video: selected, image: null };
  }
  if (clip.selectedImageId) {
    const selected = images.find((image) => image.id === clip.selectedImageId);
    if (selected) return { video: null, image: selected };
  }
  const video = pickLatest(videos);
  if (video) return { video, image: null };
  const image = pickLatest(images);
  return { video: null, image };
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
