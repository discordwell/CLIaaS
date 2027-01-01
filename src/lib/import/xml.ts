/** Records out of the XML exports of Zendesk and Freshdesk. Names come out with underscores, as in their JSON. */

import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { Found } from './json';
import type { Report } from './report';
import { entities } from './text';

const TAGS = ['helpdesk-ticket', 'ticket', 'user', 'organization', 'company', 'customer', 'contact', 'agent', 'solution-article', 'article'];
const START = new RegExp(`<(${TAGS.join('|')})(?=[\\s>])`, 'g');

const parser = new XMLParser({
  ignoreAttributes: true, parseTagValue: false, processEntities: false, trimValues: true, cdataPropName: '#cdata',
  transformTagName: (name) => name.replaceAll('-', '_'),
  tagValueProcessor: (_name, value) => entities(value),
});

/** `<body><![CDATA[…]]></body>` is a text as well. */
function plain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value !== 'object' || value === null) return value;
  const o = value as Record<string, unknown>;
  if ('#cdata' in o) return `${typeof o['#text'] === 'string' ? o['#text'] : ''}${[o['#cdata']].flat().join('')}`;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, plain(v)]));
}

export async function* xmlRecords(text: AsyncIterable<string>, report: Report, file: string): AsyncGenerator<Found> {
  let buf = '';
  let line = 1;
  const linesTo = (end: number) => { for (let n = buf.indexOf('\n'); n >= 0 && n < end; n = buf.indexOf('\n', n + 1)) line++; };
  const chunks = text[Symbol.asyncIterator]();
  for (let ended = false; ;) {
    for (;;) {
      START.lastIndex = 0;
      const begin = START.exec(buf);
      if (!begin) break;
      const tag = begin[1];
      const close = `</${tag}>`;
      const end = buf.indexOf(close, begin.index);
      const again = buf.indexOf(`<${tag}>`, begin.index + tag.length + 2);
      if (end < 0 && again < 0 && !ended) break;
      linesTo(begin.index);
      const where = `${file} line ${line}`;
      // The next one begins before this one ends.
      const open = again >= 0 && (end < 0 || again < end);
      const cut = open ? again : end < 0 ? buf.length : end + close.length;
      const raw = buf.slice(begin.index, cut);
      if (open || end < 0 || XMLValidator.validate(raw) !== true) {
        report.add(!open && end < 0 ? 'truncated' : 'broken_line', { where, text: raw.slice(0, 200) });
      } else {
        const parsed = plain(parser.parse(raw)) as Record<string, unknown>;
        const [key, value] = Object.entries(parsed)[0];
        if (typeof value === 'object' && value !== null) yield { key, value: value as Record<string, unknown>, where };
      }
      buf = buf.slice(begin.index);
      linesTo(cut - begin.index);
      buf = buf.slice(cut - begin.index);
    }
    if (ended) return;
    const { done, value } = await chunks.next();
    if (done) ended = true;
    else buf += value;
  }
}
