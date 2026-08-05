#!/usr/bin/env node
/**
 * End-to-end integration test for the storyboard scene-editing + ZIP export
 * features, driven through the REAL HTTP API against a REAL Postgres (test DB)
 * and REAL MinIO. Run via `npm run test:e2e` (scripts/e2e/run-e2e.sh), which
 * provisions the test database, starts a dedicated server, and tears both down.
 *
 * Flow: world → character → story → song upload → sections/subtitles →
 * clips → clip image upload (presign/PUT/verify) → clip PATCH (timing,
 * transition, asset selection) → reorder → validation errors → ZIP export
 * (entries, manifest, selected-asset size, lanes) → S3 cleanup.
 */
import assert from "node:assert/strict";
import { DeleteObjectsCommand, S3Client } from "@aws-sdk/client-s3";

const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:31999";
const BUCKET = process.env.S3_BUCKET;
/** Keys created by this run; deleted once at the end (never mid-test). */
const createdKeys = new Set();

// ─── tiny fixtures ───────────────────────────────────────────────────────────
const MP3_BYTES = Buffer.concat([
  Buffer.from("ID3\x04\x00\x00\x00\x00\x00\x00", "binary"),
  Buffer.from("e2e-test-song", "utf8"),
]);
const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function s3() {
  return new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION || "us-east-1",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY,
      secretAccessKey: process.env.S3_SECRET_KEY,
    },
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  });
}

function trackKey(key) {
  if (BUCKET) createdKeys.add(key);
}

async function flushCreatedKeys() {
  if (!BUCKET || createdKeys.size === 0) return;
  try {
    await s3().send(
      new DeleteObjectsCommand({
        Bucket: BUCKET,
        Delete: { Objects: [...createdKeys].map((Key) => ({ Key })) },
      }),
    );
    console.log(`  cleaned ${createdKeys.size} media objects`);
  } catch (err) {
    console.warn(`[e2e] cleanup failed: ${err.message}`);
  }
}

// ─── tiny API client ─────────────────────────────────────────────────────────
async function request(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, init);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}

function json(method, path, data) {
  return request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data),
  });
}

// ─── streamed ZIP parsing (uncompressed entries, data-descriptor format) ─────
function parseZip(buf) {
  const sig = (s) => buf.indexOf(Buffer.from(s));
  const eocd = sig([0x50, 0x4b, 0x05, 0x06]);
  assert.ok(eocd >= 0, "ZIP end-of-central-directory signature present");
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  let ptr = cdOffset;
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(ptr), 0x02014b50, "central directory signature");
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const size = buf.readUInt32LE(ptr + 20);
    const offset = buf.readUInt32LE(ptr + 42);
    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    entries.push({
      name,
      size,
      data: buf.subarray(offset + 30 + nameLen, offset + 30 + nameLen + size),
    });
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  assert.equal(ptr, eocd, "central directory ends exactly at EOCD");
  return entries;
}

// ─── main flow ───────────────────────────────────────────────────────────────
const step = (name, fn) => {
  process.stdout.write(`  • ${name} ... `);
  return Promise.resolve(fn()).then((result) => {
    process.stdout.write("ok\n");
    return result;
  });
};

