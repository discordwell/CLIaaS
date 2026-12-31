/** Mail as it was sent into text a person can read. No DOM: this also runs in a worker and in the terminal. */

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', zwnj: '', zwj: '\u200d', ensp: ' ', emsp: ' ', thinsp: ' ',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›',
  bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', yen: '¥', cent: '¢', sect: '§', deg: '°', plusmn: '±', times: '×', divide: '÷',
  frac12: '½', frac14: '¼', larr: '←', rarr: '→', uarr: '↑', darr: '↓', check: '✓', szlig: 'ß', aelig: 'æ', AElig: 'Æ', oslash: 'ø', Oslash: 'Ø', aring: 'å', Aring: 'Å',
  ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', Ntilde: 'Ñ', iexcl: '¡', iquest: '¿', oelig: 'œ', OElig: 'Œ', eth: 'ð', thorn: 'þ', lrm: '', rlm: '',
};
const ACCENTS: Record<string, string> = { uml: '\u0308', acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', caron: '\u030c' };

export function entities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,30}));/g, (whole, dec: string, hex: string, name: string) => {
    if (name) {
      if (name in NAMED) return NAMED[name];
      const accent = /^([A-Za-z])(uml|acute|grave|circ|tilde|caron)$/.exec(name);
      return accent ? (accent[1] + ACCENTS[accent[2]]).normalize('NFC') : whole;
    }
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '';
  });
}

export const looksLikeHtml = (text: string): boolean =>
  /<(?:p|div|br|html|body|span|table|ul|ol|li|blockquote|img|h[1-6]|strong|em|b|i|a)(?:\s[^<>]*)?\/?>/i.test(text) && /<\/[a-z][a-z0-9]*\s*>|<br\s*\/?>|<img\s/i.test(text);

const BLOCKS = new Set(['p', 'div', 'table', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'header', 'footer', 'pre', 'form', 'center', 'dl', 'fieldset', 'address']);
const PARAGRAPHS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'table', 'pre', 'blockquote']);
const SILENT = new Set(['style', 'script', 'head', 'title', 'noscript', 'template', 'svg']);
const EMPTY = new Set(['br', 'img', 'hr', 'meta', 'link', 'input', 'col', 'wbr', 'area', 'base', 'source']);

const attribute = (tag: string, name: string): string => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? entities(m[1] ?? m[2] ?? m[3] ?? '') : '';
};

