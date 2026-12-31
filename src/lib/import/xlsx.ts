/** The rows of an Excel file (ECMA-376): texts lie in one shared list, a date is a number whose cell has a date format. */

import { entities } from './text';
import type { ZipEntry } from './archive';

const textOf = async (entry: ZipEntry | undefined): Promise<string> => {
  if (!entry) return '';
  const decoder = new TextDecoder();
  let text = '';
  for await (const chunk of entry.open()) text += decoder.decode(chunk, { stream: true });
  return text + decoder.decode();
};

const inner = (xml: string): string => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => entities(m[1]).replace(/_x([0-9A-F]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))).join('');

const column = (ref: string): number => { let n = 0; for (const c of ref) { const v = c.charCodeAt(0) - 64; if (v < 1 || v > 26) break; n = n * 26 + v; } return n - 1; };

/** 45363.5 → 2024-03-12 12:00:00: Excel counts days since 1900. */
const dateOf = (serial: number): string => new Date(Math.round((serial - 25_569) * 86_400) * 1000).toISOString().slice(0, 19).replace('T', ' ');

export async function* sheetRows(entries: ZipEntry[]): AsyncGenerator<{ name: string; rows: AsyncIterable<{ cells: string[]; line: number }> }> {
  const file = (name: string) => entries.find((e) => e.name === name);
  const shared = [...(await textOf(file('xl/sharedStrings.xml'))).matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => inner(m[1] ?? ''));
  const styles = await textOf(file('xl/styles.xml'));
  const formats = new Map([...styles.matchAll(/<numFmt\s[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)].map((m) => [Number(m[1]), m[2]]));
  const dated = [...(/<cellXfs[\s\S]*?<\/cellXfs>/.exec(styles)?.[0] ?? '').matchAll(/<xf\s[^>]*?numFmtId="(\d+)"/g)].map((m) => {
    const id = Number(m[1]);
    return (id >= 14 && id <= 22) || /[dmyh]/i.test((formats.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]/g, ''));
  });
  const titles = [...(await textOf(file('xl/workbook.xml'))).matchAll(/<sheet\s[^>]*?name="([^"]*)"/g)].map((m) => entities(m[1]));
  const sheets = entries.filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name)).sort((a, b) => parseInt(a.name.slice(19), 10) - parseInt(b.name.slice(19), 10));
  for (const [i, sheet] of sheets.entries()) {
    const xml = await textOf(sheet);
    if (!xml.includes('<c ')) continue;
    yield {
      name: sheets.length > 1 ? titles[i] ?? `Sheet ${i + 1}` : '',
      rows: (async function* () {
        let line = 0;
        for (const row of xml.matchAll(/<row(?:\s[^>]*?)?>([\s\S]*?)<\/row>/g)) {
          line++;
          const cells: string[] = [];
          for (const c of row[1].matchAll(/<c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
            const at = column(/\sr="([A-Z]+)/.exec(c[1])?.[1] ?? '');
            const type = /\st="(\w+)"/.exec(c[1])?.[1];
            const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(c[2] ?? '')?.[1] ?? '';
            const style = Number(/\ss="(\d+)"/.exec(c[1])?.[1] ?? 0);
            const value = type === 's' ? shared[Number(raw)] ?? '' : type === 'inlineStr' ? inner(c[2] ?? '') : type === 'b' ? (raw === '1' ? 'true' : 'false') : raw && !type && dated[style] ? dateOf(Number(raw)) : entities(raw);
            const index = at < 0 ? cells.length : at;
            while (cells.length < index) cells.push('');
            cells[index] = value;
          }
          if (cells.some((c) => c.trim())) yield { cells, line };
        }
      })(),
    };
  }
}