async function main() {
  const stamp = Date.now();

  // 1. World
  const world = await step("create world", async () => {
    const res = await json("POST", "/api/worlds", {
      name: `E2E World ${stamp}`,
      artStyle: "test",
      description: "e2e integration test",
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  });

  // 2. Character (stories require at least one)
  const character = await step("create character", async () => {
    const res = await json("POST", `/api/worlds/${world.id}/characters`, {
      name: `E2E Character ${stamp}`,
      description: "e2e",
    });
    assert.equal(res.status, 201);
    return res.body;
  });

  // 3. Story
  const story = await step("create story", async () => {
    const res = await json("POST", `/api/worlds/${world.id}/stories`, {
      name: `E2E Story ${stamp}`,
      description: "e2e integration test",
      characterIds: [character.id],
      locationIds: [],
      lengthSeconds: 60,
      lyrics: "",
    });
    assert.equal(res.status, 201);
    return res.body;
  });

  // 4. Song upload (multipart, no AI involved)
  const song = await step("upload song", async () => {
    const form = new FormData();
    form.append("file", new Blob([MP3_BYTES], { type: "audio/mpeg" }), "e2e-song.mp3");
    form.append("lengthSeconds", "60");
    const res = await request(`/api/worlds/${world.id}/stories/${story.id}/songs`, {
      method: "POST",
      body: form,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    trackKey(res.body.s3Key);
    return res.body;
  });

  // 5. Sections + subtitles on the song
  const SRT = "1\n00:00:00,000 --> 00:00:02,000\nHello from e2e\n";
  const sections = [
    { startSeconds: 0, endSeconds: 30, description: "Intro", mood: "heroic", characters: "A", scenes: "field" },
    { startSeconds: 30, endSeconds: 60, description: "Chorus", mood: "energetic", characters: "A", scenes: "stage" },
  ];
  await step("set sections + subtitles", async () => {
    const res = await json("PATCH", `/api/worlds/${world.id}/stories/${story.id}/songs/${song.id}`, {
      sections,
      subtitles: SRT,
    });
    assert.equal(res.status, 200);
  });

  // 6. Clips: two in section 0, one in section 1 (kept media-less → missingClips)
  const [c1, c2] = await step("create three clips", async () => {
    const mk = async (sectionIndex, description) => {
      const res = await json(
        "POST",
        `/api/worlds/${world.id}/stories/${story.id}/songs/${song.id}/clips`,
        { sectionIndex, description },
      );
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body;
    };
    const a = await mk(0, "First shot of the intro");
    const b = await mk(0, "Second shot of the intro");
    const c = await mk(1, "Chorus shot");
    return [a, b, c];
  });

  // 7. Clip image uploads via the real presign → PUT → verify flow
  const [imgA] = await step("upload two clip images (presign flow)", async () => {
    const upload = async (clipId, bytes, mime) => {
      const res = await json("POST", "/api/uploads/presign", {
        ownerKind: "song_clip",
        ownerId: clipId,
        fileType: mime,
        fileSize: bytes.length,
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      trackKey(res.body.image.s3Key);
      const put = await fetch(res.body.uploadUrl, {
        method: "PUT",
        headers: { "content-type": mime },
        body: bytes,
      });
      assert.equal(put.status, 200, `presigned PUT failed: ${put.status}`);
      const verify = await json("POST", "/api/uploads", { id: res.body.image.id });
      if (verify.status !== 200) {
        // Diagnostics: is the object actually there via its presigned GET url?
        const probe = await fetch(res.body.image.url);
        const probeLen = probe.headers.get("content-length");
        console.error(
          `[e2e] verify ${verify.status} — fileSize=${bytes.length} key=${res.body.image.s3Key} ` +
            `probeGET=${probe.status} probeLen=${probeLen}`,
        );
      }
      assert.equal(verify.status, 200, JSON.stringify(verify.body));
      assert.equal(verify.body.verified, true);
      return { ...verify.body.image, sizeBytes: bytes.length };
    };
    // imgA (older, position 0) will be SELECTED; imgB (newer, position 1) must lose.
    const a = await upload(c1.id, Buffer.concat([PNG_1PX, Buffer.from("A")]), "image/png");
    const b = await upload(c1.id, Buffer.concat([PNG_1PX, Buffer.from("B")]), "image/png");
    assert.ok(b.position > a.position, "second upload has a higher position");
    // c2 also gets one image so the section-0 overlap/lane logic is exercised.
    const c = await upload(c2.id, Buffer.concat([PNG_1PX, Buffer.from("C")]), "image/png");
    return [a, b, c];
  });

  // 8. Clip PATCH: timing, transition, asset selection
  await step("PATCH clip timing/transition/selection", async () => {
    const res = await json("PATCH", `/api/worlds/${world.id}/stories/${story.id}/songs/${song.id}/clips/${c1.id}`, {
      startSeconds: 5,
      durationSeconds: 10,
      transition: "fade",
      selectedImageId: imgA.id,
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.startSeconds, 5);
    assert.equal(res.body.durationSeconds, 10);
    assert.equal(res.body.transition, "fade");
    assert.equal(res.body.selectedImageId, imgA.id);
  });

  // 9. Validation errors
  await step("reject invalid clip PATCH", async () => {
    const res = await json("PATCH", `/api/worlds/${world.id}/stories/${story.id}/songs/${song.id}/clips/${c1.id}`, {
      transition: "explode",
    });
    assert.equal(res.status, 400);
    const neg = await json("PATCH", `/api/worlds/${world.id}/stories/${story.id}/songs/${song.id}/clips/${c1.id}`, {
      startSeconds: -3,
    });
    assert.equal(neg.status, 400);
  });

  // 10. Reorder section 0: [c1, c2] → [c2, c1]
  await step("reorder section 0", async () => {
    const res = await json("POST", `/api/worlds/${world.id}/stories/${story.id}/songs/${song.id}/clips/reorder`, {
      sectionIndex: 0,
      orderedClipIds: [c2.id, c1.id],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body, { ok: true });
  });

  await step("reject non-permutation reorder", async () => {
    const res = await json("POST", `/api/worlds/${world.id}/stories/${story.id}/songs/${song.id}/clips/reorder`, {
      sectionIndex: 0,
      orderedClipIds: [c1.id],
    });
    assert.equal(res.status, 400);
  });

  // 11. Clips list reflects the new order + editing fields
  await step("GET clips reflects reorder + edits", async () => {
    const res = await request(`/api/worlds/${world.id}/stories/${story.id}/songs/${song.id}/clips`);
    assert.equal(res.status, 200);
    const section0 = res.body.filter((c) => c.sectionIndex === 0);
    assert.deepEqual(
      section0.map((c) => c.id),
      [c2.id, c1.id],
      "section 0 reordered",
    );
    const edited = res.body.find((c) => c.id === c1.id);
    assert.equal(edited.startSeconds, 5);
    assert.equal(edited.transition, "fade");
    assert.equal(edited.selectedImageId, imgA.id);
    assert.ok(Array.isArray(edited.images) && edited.images.length === 2);
  });

  // 12. ZIP export — entries, manifest, selected-asset size, lanes
  const zip = await step("export storyboard ZIP", async () => {
    const res = await fetch(`${BASE}/api/worlds/${world.id}/stories/${story.id}/songs/${song.id}/storyboard/export`);
    if (res.status !== 200) {
      const text = await res.text();
      throw new Error(`export failed: ${res.status} ${text.slice(0, 300)}`);
    }
    assert.match(res.headers.get("content-type") || "", /application\/zip/);
    const entries = parseZip(Buffer.from(await res.arrayBuffer()));
    const names = entries.map((e) => e.name);
    assert.ok(names.some((n) => /^music\/.+\.mp3$/.test(n)), "song in zip");
    const clipEntries = names.filter((n) => n.startsWith("clips/"));
    assert.equal(clipEntries.length, 2, `expected 2 clip media entries, got ${names.join(",")}`);

    // Reorder means c2 exports first (01-01), c1 second (01-02).
    assert.match(clipEntries[0], /01-01-/);
    assert.match(clipEntries[1], /01-02-/);

    // Asset selection: the ZIP copy of c1 must be imgA (the selected, OLDER
    // image) — its stored size equals imgA's bytes, not imgB's.
    const c1Entry = entries.find((e) => e.name === clipEntries[1]);
    assert.equal(c1Entry.size, imgA.sizeBytes, "selected image exported (not newest)");

    // Manifest: explicit timing + transition + lane separation (c2 spans the
    // whole section 0, c1 starts at 5s inside it → must land on another lane).
    const timeline = JSON.parse(entries.find((e) => e.name === "timeline.json").data.toString("utf8"));
    const manifestC1 = timeline.clips.find((c) => c.description === "First shot of the intro");
    assert.equal(manifestC1.startSeconds, 5);
    assert.equal(manifestC1.durationSeconds, 10);
    assert.equal(manifestC1.transition, "fade");
    const lanes = new Set(timeline.clips.filter((c) => c.sectionIndex === 0).map((c) => c.lane));
    assert.ok(lanes.size >= 2, `overlapping clips must not share a lane: ${JSON.stringify(timeline.clips)}`);

    // metadata.json: world/story/song + subtitles marker
    const metadata = JSON.parse(entries.find((e) => e.name === "metadata.json").data.toString("utf8"));
    assert.equal(metadata.world.name, world.name);
    assert.equal(metadata.story.name, story.name);
    assert.equal(metadata.song.name, song.name);
    assert.equal(metadata.subtitles, "subtitles.srt");

    // subtitles.srt content round-trips
    const srt = entries.find((e) => e.name === "subtitles.srt").data.toString("utf8");
    assert.equal(srt, SRT);

    // The media-less clip (c3) is reported, not exported
    assert.equal(timeline.missingClips.length, 1);
    return entries;
  });

  process.stdout.write(`\nE2E PASSED — ${zip.length} zip entries.\n`);
}

main()
  .catch((err) => {
    console.error(`\nE2E FAILED: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    // Delete only the objects this run created. The test DB is dropped by the
    // runner (cascading to media rows); a stray orphan is preferable to ever
    // sweeping production prefixes.
    await flushCreatedKeys();
  });
