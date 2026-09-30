/**
 * image-dimensions.ts — minimal server-side image dimension sniffing for
 * certificate template validation. Supports PNG and JPEG. Returns null when
 * dimensions cannot be determined — callers must treat null as "cannot
 * validate", not as failure.
 */

export interface ImageDimensions {
  width: number;
  height: number;
}

export function getImageDimensions(buf: Buffer, mime: string): ImageDimensions | null {
  try {
    if (mime === "image/png" && buf.length > 24) {
      // PNG: IHDR width/height at fixed offsets (big-endian).
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mime === "image/jpeg" && buf.length > 4) {
      // JPEG: walk segment markers to find SOF0/SOF2.
      let off = 2;
      while (off + 9 < buf.length) {
        if (buf[off] !== 0xff) break;
        const marker = buf[off + 1];
        const len = buf.readUInt16BE(off + 2);
        // SOF0 (0xC0), SOF1, SOF2 (progressive)… SOF15 excluding DHT/JPG/DAC
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) };
        }
        off += 2 + len;
      }
    }
  } catch {
    return null;
  }
  return null;
}
