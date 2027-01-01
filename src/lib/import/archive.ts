/**
 * Opening what people drop: plain files, .gz, ZIP, ZIP in ZIP.
 *
 * Works on `Blob`, which a browser has for a dropped file and Node for a file
 * on disk (`fs.openAsBlob`), so nothing has to fit into memory. Names from an
 * archive are only shown, never used as a path.
 */

import type { Report } from './report';

export interface Source {
  name: string;
  blob: Blob;
}

export interface Opened {
  name: string;
  /** Can be read once. */
  bytes: AsyncIterable<Uint8Array>;
}

export interface ZipEntry {
  name: string;
  size: number;
  packed: number;
  open(): AsyncIterable<Uint8Array>;
}

/** Text packs 5 to 30 times smaller. Past this much output, a higher ratio is an attack or a broken file. */
const RATIO = 200;
const RATIO_FROM = 50 * 1024 * 1024;
const MOST = 4 * 1024 ** 3;
const DEPTH = 2;

export class TooBig extends Error {}

export async function* streamOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function* inflate(blob: Blob, format: 'gzip' | 'deflate-raw'): AsyncGenerator<Uint8Array> {
  let out = 0;
  const unpacked = blob.stream().pipeThrough(new DecompressionStream(format) as unknown as TransformStream<Uint8Array, Uint8Array>);
  for await (const chunk of streamOf(unpacked)) {
    out += chunk.length;
    if (out > MOST || (out > RATIO_FROM && out > blob.size * RATIO)) throw new TooBig();
    yield chunk;
  }
}

const viewOf = async (blob: Blob, from: number, to: number): Promise<DataView> => new DataView(await blob.slice(Math.max(0, from), to).arrayBuffer());

function nameOf(view: DataView, at: number, length: number): string {
  const bytes = new Uint8Array(view.buffer, at, length);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const outside = (name: string): boolean => /^[\\/]|^[a-z]:/i.test(name) || name.split(/[\\/]/).includes('..');
const LINK = 0o120000;

/** The list at the end of a ZIP says what is in it (APPNOTE.TXT 4.3). */
export async function readZip(blob: Blob, report: Report, label: string): Promise<ZipEntry[]> {
  const tailAt = Math.max(0, blob.size - 65_557);
  const tail = await viewOf(blob, tailAt, blob.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) {
    report.add('truncated', { where: label });
    return [];
  }
  let listSize = tail.getUint32(end + 12, true);
  let listAt = tail.getUint32(end + 16, true);
  if (listAt === 0xffffffff && end >= 20 && tail.getUint32(end - 20, true) === 0x07064b50) {
    const at = Number(tail.getBigUint64(end - 12, true));
    const big = await viewOf(blob, at, at + 56);
    listSize = Number(big.getBigUint64(40, true));
    listAt = Number(big.getBigUint64(48, true));
  }
  const list = await viewOf(blob, listAt, listAt + listSize);
  const entries: ZipEntry[] = [];
  let packedInAll = 0;
  for (let at = 0; at + 46 <= list.byteLength && list.getUint32(at, true) === 0x02014b50;) {
    const [flags, method] = [list.getUint16(at + 8, true), list.getUint16(at + 10, true)];
    let packed = list.getUint32(at + 20, true);
    let size = list.getUint32(at + 24, true);
    const [nameLength, extraLength, noteLength] = [list.getUint16(at + 28, true), list.getUint16(at + 30, true), list.getUint16(at + 32, true)];
    const mode = list.getUint32(at + 38, true) >>> 16;
    let headerAt = list.getUint32(at + 42, true);
    const name = nameOf(list, at + 46, nameLength);
    for (let x = at + 46 + nameLength, stop = x + extraLength; x + 4 <= stop; x += 4 + list.getUint16(x + 2, true)) {
      if (list.getUint16(x, true) !== 1) continue;
      let y = x + 4;
      const next = () => { const v = Number(list.getBigUint64(y, true)); y += 8; return v; };
      if (size === 0xffffffff) size = next();
      if (packed === 0xffffffff) packed = next();
      if (headerAt === 0xffffffff) headerAt = next();
    }
    at += 46 + nameLength + extraLength + noteLength;

    if (/[\\/]$/.test(name) || /(^|[\\/])(__MACOSX[\\/]|\.DS_Store$|Thumbs\.db$|\._)/.test(name)) continue;
    if (outside(name) || (mode & 0o170000) === LINK) { report.add('unsafe_path', { where: label, text: name }); continue; }
    if (flags & 1) { report.add('locked', { where: label, text: name }); continue; }
    if (method !== 0 && method !== 8) { report.add('unknown_file', { where: label, text: name }); continue; }
    packedInAll += packed;
    // Entries that share the same bytes are how a small file becomes petabytes.
    if (packedInAll > blob.size) { report.add('zip_bomb', { where: label, text: name }); return entries; }
    const [packedSize, start] = [packed, headerAt];
    entries.push({
      name, size, packed,
      async *open() {
        const header = await viewOf(blob, start, start + 30);
        if (header.byteLength < 30 || header.getUint32(0, true) !== 0x04034b50) throw new Error('This entry of the archive is broken.');
        const dataAt = start + 30 + header.getUint16(26, true) + header.getUint16(28, true);
        const data = blob.slice(dataAt, dataAt + packedSize);
        yield* method === 8 ? inflate(data, 'deflate-raw') : streamOf(data.stream());
      },
    });
  }
  return entries;
}

export const isSheetFile = (entries: ZipEntry[]): boolean => entries.some((e) => e.name === 'xl/workbook.xml');

async function toBlob(bytes: AsyncIterable<Uint8Array>): Promise<Blob> {
  const parts: BlobPart[] = [];
  for await (const chunk of bytes) parts.push(chunk as Uint8Array<ArrayBuffer>);
  return new Blob(parts);
}

/** Every file in what was given, archives opened. */
export async function* openAll(sources: Source[], report: Report, depth = 0): AsyncGenerator<Opened | { name: string; sheets: ZipEntry[] }> {
  for (const { name, blob } of sources) {
    const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    if (head[0] === 0x50 && head[1] === 0x4b && head[2] < 9) {
      const entries = await readZip(blob, report, name);
      if (isSheetFile(entries)) { yield { name, sheets: entries }; continue; }
      for (const entry of entries) {
        const label = `${name}/${entry.name}`;
        if (/\.(zip|gz|xlsx)$/i.test(entry.name)) {
          if (depth >= DEPTH) { report.add('unknown_file', { where: label }); continue; }
          try {
            yield* openAll([{ name: label, blob: await toBlob(entry.open()) }], report, depth + 1);
          } catch (err) {
            report.add(err instanceof TooBig ? 'zip_bomb' : 'truncated', { where: label });
          }
        } else {
          yield { name: label, bytes: entry.open() };
        }
      }
    } else if (head[0] === 0x1f && head[1] === 0x8b) {
      yield { name: name.replace(/\.gz$/i, ''), bytes: inflate(blob, 'gzip') };
    } else {
      yield { name, bytes: streamOf(blob.stream()) };
    }
  }
}
