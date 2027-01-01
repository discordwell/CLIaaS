import type { Command } from 'commander';
import { existsSync } from 'fs';
import { join } from 'path';
import { seedWorkspaceWithSampleData } from '@/lib/onboarding/seed-sample-data';
import { HOME } from '../env.js';
import { Unknown, openHere, placeOf } from '../desk.js';
import { output } from '../output.js';
import { holdsSample, removeSample, workspace } from '../sample.js';
import { SELF } from '../self.js';
import { hints } from '../text.js';

/** The web app is in a checkout, not in the npm package. */
const WEB = existsSync(join(HOME, 'next.config.ts'));

export function registerDemoCommand(program: Command): void {
  program
    .command('demo')
    .description('Put a sample company with 46 tickets into an empty desk')
    .option('--again', 'Start it afresh, what was done in it is gone')
    .option('--remove', 'Take it out, the desk is yours then')
    .action(async (o: { again?: boolean; remove?: boolean }) => {
      if (process.env.CLIAAS_API_URL) throw new Unknown('The sample company goes into a desk on this machine, not onto a server. Unset CLIAAS_API_URL to try it.');
      const was = (o.again || o.remove) && await removeSample();
      if (o.remove) {
        if (!was) throw new Unknown('The sample company is not in this desk.');
        return output({ removed: true }, () => console.log(`The sample company is gone, with its articles and house rules. Your own tickets: ${SELF} import FILE`));
      }
      if (!was && await holdsSample()) {
        throw new Unknown(`The sample company is here already: ${SELF}. Start it afresh with ${SELF} demo --again, take it out with ${SELF} demo --remove.`);
      }
      const desk = await openHere();
      const place = await placeOf(desk);
      if (!was && (await desk.rows()).length) throw new Unknown(`There are tickets in this desk already (${place}). Put the sample company somewhere else: CLIAAS_DATA_DIR=~/demo-desk ${SELF} demo`);
      const { tickets } = await seedWorkspaceWithSampleData({ workspaceId: await workspace() });
      output({ tickets, desk: place }, () => console.log([
        `Spokeday, booking software for bike workshops: ${tickets} tickets, all made up, in ${place}. Nothing you do here reaches anybody.`,
        '',
        ...hints(WEB ? [
          ['pnpm dev', 'the same desk in the browser: http://localhost:3000/tickets'],
          ['claude', 'in this folder: allow the server "cliaas", then type /clear-queue'],
          ['cliaas', 'the same desk in the terminal'],
        ] : [
          ['cliaas', 'see the desk'],
          ['cliaas approve', 'decide on the drafts that wait'],
          ['cliaas init', 'let Claude Code answer the rest, in the folder you are in'],
        ]),
      ].join('\n')));
    });
}
