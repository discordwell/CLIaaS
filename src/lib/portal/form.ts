/** What a customer's form brings: fields, and files with the same limits as those of a mail. */

import { NextResponse, type NextRequest } from 'next/server';
import type { NewFile } from '../desk/types';
import { MAX_FILE, nameOfFile } from '../mail/parse';
import { parseJsonBody } from '../parse-json-body';
import { FILES_LIMIT } from './limits';

const tooLarge = () => NextResponse.json({ error: FILES_LIMIT.said }, { status: 413 });

export async function readForm<T extends object>(request: NextRequest): Promise<{ data: T; files: NewFile[] } | { error: Response }> {
  if (!request.headers.get('content-type')?.startsWith('multipart/form-data')) {
    const parsed = await parseJsonBody<T>(request);
    return 'error' in parsed ? parsed : { data: parsed.data, files: [] };
  }
  // Said before anything is read into memory; the text needs some room beside the files.
  if (Number(request.headers.get('content-length') ?? 0) > FILES_LIMIT.bytes + 200_000) return { error: tooLarge() };
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { error: NextResponse.json({ error: 'The files did not arrive whole. Try again.' }, { status: 400 }) };
  }
  const sent = form.getAll('files').filter((f): f is File => typeof f !== 'string' && f.size > 0);
  if (sent.length > FILES_LIMIT.files || sent.reduce((sum, f) => sum + f.size, 0) > FILES_LIMIT.bytes || sent.some((f) => f.size > MAX_FILE)) return { error: tooLarge() };
  const files = await Promise.all(sent.map(async (f): Promise<NewFile> => {
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type.toLowerCase() : 'application/octet-stream';
    return { name: nameOfFile(f.name, type), type, size: f.size, bytes: Buffer.from(await f.arrayBuffer()) };
  }));
  return { data: Object.fromEntries([...form].filter(([, value]) => typeof value === 'string')) as T, files };
}