/** Pictures of one pixel tell the sender that the mail was opened. They, and pictures that say nothing, are left out. */
function picture(tag: string): string {
  const [width, height] = [attribute(tag, 'width'), attribute(tag, 'height')];
  if ((width && parseInt(width, 10) <= 2) || (height && parseInt(height, 10) <= 2)) return '';
  if (/(?:width|height)\s*:\s*[012](?:px)?\s*[;"']|display\s*:\s*none/i.test(tag)) return '';
  const alt = attribute(tag, 'alt').trim();
  return alt ? `[${alt}]` : '';
}

/** Earlier mails become lines that begin with "> ", the way mail programs show them. */
export function htmlToText(html: string): string {
  const out: string[] = [];
  let line = '';
  let blank = true;
  let gap = 0;
  let silent = 0;
  let pre = 0;
  const lists: number[] = [];
  const stack: Array<{ tag: string; quote: boolean; href?: string; from: number }> = [];
  let quotes = 0;
  let quotesBefore = 0;
  let old = false;

  const flush = (): void => {
    const text = pre ? line.trimEnd() : line.trim();
    line = '';
    if (!text) return;
    const mark = '> '.repeat(quotes);
    if (gap > 1 && !blank) out.push('> '.repeat(Math.min(quotes, quotesBefore)).trimEnd());
    quotesBefore = quotes;
    out.push(mark + text);
    blank = false;
    gap = 0;
  };
  const end = (lines: number): void => { flush(); gap = Math.max(gap, lines); };
  const close = (tag: string): void => {
    let i = stack.length - 1;
    while (i >= 0 && stack[i].tag !== tag) i--;
    if (i < 0) return;
    for (const el of stack.splice(i).reverse()) {
      if (SILENT.has(el.tag)) silent--;
      if (el.tag === 'a' && el.href && !silent) {
        const shown = line.slice(el.from).trim();
        const bare = el.href.replace(/^mailto:|^tel:|^https?:\/\/(www\.)?|\/$/g, '');
        if (/^(https?|mailto|tel):/i.test(el.href) && !shown.includes(bare)) line += shown ? ` (${el.href.replace(/^mailto:/, '')})` : el.href;
      }
      if (el.tag === 'pre') { end(2); pre--; }
      else if (PARAGRAPHS.has(el.tag)) end(2);
      else if (BLOCKS.has(el.tag) || el.tag === 'tr' || el.tag === 'li' || el.tag === 'dt' || el.tag === 'dd') end(1);
      else if (el.tag === 'td' || el.tag === 'th') { if (line.trim()) line += '  '; }
      if (el.tag === 'ul' || el.tag === 'ol') lists.pop();
      if (el.quote) { flush(); quotes--; gap = 2; }
    }
  };

  // Outside of quotes a tag has no "<": a mail full of them must not cost the square of its length.
  const token = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[|\]\]>|<!?\/?[a-zA-Z][^\s/<>"']*(?:"[^"]*"|'[^']*'|[^'"<>])*>/g;
  let from = 0;
  const write = (raw: string): void => {
    if (silent || !raw) return;
    const text = entities(raw).replace(/\u00a0/g, ' ');
    if (pre) {
      const parts = text.split('\n');
      parts.forEach((part, i) => { line += part; if (i < parts.length - 1) { if (line.trim()) flush(); else { line = ''; gap = 2; } } });
      return;
    }
    const joined = text.replace(/[ \t\r\n\f]+/g, ' ');
    line += line === '' || line.endsWith(' ') ? joined.trimStart() : joined;
  };
  for (let m = token.exec(html); m; m = token.exec(html)) {
    write(html.slice(from, m.index));
    from = token.lastIndex;
    const tag = m[0];
    if (tag.startsWith('<!') || tag.startsWith(']')) continue;
    const name = /^<\/?([a-zA-Z][a-zA-Z0-9]*)/.exec(tag)?.[1].toLowerCase() ?? '';
    if (tag.startsWith('</')) { close(name); continue; }
    if (name === 'br') { if (silent) continue; if (line.trim()) flush(); else { line = ''; gap = 2; } continue; }
    if (name === 'hr') { end(1); if (!silent) { line = '---'; flush(); } continue; }
    if (name === 'img') { if (!silent) line += picture(tag); continue; }
    if (EMPTY.has(name) || tag.endsWith('/>')) continue;
    if (name === 'li' || name === 'p' || name === 'td' || name === 'tr') {
      // These may be left open.
      const open = stack[stack.length - 1]?.tag;
      if (open === name || (name === 'tr' && open === 'td')) close(name === 'tr' && !stack.some((s) => s.tag === 'tr') ? 'td' : name);
    }
    if (BLOCKS.has(name) || name === 'blockquote' || name === 'li' || name === 'tr') end(PARAGRAPHS.has(name) ? 2 : 1);
    const marks = `${attribute(tag, 'class')} ${attribute(tag, 'id')}`;
    if (/\bgmail_signature\b|\bmoz-signature\b/.test(marks)) { end(1); if (!silent) { line = '--'; flush(); } }
    // Outlook marks only the place where the earlier mail begins: from there on all is quoted.
    if (!old && (/\bdivRplyFwdMsg\b/.test(marks) || (name === 'div' && /border-top:\s*solid #(?:E1E1E1|B5C4DF) 1\.0pt/i.test(tag)))) { flush(); quotes++; old = true; gap = 2; }
    const quote = name === 'blockquote' || (/\byahoo_quoted\b/.test(marks) && !stack.some((s) => s.quote));
    if (quote) { flush(); quotes++; }
    if (SILENT.has(name)) silent++;
    if (name === 'pre') pre++;
    if (name === 'ul') lists.push(-1);
    if (name === 'ol') lists.push(0);
    if (name === 'li' && lists.length && !silent) {
      const n = lists[lists.length - 1];
      if (n >= 0) lists[lists.length - 1] = n + 1;
      line = `${'  '.repeat(lists.length - 1)}${n >= 0 ? `${n + 1}.` : '-'} `;
    }
    stack.push({ tag: name, quote, from: line.length, ...(name === 'a' ? { href: attribute(tag, 'href') } : {}) });
  }
  write(html.slice(from));
  while (stack.length) close(stack[stack.length - 1].tag);
  flush();
  return out.join('\n');
}

const UNSTORABLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffe\uffff]/g;

/** Text the stores can keep: no control characters, no halves of characters, line ends as \n. */
export function clean(text: string): { text: string; bad: boolean } {
  let t = text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text;
  const before = t;
  t = t.replace(UNSTORABLE, '');
  if (!isWellFormed(t)) t = t.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
  return { text: t, bad: t !== before };
}

const isWellFormed = (t: string): boolean => {
  const native = (t as unknown as { isWellFormed?: () => boolean }).isWellFormed;
  return native ? native.call(t) : !/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(t);
};

/** Short and stable: the same words give the same id on every import. */
export function hash(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
