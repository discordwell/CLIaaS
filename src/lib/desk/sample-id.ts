/** Names of the sample desk's cookie and header. Apart, because the middleware may not touch files. */

export const SAMPLE_COOKIE = 'cliaas-sample';
export const SAMPLE_HEADER = 'x-sample-desk';

export const isSampleId = (id: string | null | undefined): id is string => !!id && /^[A-Za-z0-9_-]{24}$/.test(id);
