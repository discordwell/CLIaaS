import type { Command } from 'commander';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { copySample } from '@/lib/desk/sample';
import { dataDir } from '@/lib/desk/paths';
import { Unknown, openHere } from '../desk.js';
import { output } from '../output.js';
import { tilde } from '../text.js';

const MARK = 'sample-desk';

const HOUSE_RULES = `- Begin with "Hi" and the first name. No signature: the desk adds the name.
- The answer comes first, then the steps, numbered. Menus and buttons are called what the article calls them.
- Refunds up to 100 EUR: say how it goes, the team makes them. Above 100 EUR promise nothing and hand over to Priya.
- Hand over at once: personal data of somebody else, legal letters, outages, and whoever wants to leave.
`;

export function registerDemoCommand(program: Command): void {
  program
    .command('demo')
    .description('Put a sample company with 46 tickets into an empty desk')
    .option('--again', 'Start the sample afresh, what you did in it is gone')
    .action(async (opts: { again?: boolean }) => {
      if (process.env.CLIAAS_API_URL || process.env.DATABASE_URL) {
        throw new Unknown('The sample company lives in files. Unset CLIAAS_API_URL and DATABASE_URL to try it.');
      }
      const dir = dataDir();
      const isSample = existsSync(join(dir, MARK));
      if (isSample ? !opts.again : (await (await openHere()).rows()).length > 0) {
        throw new Unknown(isSample
          ? 'The sample company is here already: cliaas. To start it afresh: cliaas demo --again'
          : `There are tickets in ${tilde(dir)} already. Put the sample somewhere else: CLIAAS_DATA_DIR=~/demo-desk cliaas demo`);
      }
      copySample(dir);
      writeFileSync(join(dir, 'house-rules.md'), HOUSE_RULES);
      writeFileSync(join(dir, MARK), 'The tickets in this folder are made up (cliaas demo).\n');
      const count = readFileSync(join(dir, 'tickets.jsonl'), 'utf-8').trim().split('\n').length;
      output({ tickets: count, dir }, () => console.log([
        `Spokeday, booking software for bike workshops: ${count} tickets, all made up. Nothing you do here reaches anybody.`,
        '',
        '  cliaas            see the desk',
        '  cliaas approve    decide on the drafts that wait',
        '  cliaas init       let Claude Code answer the rest, in this folder',
      ].join('\n')));
    });
}
