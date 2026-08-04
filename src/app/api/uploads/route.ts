import { deleteObject, headObject, presignedGetUrl } from "@/lib/storage";
import { jsonError } from "@/lib/server";
import { deleteImage, getImageById } from "@/lib/services/images";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Verifies that a presigned upload actually landed in S3 with the expected
 * size before the client is allowed to keep the image row.
 *
 * The presign endpoint records the row up-front so the client can upload
 * straight to S3. This POST is the "confirm" step: it HEADs the object and
 * compares Content-Length against the declared sizeBytes. On mismatch (or a
 * missing object) the just-created row and object are removed so the app never
 * shows broken images or leaks orphaned uploads.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const id: unknown = body?.id;
  if (typeof id !== "string" || !id) return jsonError(400, "image id required");

  const row = await getImageById(id);
  if (!row) return jsonError(404, "Image not found");

  try {
    const { contentLength } = await headObject(row.s3Key);
    if (contentLength === undefined || contentLength !== row.sizeBytes) {
      throw new Error(
        `S3 object size mismatch: expected ${row.sizeBytes ?? "unknown"}, got ${contentLength ?? "missing"}`,
      );
    }
  } catch {
    // Upload never completed (or was tampered with). Clean up the just-created
    // row and object so nothing broken is left behind.
    await deleteImage(row.id).catch(() => {});
    await deleteObject(row.s3Key).catch(() => {});
    return jsonError(409, "Upload verification failed: object missing or size mismatch");
  }

  return Response.json({
    verified: true,
    image: {
      ...row,
      url: await presignedGetUrl(row.s3Key),
    },
  });
}

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return jsonError(400, "id query param required");
  const row = await deleteImage(id);
  if (!row) return jsonError(404, "Image not found");
  await deleteObject(row.s3Key).catch(() => {});
  return new Response(null, { status: 204 });
}
