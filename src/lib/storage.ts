import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const region = process.env.S3_REGION ?? "us-east-1";
const endpoint = process.env.S3_ENDPOINT;
const bucket = process.env.S3_BUCKET;
const accessKeyId = process.env.S3_ACCESS_KEY;
const secretAccessKey = process.env.S3_SECRET_KEY;
const forcePathStyle = process.env.S3_FORCE_PATH_STYLE === "true";

if (!bucket) throw new Error("S3_BUCKET is required");
if (!accessKeyId) throw new Error("S3_ACCESS_KEY is required");
if (!secretAccessKey) throw new Error("S3_SECRET_KEY is required");

export const s3 = new S3Client({
  region,
  endpoint,
  credentials: { accessKeyId, secretAccessKey },
  forcePathStyle,
});

export const S3_BUCKET = bucket;

export async function putObject(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string | undefined,
): Promise<void> {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

export async function presignedGetUrl(
  key: string,
  ttlSec = 3600,
): Promise<string> {
  return getSignedUrl(
    s3,
    new GetObjectCommand({ Bucket: bucket, Key: key }),
    { expiresIn: ttlSec },
  );
}

export async function presignedPutUrl(
  key: string,
  contentType: string,
  ttlSec = 3600,
  contentLength?: number,
): Promise<string> {
  return getSignedUrl(
    s3,
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      // When set, Content-Length is part of the SigV4 signature. The browser
      // sets Content-Length automatically from the actual body, so any PUT
      // whose size differs from the declared fileSize fails signature check.
      ...(contentLength != null ? { ContentLength: contentLength } : {}),
    }),
    { expiresIn: ttlSec },
  );
}

export async function headObject(key: string): Promise<{ contentLength: number | undefined }> {
  const res = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  return { contentLength: res.ContentLength };
}

export async function deleteObject(key: string): Promise<void> {
  await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

export async function getObjectBuffer(key: string): Promise<Uint8Array> {
  const res = await s3.send(
    new GetObjectCommand({ Bucket: bucket, Key: key }),
  );
  if (!res.Body) throw new Error(`S3 object has no body: ${key}`);
  return res.Body.transformToByteArray();
}

/**
 * Stream an object's body without buffering it fully in memory.
 * Used by bounded-memory exports (e.g. storyboard ZIP streaming).
 */
export async function getObjectStream(key: string): Promise<ReadableStream<Uint8Array>> {
  const res = await s3.send(
    new GetObjectCommand({ Bucket: bucket, Key: key }),
  );
  if (!res.Body) throw new Error(`S3 object has no body: ${key}`);
  return res.Body.transformToWebStream();
}
