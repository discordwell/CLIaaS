/** Names of the sample desk's cookie and header. Apart, because the middleware may not touch files. */

export const SAMPLE_COOKIE = 'cliaas-sample';
/** Which desk it was, after the visitor left it: the button opens the same one again, with what they did. */
export const KEPT_COOKIE = 'cliaas-sample-kept';
export const SAMPLE_HEADER = 'x-sample-desk';

export const isSampleId = (id: string | null | undefined): id is string => !!id && /^[A-Za-z0-9_-]{24}$/.test(id);

/** What an import of the invented company says it is from. Taking it out takes along what was done to its tickets: that was only play. */
export const SAMPLE_COMPANY = 'Sample company';
