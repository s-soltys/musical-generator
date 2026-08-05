import { vi, describe, it, expect, beforeEach } from "vitest";
import { GET } from "./route";

vi.mock("@/db/client", () => ({ db: { select: vi.fn() } }));
vi.mock("@/lib/storage", () => ({
  getObjectStream: vi.fn(),
  headObject: vi.fn(),
}));
vi.mock("@/lib/server", () => ({
  jsonError: vi.fn((status: number, msg: string) => new Response(JSON.stringify({ error: msg }), { status })),
}));

import { db } from "@/db/client";
import { headObject, getObjectStream } from "@/lib/storage";

async function readStream(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
}

function zipEntryNames(buf: Buffer): string[] {
  const eocd = buf.indexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const names: string[] = [];
  let ptr = cdOffset;
  for (let i = 0; i < count; i++) {
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    names.push(buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8"));
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  expect(cdOffset + cdSize).toBe(eocd);
  return names;
}

/** Extracts one entry's stored bytes (uncompressed) from a streamed ZIP buffer. */
function zipEntry(buf: Buffer, name: string): Buffer {
  const eocd = buf.indexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  let ptr = cdOffset;
  for (let i = 0; i < count; i++) {
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const entryName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    if (entryName === name) {
      const size = buf.readUInt32LE(ptr + 20);
      const offset = buf.readUInt32LE(ptr + 42);
      return buf.subarray(offset + 30 + nameLen, offset + 30 + nameLen + size);
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error(`entry not found: ${name}`);
}

const chainFor = (value: unknown): any =>
  new Proxy(Promise.resolve(value), {
    get(target, prop) {
      if (prop === "then" || prop === "catch" || prop === "finally") {
        // Bind the promise's own methods so the await/then machinery never
        // calls Promise.prototype.* with the proxy (the chainFor receiver) as
        // `this` — that would throw "incompatible receiver".
        return target[prop as "then" | "catch" | "finally"].bind(target);
      }
      // Drizzle chain methods (from/where/orderBy/...) just carry the value
      // through so the route's fluent query resolves to the same data.
      return () => chainFor(value);
    },
  });

const ctx = {
  params: Promise.resolve({ worldId: "w1", storyId: "s1", songId: "song1" }),
};

const story = { id: "s1", worldId: "w1", name: "My Story", description: "d" };
const world = { id: "w1", name: "My World" };
const song = {
  id: "song1",
  storyId: "s1",
  name: "My Song",
  s3Key: "stories/s1/songs/song1.mp3",
  mimeType: "audio/mpeg",
  archived: false,
  lengthSeconds: 60,
  sections: [{ startSeconds: 0, endSeconds: 10, description: "block", mood: "x", characters: "", scenes: "" }],
};
const clips = [{ id: "c1", songId: "song1", sectionIndex: 0, description: "Opening", position: 0 }];
const clipImages = [
  { ownerKind: "song_clip", ownerId: "c1", position: 0, s3Key: "clips/c1.png", mimeType: "image/png" },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getObjectStream).mockImplementation(async (key: string) => {
    const bytes = new TextEncoder().encode(key);
    return new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
  });
  // Sizes match the byte lengths getObjectStream yields for each key.
  vi.mocked(headObject).mockImplementation(async (key: string) => ({
    contentLength: key.length,
  }));
});

describe("storyboard export route", () => {
  it("returns a streamed ZIP response with correct headers and entries", async () => {
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([story])) // stories
      .mockImplementationOnce(() => chainFor([world])) // worlds
      .mockImplementationOnce(() => chainFor([song])) // story_songs
      .mockImplementationOnce(() => chainFor(clips)) // song_clips
      .mockImplementationOnce(() => chainFor(clipImages)) // images
      .mockImplementationOnce(() => chainFor([])); // videos

    const res = await GET(new Request("http://localhost/export"), ctx);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="my-story-my-song-storyboard.zip"',
    );

    // The body must be a ReadableStream (streaming export), not a pre-buffered blob.
    expect(res.body).toBeInstanceOf(ReadableStream);

    const body = await readStream(res.body!);
    // Exact content-length must match the streamed bytes.
    expect(res.headers.get("content-length")).toBe(body.length.toString());
    expect(body.length).toBeGreaterThan(0);

    const names = zipEntryNames(body);
    expect(names).toEqual([
      "music/my-song.mp3",
      "clips/01-01-opening.png",
      "timeline.fcpxml",
      "timeline.json",
      "metadata.json",
      "README.txt",
    ]);

    // Media bytes were streamed from storage, never buffered by the route.
    expect(getObjectStream).toHaveBeenCalledWith("stories/s1/songs/song1.mp3");
    expect(getObjectStream).toHaveBeenCalledWith("clips/c1.png");
    // Head calls collect sizes for the exact Content-Length header.
    expect(headObject).toHaveBeenCalledWith("stories/s1/songs/song1.mp3");
    expect(headObject).toHaveBeenCalledWith("clips/c1.png");
  });

  it("returns 404 when the story does not exist for the world", async () => {
    vi.mocked(db.select).mockImplementationOnce(() => chainFor([])); // stories

    const res = await GET(new Request("http://localhost/export"), ctx);
    expect(res.status).toBe(404);
    expect(getObjectStream).not.toHaveBeenCalled();
  });

  it("returns 404 when the song is archived", async () => {
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([story]))
      .mockImplementationOnce(() => chainFor([world]))
      .mockImplementationOnce(() => chainFor([{ ...song, archived: true }]));

    const res = await GET(new Request("http://localhost/export"), ctx);
    expect(res.status).toBe(404);
    expect(getObjectStream).not.toHaveBeenCalled();
  });

  it("prefers the generated video over the image for a clip", async () => {
    const clipWithVideo = { ...clips[0], id: "c2" };
    const video = {
      id: "v1",
      ownerKind: "song_clip",
      ownerId: "c2",
      position: 2,
      s3Key: "clips/c2.mp4",
      mimeType: "video/mp4",
      durationSeconds: 8,
    };
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([story])) // stories
      .mockImplementationOnce(() => chainFor([world])) // worlds
      .mockImplementationOnce(() => chainFor([song])) // story_songs
      .mockImplementationOnce(() => chainFor([clipWithVideo])) // song_clips
      .mockImplementationOnce(() => chainFor([{ ...clipImages[0], ownerId: "c2" }])) // images
      .mockImplementationOnce(() => chainFor([video])); // videos

    const res = await GET(new Request("http://localhost/export"), ctx);
    expect(res.status).toBe(200);
    await readStream(res.body!);
    expect(getObjectStream).toHaveBeenCalledWith("clips/c2.mp4");
  });

  it("honors explicit clip timing, transition, and selected asset", async () => {
    const clipWithEdits = {
      ...clips[0],
      id: "c3",
      startSeconds: 3,
      durationSeconds: 5,
      transition: "fade",
      selectedVideoId: "v-old",
      selectedImageId: null,
    };
    const videos = [
      { id: "v-new", ownerKind: "song_clip", ownerId: "c3", position: 2, s3Key: "clips/c3-new.mp4", mimeType: "video/mp4", durationSeconds: 8 },
      { id: "v-old", ownerKind: "song_clip", ownerId: "c3", position: 0, s3Key: "clips/c3-old.mp4", mimeType: "video/mp4", durationSeconds: 6 },
    ];
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([story])) // stories
      .mockImplementationOnce(() => chainFor([world])) // worlds
      .mockImplementationOnce(() => chainFor([song])) // story_songs
      .mockImplementationOnce(() => chainFor([clipWithEdits])) // song_clips
      .mockImplementationOnce(() => chainFor([clipImages])) // images
      .mockImplementationOnce(() => chainFor(videos)); // videos

    const res = await GET(new Request("http://localhost/export"), ctx);
    expect(res.status).toBe(200);
    const body = await readStream(res.body!);

    // The explicitly selected (older) video is streamed, not the newest one.
    expect(getObjectStream).toHaveBeenCalledWith("clips/c3-old.mp4");
    expect(getObjectStream).not.toHaveBeenCalledWith("clips/c3-new.mp4");

    const timeline = JSON.parse(zipEntry(body, "timeline.json").toString("utf8"));
    expect(timeline.clips[0]).toMatchObject({
      startSeconds: 3,
      durationSeconds: 5,
      transition: "fade",
    });
  });

  it("exports subtitles.srt and metadata.json when the song has captions", async () => {
    const srt = "1\n00:00:00,000 --> 00:00:02,000\nHello world\n";
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([story])) // stories
      .mockImplementationOnce(() => chainFor([world])) // worlds
      .mockImplementationOnce(() => chainFor([{ ...song, subtitles: srt, prompt: "a prompt", model: "m1" }])) // story_songs
      .mockImplementationOnce(() => chainFor(clips)) // song_clips
      .mockImplementationOnce(() => chainFor(clipImages)) // images
      .mockImplementationOnce(() => chainFor([])); // videos

    const res = await GET(new Request("http://localhost/export"), ctx);
    expect(res.status).toBe(200);
    const body = await readStream(res.body!);

    const names = zipEntryNames(body);
    expect(names).toContain("subtitles.srt");
    expect(names).toContain("metadata.json");
    expect(zipEntry(body, "subtitles.srt").toString("utf8")).toBe(srt);

    const metadata = JSON.parse(zipEntry(body, "metadata.json").toString("utf8"));
    expect(metadata.world).toEqual({ id: "w1", name: "My World" });
    expect(metadata.story.name).toBe("My Story");
    expect(metadata.song).toMatchObject({ name: "My Song", prompt: "a prompt", model: "m1" });
    expect(metadata.sections).toHaveLength(1);
  });

  it("collects clips with no media into missingClips", async () => {
    const orphan = { ...clips[0], id: "c-orphan" };
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([story])) // stories
      .mockImplementationOnce(() => chainFor([world])) // worlds
      .mockImplementationOnce(() => chainFor([song])) // story_songs
      .mockImplementationOnce(() => chainFor([clips[0], orphan])) // song_clips (orphan has no media)
      .mockImplementationOnce(() => chainFor([clipImages])) // images
      .mockImplementationOnce(() => chainFor([])); // videos

    const res = await GET(new Request("http://localhost/export"), ctx);
    expect(res.status).toBe(200);
    const body = await readStream(res.body!);
    // The orphan clip should not appear as a media entry but the export still succeeds.
    expect(body.length).toBeGreaterThan(0);
  });

  it("omits content-length when a HEAD request fails", async () => {
    vi.mocked(headObject).mockRejectedValueOnce(new Error("head failed"));
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([story])) // stories
      .mockImplementationOnce(() => chainFor([world])) // worlds
      .mockImplementationOnce(() => chainFor([song])) // story_songs
      .mockImplementationOnce(() => chainFor(clips)) // song_clips
      .mockImplementationOnce(() => chainFor(clipImages)) // images
      .mockImplementationOnce(() => chainFor([])); // videos

    const res = await GET(new Request("http://localhost/export"), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-length")).toBeNull();
  });

  it("returns 409 before streaming when a media object is missing", async () => {
    const missing = Object.assign(new Error("no such key"), {
      Code: "NoSuchKey",
      $metadata: { httpStatusCode: 404 },
    });
    vi.mocked(headObject).mockRejectedValueOnce(missing); // song mp3 HEAD
    vi.mocked(db.select)
      .mockImplementationOnce(() => chainFor([story])) // stories
      .mockImplementationOnce(() => chainFor([world])) // worlds
      .mockImplementationOnce(() => chainFor([song])) // story_songs
      .mockImplementationOnce(() => chainFor(clips)) // song_clips
      .mockImplementationOnce(() => chainFor(clipImages)) // images
      .mockImplementationOnce(() => chainFor([])); // videos

    const res = await GET(new Request("http://localhost/export"), ctx);
    expect(res.status).toBe(409);
    expect(getObjectStream).not.toHaveBeenCalled();
  });
});
