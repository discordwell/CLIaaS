/** The numbers of the page /reports, in the terminal. */

import type { Command } from 'commander';
import { Unknown, openHere } from '../desk.js';
import { output } from '../output.js';
import { bold, clean, dim, late, nameOf, pad } from '../text.js';

const DAYS = [1, 7, 30, 90];

function span(minutes: number | null): string {
  if (minutes === null) return '-';
  return minutes < 90 ? `${Math.round(minutes)} min` : minutes < 36 * 60 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} days`;
}

export function registerStatsCommand(program: Command): void {
  program.command('stats').description('what came in, what was answered and how fast').option('--days <days>', DAYS.join(', '), '7')
    .action(async (o: { days: string }) => {
      const days = Number(o.days);
      if (!DAYS.includes(days)) throw new Unknown(`--days is one of ${DAYS.join(', ')}.`);
      const s = await (await openHere()).stats(days, Intl.DateTimeFormat().resolvedOptions().timeZone);
      const line = (n: number, text: string) => `  ${bold(String(n).padStart(5))}  ${text}`;
      const { wait, drafts, now } = s;
      output(s, () => console.log([
        days === 1 ? 'Today' : `The last ${days} days`,
        line(s.came, 'tickets came in'),
        line(s.answered, `were answered${wait.count ? dim(`, half of them within ${span(wait.median)}, nine of ten within ${span(wait.ninety)}, ${Math.round((wait.inTime / wait.count) * 100)} % in time`) : ''}`),
        line(s.solved, 'were solved'),
        ...(s.who.length ? ['', dim(`  ${'Replies'.padStart(7)}  ${pad('Tickets', 9)}${pad('Wait', 9)}By`), ...s.who.map((w) => `  ${bold(String(w.replies).padStart(7))}  ${pad(String(w.tickets), 9)}${pad(span(w.wait), 9)}${nameOf(w.actor)}`)] : []),
        ...(drafts.asWritten + drafts.edited + drafts.rejected ? ['', `  Drafts of agents: ${drafts.asWritten} went out as written, ${drafts.edited} changed, ${drafts.rejected} rejected.`] : []),
        ...(s.tags.length ? ['', `  Tags: ${s.tags.slice(0, 8).map((t) => `${clean(t.tag)} ${t.count}`).join(', ')}`] : []),
        '',
        `Now: ${now.needsReply} need a reply${now.late ? `, ${late(`${now.late} of them late`)}` : ''}. ${now.drafts} drafts and ${now.handedOver} handed over tickets wait for a person.`,
      ].join('\n')));
    });
}
