import type { Command } from 'commander';
import { openHere } from '../desk.js';
import { output } from '../output.js';
import { bold, clean } from '../text.js';

export function registerTagCommands(program: Command): void {
  program.command('tags').description('Every tag and how many tickets have it')
    .action(async () => {
      const count = new Map<string, number>();
      for (const t of await (await openHere()).rows()) for (const tag of t.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
      const list = [...count].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([tag, tickets]) => ({ tag, tickets }));
      output(list, () => console.log(list.length ? list.map((t) => `${bold(String(t.tickets).padStart(5))}  ${clean(t.tag)}`).join('\n') : 'No ticket has a tag.'));
    });
}
