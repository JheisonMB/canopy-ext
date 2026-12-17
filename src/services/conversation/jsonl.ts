import { open } from "node:fs/promises";
import { constants, type Stats } from "node:fs";

// Read a fixed snapshot from a verified descriptor. Split on bytes, not JS
// characters. A poll can end in the middle of any UTF-8 code point.
export async function* records(path: string, snapshot: Stats, live: boolean): AsyncGenerator<[number, string]> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const current = await file.stat();
    if (current.ino !== snapshot.ino || current.dev !== snapshot.dev || !current.isFile()) throw new Error("Source changed");
    const buffer = Buffer.alloc(65536);
    let offset = 0;
    let index = 0;
    let tail = Buffer.alloc(0);
    while (offset < snapshot.size) {
      const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, snapshot.size - offset), offset);
      if (!bytesRead) throw new Error("Source shortened");
      offset += bytesRead;
      const bytes = Buffer.concat([tail, buffer.subarray(0, bytesRead)]);
      let start = 0;
      for (let end = bytes.indexOf(10); end !== -1; end = bytes.indexOf(10, start)) {
        yield [index++, bytes.toString("utf8", start, end)];
        start = end + 1;
      }
      tail = bytes.subarray(start);
      if (tail.length > 2 * 1024 * 1024) {
        yield [index, "oversized record"];
        return;
      }
    }
    if (!live && tail.length) yield [index, tail.toString("utf8")];
  } finally { await file.close(); }
}
