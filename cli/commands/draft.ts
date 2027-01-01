import type { Command } from 'commander';
import { Desk } from '@/lib/desk';
import { draft } from '@/lib/desk/draft';
import { Unknown, openHere } from '../desk.js';
import { output } from '../output.js';
import { SELF } from '../self.js';
import { dim, draftLines, waiting } from '../text.js';

export function registerDraftCommand(program: Command): void {
  program.command('draft [ticket]').description('the built-in agent writes a draft: with your model key, else from the articles')
    .action(async (ref?: string) => {
      const desk = await openHere();
      if (!(desk instanceof Desk)) throw new Unknown('On a server the web inbox asks the built-in agent for a draft. From here, connect an agent of your own: cliaas init');
      const done = await draft(desk, ref, { wait: true });
      if (!done.ok) throw new Unknown(done.error);
      const { proposal, ticket } = done;
      output({ did: done.did, ticket: ticket.number, proposal, handoff: ticket.handoff }, () => console.log(proposal
        ? [draftLines(proposal), '', dim(`Stored on #${ticket.number}, not sent. ${SELF} approve ${ticket.number}`)].join('\n')
        : ticket.handoff ? `${waiting('No draft.')} #${ticket.number} is handed over to a person: ${ticket.handoff.why}` : `Nothing to answer on #${ticket.number}. It is ${ticket.status}.`));
    });
}
