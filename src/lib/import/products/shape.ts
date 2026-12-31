/** Small tools for reading records whose fields may be missing, empty or of another type than documented. */

import type { Intake } from '../builder';
import type { Found } from '../json';
import type { Attachment } from '../types';

export type Rec = Record<string, unknown>;

export interface Product {
  name: string;
  source: string | null;
  prefix: string;
  /** Takes the record in and says what it was ("tickets"), or null when it is not this product's. */
  take(found: Found, into: Intake): string | null;
}

export const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
export const rec = (v: unknown): Rec => (isRec(v) ? v : {});
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined || v === '' ? [] : [v]);
export const recs = (v: unknown): Rec[] => list(v).filter(isRec);

/** Text or null; numbers become text, objects do not. */
export const str = (v: unknown): string | null =>
  (typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : null);
/** An id: text that is not empty. */
export const ref = (v: unknown): string | null => str(v)?.trim() || null;
export const yes = (v: unknown): boolean => v === true || v === 'true' || v === 1 || v === '1';
export const has = (r: Rec, ...keys: string[]): boolean => keys.every((k) => k in r);

/** Attachments of every product: a name, an address, a size under one of the usual keys. */
export const files = (v: unknown): Attachment[] =>
  recs(v).map((a) => {
    const url = ref(a.content_url ?? a.attachment_url ?? a.url ?? a.contentUrl ?? rec(rec(a._links).download).href ?? rec(rec(a._links).data).href);
    const size = Number(a.size ?? a.file_size ?? a.filesize ?? a.content_file_size ?? NaN);
    const type = ref(a.content_type ?? a.contentType ?? a.mimeType ?? a.content_content_type);
    return {
      name: ref(a.file_name ?? a.filename ?? a.fileName ?? a.name ?? a.content_file_name) ?? 'attachment',
      ...(url && /^https?:\/\//i.test(url) ? { url } : {}), ...(size >= 0 ? { size } : {}), ...(type ? { type } : {}),
    };
  });

export const names = (v: unknown, key = 'name'): string[] => list(v).map((x) => (isRec(x) ? str(x[key]) : str(x)) ?? '').filter(Boolean);
