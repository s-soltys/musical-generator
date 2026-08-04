const CRC_TABLE = new Uint32Array(256);

for (let i = 0; i < CRC_TABLE.length; i++) {
  let value = i;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC_TABLE[i] = value >>> 0;
}

export type ZipEntry = {
  path: string;
  data: Buffer | Uint8Array | string;
};

export function createZip(entries: ZipEntry[]): Buffer {
  const files: Array<{
    name: Buffer;
    data: Buffer;
    crc: number;
    offset: number;
    localHeader: Buffer;
  }> = [];

  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path.replace(/^\/+/, ""), "utf8");
    const data =
      typeof entry.data === "string" ? Buffer.from(entry.data, "utf8") : Buffer.from(entry.data);
    const crc = crc32(data);
    const localHeader = buildLocalHeader(name, data.length, crc);
    files.push({ name, data, crc, offset, localHeader });
    offset += localHeader.length + data.length;
  }

  const central = files.map((file) => buildCentralHeader(file));
  const centralSize = central.reduce((sum, header) => sum + header.length, 0);
  const end = buildEndRecord(files.length, centralSize, offset);

  return Buffer.concat([
    ...files.flatMap((file) => [file.localHeader, file.data]),
    ...central,
    end,
  ]);
}

// ─── Streaming ZIP ─────────────────────────────────────────────────────────
// `createZipStream` writes a valid ZIP as a ReadableStream with bounded memory:
// each entry is emitted (and, for `stream` entries, fetched from S3) one at a
// time. Because sizes/CRCs are not known until the data has been read, streamed
// entries use the ZIP "data descriptor" format (general purpose bit 3): the
// local header carries zero sizes, and a descriptor with the real CRC/sizes
// follows the data. This is standard per APPNOTE 4.3.9 and supported by all
// mainstream unzip tools. The central directory at the end always carries the
// real values.

export type ZipStreamEntry =
  | { path: string; data: Buffer | Uint8Array | string }
  | {
      path: string;
      /** Lazily opens the entry's byte stream (e.g. an S3 GetObject). */
      stream: () => Promise<ReadableStream<Uint8Array>>;
      /** Known size in bytes, used only to compute an exact Content-Length. */
      sizeBytes?: number;
    };

const DATA_DESCRIPTOR_FLAG = 0x0800;
const DATA_DESCRIPTOR_LENGTH = 16; // signature + crc + size + size

/**
 * Build a streaming ZIP. Entries are consumed sequentially; when `prefetch > 0`
 * the provider for the next entry is started while the current entry is still
 * streaming, so S3 latency for the next object is hidden without buffering all
 * media in memory (at most `prefetch + 1` streams are open at once).
 */
export function createZipStream(
  entries: ZipStreamEntry[],
  prefetch = 2,
): ReadableStream<Uint8Array> {
  return streamFromAsyncGenerator(zipEntryGenerator(entries, prefetch));
}

async function* zipEntryGenerator(
  entries: ZipStreamEntry[],
  prefetch: number,
): AsyncGenerator<Uint8Array> {
  const central: Array<{
    name: Buffer;
    crc: number;
    size: number;
    offset: number;
  }> = [];

  let offset = 0;
  let nextStream: Promise<ReadableStream<Uint8Array>> | null =
    entries.length > 0 ? openStream(entries[0]) : null;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const name = Buffer.from(entry.path.replace(/^\/+/, ""), "utf8");
    const entryOffset = offset;

    const localHeader = buildStreamingLocalHeader(name);
    yield localHeader;
    offset += localHeader.length;

    const stream = await nextStream!;
    if (prefetch > 0) {
      nextStream = i + 1 < entries.length ? openStream(entries[i + 1]) : null;
    } else {
      nextStream = null;
    }

    let crcState = 0xffffffff;
    let size = 0;
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      crcState = crc32Update(crcState, value);
      size += value.length;
      yield value;
    }
    reader.releaseLock();

    const descriptor = buildDataDescriptor(crc32Final(crcState), size);
    yield descriptor;
    offset += size + descriptor.length;

    central.push({ name, crc: crc32Final(crcState), size, offset: entryOffset });
  }

  // Central directory + end of central directory record.
  const centralBuffers = central.map((file) => buildStreamingCentralHeader(file));
  const centralSize = centralBuffers.reduce((sum, header) => sum + header.length, 0);
  yield* centralBuffers;
  yield buildEndRecord(central.length, centralSize, offset);
}

