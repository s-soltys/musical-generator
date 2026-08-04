import { describe, it, expect } from "vitest";
import { createZip, createZipStream, zipStreamContentLength, type ZipEntry, type ZipStreamEntry } from "./zip";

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

/** Extract central-directory entry names + the EOCD record from a ZIP buffer. */
function zipEntryNames(buf: Buffer): { names: string[]; count: number } {
  const EOCD_SIG = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
  const eocd = buf.indexOf(EOCD_SIG);
  expect(eocd).toBeGreaterThan(-1);
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  const names: string[] = [];
  let ptr = cdOffset;
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(ptr)).toBe(0x02014b50); // central dir signature
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    names.push(buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8"));
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  // The central directory must end exactly where EOCD begins.
  expect(cdOffset + cdSize).toBe(eocd);
  return { names, count };
}

describe("ZIP creation utility", () => {
  it("should create a zip file buffer from entry strings and buffers", () => {
    const entries: ZipEntry[] = [
      { path: "test.txt", data: "hello world" },
      { path: "folder/data.bin", data: Buffer.from([1, 2, 3, 4]) },
    ];

    const result = createZip(entries);

    expect(result).toBeInstanceOf(Buffer);
    expect(result.length).toBeGreaterThan(0);

    // Verify zip signature (PK\x03\x04 is 0x04034b50 in little endian, which is 50 4b 03 04)
    expect(result[0]).toBe(0x50);
    expect(result[1]).toBe(0x4b);
    expect(result[2]).toBe(0x03);
    expect(result[3]).toBe(0x04);
  });

  it("should strip leading slashes from paths", () => {
    const entries1 = [{ path: "/test.txt", data: "content" }];
    const entries2 = [{ path: "test.txt", data: "content" }];

    const zip1 = createZip(entries1);
    const zip2 = createZip(entries2);

    expect(zip1.length).toBe(zip2.length);
  });

  describe("createZipStream", () => {
    it("produces a valid ZIP with the same entries as createZip for in-memory data", async () => {
      const entries: ZipStreamEntry[] = [
        { path: "a.txt", data: "hello world" },
        { path: "nested/b.bin", data: Buffer.from([9, 8, 7]) },
        { path: "/leading.txt", data: "strip me" },
      ];

      const buf = await readStream(createZipStream(entries));

      expect(buf.readUInt32LE(0)).toBe(0x04034b50);
      const { names } = zipEntryNames(buf);
      expect(names).toEqual(["a.txt", "nested/b.bin", "leading.txt"]);
    });

    it("streams entries lazily via their provider function, keeping memory bounded", async () => {
      const opened: string[] = [];
      const makeStream = (label: string, data: string) => () => {
        opened.push(label);
        const chunk = new TextEncoder().encode(data);
        return Promise.resolve(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(chunk);
              controller.close();
            },
          }),
        );
      };

      const buf = await readStream(
        createZipStream([
          { path: "one.txt", stream: makeStream("one", "111") },
          { path: "two.txt", stream: makeStream("two", "22222") },
          { path: "three.txt", stream: makeStream("three", "3333333") },
        ], 1),
      );

      // Every streamed entry was opened exactly once (in stream order — entry 0
      // opens first, entry 1 is prefetched while 0 streams, etc.) and content
      // is intact.
      expect(opened).toEqual(["one", "two", "three"]);
      const bufStr = buf.toString("utf8");
      expect(bufStr).toContain("111");
      expect(bufStr).toContain("22222");
      expect(bufStr).toContain("3333333");
      expect(bufStr.startsWith("PK")).toBe(true);
      const { count } = zipEntryNames(buf);
      expect(count).toBe(3);
    });

    it("emits a data descriptor after each streamed entry (valid ZIP)", async () => {
      const buf = await readStream(
        createZipStream([{ path: "x.txt", data: "streamed-content" }]),
      );
      // 0x08074b50 is the data descriptor signature; present because the local
      // header carried zero sizes (general-purpose bit 3).
      expect(buf.indexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]))).toBeGreaterThan(-1);
    });
  });

  describe("zipStreamContentLength", () => {
    it("matches the exact byte length zipped by createZipStream", async () => {
      const entries: ZipStreamEntry[] = [
        { path: "a.txt", data: "hello world" },
        {
          path: "big.bin",
          stream: () =>
            Promise.resolve(
              new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(new Uint8Array(12345));
                  controller.close();
                },
              }),
            ),
          sizeBytes: 12345,
        },
        { path: "nested/c.txt", data: Buffer.from([1, 2, 3]) },
      ];

      const predicted = zipStreamContentLength(entries);
      const actual = (await readStream(createZipStream(entries))).length;

      expect(predicted).not.toBeNull();
      expect(actual).toBe(predicted);
    });

    it("returns null when a streamed entry has no known size", () => {
      const entries: ZipStreamEntry[] = [
        { path: "a.txt", data: "x" },
        { path: "b.bin", stream: () => Promise.resolve(new ReadableStream()) },
      ];
      expect(zipStreamContentLength(entries)).toBeNull();
    });
  });
});
