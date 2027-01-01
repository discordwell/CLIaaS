import type { Command } from 'commander';
import type { DeskRow, Requester } from '@/lib/desk';
import { Unknown, openHere } from '../desk.js';
import { output } from '../output.js';
import { bold, clean, dim, rowLines } from '../text.js';

interface Customer extends Requester { tickets: DeskRow[] }

export function registerCustomerCommands(program: Command): void {
  program.command('customers [words...]').description('who writes to you; with a name, company or address, their tickets')
    .action(async (words: string[]) => {
      const known = new Map<string, Customer>();
      for (const t of await (await openHere()).rows()) {
        const key = t.requester.email ?? t.requester.id ?? t.requester.name;
        const one = known.get(key) ?? { ...t.requester, tickets: [] };
        one.tickets.push(t);
        known.set(key, one);
      }
      const wanted = words.map((w) => w.toLowerCase());
      const found = [...known.values()].filter((c) => wanted.every((w) => [c.name, c.email, c.company].some((x) => x?.toLowerCase().includes(w))))
        .sort((a, b) => b.tickets.length - a.tickets.length || a.name.localeCompare(b.name));
      if (!found.length) throw new Unknown(words.length ? `No customer with a ticket is called "${words.join(' ')}".` : 'Nobody has written yet.');
      const about = (c: Customer): string => [c.email, c.company, c.plan].filter((x): x is string => !!x && x !== c.name).map(clean).join(', ');
      output(found, () => {
        if (words.length && found.length <= 5) {
          console.log(found.map((c) => [`${bold(clean(c.name))}  ${dim(about(c))}`, ...rowLines([...c.tickets].sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1)), (t) => dim(t.status.replace('_', ' ')))].join('\n')).join('\n\n'));
        } else console.log(found.map((c) => `${bold(String(c.tickets.length).padStart(5))}  ${clean(c.name)}  ${dim(about(c))}`).join('\n'));
      });
    });
}
