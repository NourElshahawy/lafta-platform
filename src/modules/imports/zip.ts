// A minimal ZIP reader for XLSX files (Phase 3, wave 1). An XLSX file is a ZIP of XML parts; no
// library is added (D-COST-001: no new runtime dependency). Only what XLSX needs is read: the central
// directory, stored (0) and deflated (8) entries. Everything else is refused, never guessed:
// encryption, ZIP64, multi-disk archives, other methods, names that are not plain relative paths.
//
// Untrusted input: every limit is enforced on the bytes actually produced, not on what the archive
// declares. An entry may not inflate beyond its declared size or the per-entry cap, the archive as a
// whole beyond the total cap, and the number of entries is capped (zip bombs).
import { inflateRawSync } from "node:zlib";
import { AppError } from "@/server/kernel/errors";

// Bounded for a laptop with little memory: a 20,000-row sheet is far below these (PROPOSED, Q-P3-LIMITS-01).
export const ZIP_LIMITS = { entries: 500, entryBytes: 40 * 1024 * 1024, totalBytes: 60 * 1024 * 1024 } as const;

const bad = (why: string) => new AppError(400, "file_unreadable", `ملف Excel ده مش سليم أو مش مدعوم (${why}). احفظه تاني كـ«Excel Workbook (.xlsx)» أو كـCSV.`);

interface Entry { name: string; method: number; flags: number; compressed: number; size: number; offset: number }

export class ZipReader {
  private readonly entries = new Map<string, Entry>();
  private produced = 0;

  constructor(private readonly buf: Buffer) {
    const eocd = this.findEocd();
    const disk = buf.readUInt16LE(eocd + 4), cdDisk = buf.readUInt16LE(eocd + 6);
    const count = buf.readUInt16LE(eocd + 10), cdSize = buf.readUInt32LE(eocd + 12), cdOffset = buf.readUInt32LE(eocd + 16);
    if (disk !== 0 || cdDisk !== 0) throw bad("multi-part archive");
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw bad("ZIP64");
    if (count > ZIP_LIMITS.entries) throw bad("too many parts");
    if (cdOffset + cdSize > eocd) throw bad("directory");
    let p = cdOffset;
    for (let i = 0; i < count; i++) {
      if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw bad("directory entry");
      const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10);
      const compressed = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
      const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
      const offset = buf.readUInt32LE(p + 42);
      if (p + 46 + nameLen > buf.length) throw bad("entry name");
      const name = buf.subarray(p + 46, p + 46 + nameLen).toString((flags & 0x800) ? "utf8" : "latin1");
      if (flags & 0x1) throw bad("encrypted");
      if (compressed === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw bad("ZIP64");
      if (!/^[A-Za-z0-9_\-./[\]]{1,200}$/.test(name) || name.startsWith("/") || name.includes("..")) throw bad("entry name");
      if (!this.entries.has(name)) this.entries.set(name, { name, method, flags, compressed, size, offset });
      p += 46 + nameLen + extraLen + commentLen;
    }
  }

  private findEocd(): number {
    const b = this.buf;
    const min = Math.max(0, b.length - 22 - 0xffff);
    for (let i = b.length - 22; i >= min; i--) if (b.readUInt32LE(i) === 0x06054b50) return i;
    throw bad("not a ZIP");
  }

  has(name: string): boolean { return this.entries.has(name); }

  /** The bytes of one entry, inflated within the limits; null when it does not exist. */
  read(name: string): Buffer | null {
    const e = this.entries.get(name);
    if (!e) return null;
    const b = this.buf;
    if (e.offset + 30 > b.length || b.readUInt32LE(e.offset) !== 0x04034b50) throw bad("entry header");
    const start = e.offset + 30 + b.readUInt16LE(e.offset + 26) + b.readUInt16LE(e.offset + 28);
    if (start + e.compressed > b.length) throw bad("entry data");
    if (e.size > ZIP_LIMITS.entryBytes) throw bad("part too large");
    const data = b.subarray(start, start + e.compressed);
    let out: Buffer;
    if (e.method === 0) {
      if (e.compressed !== e.size) throw bad("stored size");
      out = Buffer.from(data);
    } else if (e.method === 8) {
      try {
        // maxOutputLength bounds what is actually produced, whatever the header declares.
        out = inflateRawSync(data, { maxOutputLength: Math.min(ZIP_LIMITS.entryBytes, e.size + 1) });
      } catch {
        throw bad("compressed data");
      }
      if (out.length !== e.size) throw bad("size mismatch");
    } else {
      throw bad("compression method");
    }
    this.produced += out.length;
    if (this.produced > ZIP_LIMITS.totalBytes) throw bad("too large when opened");
    return out;
  }
}
