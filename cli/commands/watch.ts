import type { Command } from 'commander';
import { Newsreader, openHere, overviewOf } from '../desk.js';
import { isJsonMode } from '../output.js';
import { dim, newsLine } from '../text.js';

const EVERY_MS = 1_000;

export function registerWatchCommand(program: Command): void {
  program.command('watch').description('see live who does what; ctrl-c ends it')
    .action(async () => {
      const desk = await openHere();
      const news = new Newsreader(desk);
      await news.start();
      const state = async () => {
        const o = overviewOf(await desk.rows());
        return dim(`${o.toAnswer.length} need a reply, ${o.drafts.length} drafts to approve, ${o.handedOver.length} handed over`);
      };
      if (!isJsonMode()) console.log(`${await state()}${dim('. ctrl-c ends this.')}`);
      const quiet = process.env.CLIAAS_API_URL ? 2 : 1;
      let shown = Date.now();
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, EVERY_MS * quiet));
        const { news: found, reload } = await news.next();
        for (const { ticket, event } of found) {
          console.log(isJsonMode() ? JSON.stringify({ ticket: ticket.number, subject: ticket.subject, ...event }) : newsLine(ticket, event));
        }
        if (reload && !isJsonMode()) console.log('The list changed as a whole, tickets were imported.');
        if (found.length) shown = Date.now();
        else if (!isJsonMode() && process.stdout.isTTY && shown && Date.now() - shown > 60_000) {
          console.log(await state());
          shown = 0;
        }
      }
    });
}
