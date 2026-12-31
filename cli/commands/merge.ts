import type { Command } from 'commander';
import { getDataProvider } from '@/lib/data-provider/index.js';
import { Unknown, openHere, threadOf } from '../desk.js';
import { output } from '../output.js';

export function registerMergeCommands(program: Command): void {
  program.command('merge <keep> <duplicates...>').description('Move the messages of duplicates into the ticket that stays (needs a database)')
    .action(async (keep: string, duplicates: string[]) => {
      const desk = await openHere();
      const [stays, ...gone] = await Promise.all([keep, ...duplicates].map((ref) => threadOf(desk, ref)));
      const done = await (await getDataProvider()).mergeTickets({ primaryTicketId: stays.ticket.id, mergedTicketIds: gone.map((t) => t.ticket.id) });
      output(done, () => console.log(`${gone.map((t) => `#${t.ticket.number}`).join(', ')} went into #${stays.ticket.number}, ${done.movedMessageCount} messages moved.`));
    });

  program.command('split <ticket> <messages...>').description('Move messages into a new ticket (needs a database); messages count from 1').option('--subject <subject>')
    .action(async (ref: string, messages: string[], o: { subject?: string }) => {
      const desk = await openHere();
      const from = await threadOf(desk, ref);
      const messageIds = messages.map((n) => {
        const m = from.messages[Number(n) - 1];
        if (!m) throw new Unknown(`#${from.ticket.number} has ${from.messages.length} messages, there is no number ${n}.`);
        return m.id;
      });
      const done = await (await getDataProvider()).splitTicket({ ticketId: from.ticket.id, messageIds, newSubject: o.subject });
      const made = await desk.thread(done.newTicketId);
      output(done, () => console.log(`${done.movedMessageCount} messages went into the new ticket #${made?.ticket.number ?? done.newTicketId}.`));
    });
}