function openStream(entry: ZipStreamEntry): Promise<ReadableStream<Uint8Array>> {
  if ("data" in entry) {
    const chunk =
      typeof entry.data === "string"
        ? new TextEncoder().encode(entry.data)
        : entry.data instanceof Uint8Array
          ? entry.data
          : new Uint8Array(entry.data);
    return Promise.resolve(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(chunk);
          controller.close();
        },
      }),
    );
  }
  return Promise.resolve().then(() => entry.stream());
}

function streamFromAsyncGenerator<T extends Uint8Array>(
  generator: AsyncGenerator<T>,
): ReadableStream<T> {
  return new ReadableStream<T>({
    async pull(controller) {
      const { done, value } = await generator.next();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
    async cancel() {
      await generator.return?.(undefined);
    },
  });
}

function buildStreamingLocalHeader(name: Buffer): Buffer {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(DATA_DESCRIPTOR_FLAG, 6);
  header.writeUInt16LE(0, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(0, 12);
  header.writeUInt32LE(0, 14);
  header.writeUInt32LE(0, 18);
  header.writeUInt32LE(0, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(0, 28);
  return Buffer.concat([header, name]);
}

function buildDataDescriptor(crc: number, size: number): Buffer {
  const descriptor = Buffer.alloc(DATA_DESCRIPTOR_LENGTH);
  descriptor.writeUInt32LE(0x08074b50, 0);
  descriptor.writeUInt32LE(crc, 4);
  descriptor.writeUInt32LE(size, 8);
  descriptor.writeUInt32LE(size, 12);
  return descriptor;
}

function buildStreamingCentralHeader(file: {
  name: Buffer;
  crc: number;
  size: number;
  offset: number;
}): Buffer {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(DATA_DESCRIPTOR_FLAG, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(0, 12);
  header.writeUInt16LE(0, 14);
  header.writeUInt32LE(file.crc, 16);
  header.writeUInt32LE(file.size, 20);
  header.writeUInt32LE(file.size, 24);
  header.writeUInt16LE(file.name.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(0, 38);
  header.writeUInt32LE(file.offset, 42);
  return Buffer.concat([header, file.name]);
}

/**
 * Exact byte length of the ZIP that `createZipStream` will produce, or null
 * when any streamed entry has no known size. Lets the caller send a precise
 * Content-Length header for browser download progress.
 */
export function zipStreamContentLength(entries: ZipStreamEntry[]): number | null {
  let localTotal = 0;
  for (const entry of entries) {
    const nameLength = Buffer.byteLength(entry.path.replace(/^\/+/, ""), "utf8");
    let size: number | null;
    if ("data" in entry) {
      size =
        typeof entry.data === "string"
          ? Buffer.byteLength(entry.data, "utf8")
          : entry.data.byteLength;
    } else {
      size = entry.sizeBytes ?? null;
    }
    if (size == null) return null;
    localTotal += 30 + nameLength + size + DATA_DESCRIPTOR_LENGTH;
  }
  const centralTotal = entries.reduce(
    (sum, entry) => sum + 46 + Buffer.byteLength(entry.path.replace(/^\/+/, ""), "utf8"),
    0,
  );
  return localTotal + centralTotal + 22;
}

function buildLocalHeader(name: Buffer, size: number, crc: number): Buffer {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0x0800, 6);
  header.writeUInt16LE(0, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(0, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(size, 18);
  header.writeUInt32LE(size, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(0, 28);
  return Buffer.concat([header, name]);
}

function buildCentralHeader(file: {
  name: Buffer;
  data: Buffer;
  crc: number;
  offset: number;
}): Buffer {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(0x0800, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(0, 12);
  header.writeUInt16LE(0, 14);
  header.writeUInt32LE(file.crc, 16);
  header.writeUInt32LE(file.data.length, 20);
  header.writeUInt32LE(file.data.length, 24);
  header.writeUInt16LE(file.name.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(0, 38);
  header.writeUInt32LE(file.offset, 42);
  return Buffer.concat([header, file.name]);
}

function buildEndRecord(entryCount: number, centralSize: number, centralOffset: number): Buffer {
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entryCount, 8);
  end.writeUInt16LE(entryCount, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(centralOffset, 16);
  end.writeUInt16LE(0, 20);
  return end;
}

function crc32(data: Buffer): number {
  return crc32Final(crc32Update(0xffffffff, data));
}

function crc32Update(crc: number, chunk: Uint8Array): number {
  let value = crc >>> 0;
  for (let i = 0; i < chunk.length; i++) {
    value = CRC_TABLE[(value ^ chunk[i]) & 0xff] ^ (value >>> 8);
  }
  return value >>> 0;
}

function crc32Final(crc: number): number {
  return (crc ^ 0xffffffff) >>> 0;
}
