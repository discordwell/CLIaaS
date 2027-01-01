/** Draft after draft, one key each. */

import type { Command } from 'commander';
import type { Action, ActResult, DeskThread } from '@/lib/desk';
import { ask } from '../ask.js';
import { Unknown, ago, openHere, overviewOf, threadOf, type DeskClient } from '../desk.js';
import { output } from '../output.js';
import { SELF } from '../self.js';
import { bold, clean, dim, draftLines, go, late, rowLines, threadLines, waiting, width, wrap } from '../text.js';
import { edit, must } from './everyday.js';

const draftOf = (thread: DeskThread) => thread.proposals.find((p) => p.state === 'waiting');

/** One key. What was typed before the draft was on the screen does not count: a double "a" must not send the next one unread. */
function key(): Promise<string> {
  const { stdin } = process;
  stdin.setRawMode(true);
  stdin.resume();
  const shown = Date.now();
  return new Promise((resolve) => {
    const take = (data: Buffer) => {
      const typed = data.toString();
      if (Date.now() - shown < 100 && typed !== '\u0003') return;
      stdin.off('data', take);
      stdin.setRawMode(false);
      stdin.pause();
      resolve(typed === '\u0003' ? 'q' : typed.toLowerCase());
    };
    stdin.on('data', take);
  });
}

const sent = (done: Extract<ActResult, { ok: true }>): string => {
  const way = done.delivery;
  if (way && !way.ok) return late(`Approved, but not delivered: ${way.error}`);
  return go(way?.via === 'email' ? `Sent to ${way.to}.` : way?.via === 'helpdesk' ? `Sent through ${way.to}.` : 'Approved and stored. Nothing is connected that sends it further.');
};

function card(thread: DeskThread, place: string, text?: string): string {
  const { ticket: t, messages } = thread;
  const draft = draftOf(thread)!;
  const asked = [...messages].reverse().find((m) => m.from.kind === 'customer');
  return [
    '',
    `${bold(`#${t.number} ${clean(t.subject)}`)}  ${dim(place)}`,
    dim(`${clean(t.requester.name)}${t.requester.company ? `, ${clean(t.requester.company)}` : ''}${asked ? `, ${ago(asked.at)}` : ''}`),
    ...(asked ? [wrap(asked.body)] : []),
    '',
    draftLines(text === undefined ? draft : { ...draft, body: text }),
    '',
  ].join('\n');
}

const keys = (): string => {
  const gap = ' '.repeat(width() < 70 ? 1 : 3);
  return `${[['a', 'approve'], ['e', 'edit'], ['r', 'reject'], ['s', 'skip'], ['o', width() < 70 ? 'all' : 'whole ticket'], ['q', 'quit']].map(([k, what]) => `${bold(k)} ${what}`).join(gap)} `;
};

async function review(desk: DeskClient, refs: string[]): Promise<void> {
  const count = { approved: 0, rejected: 0, skipped: 0 };
  for (const [i, ref] of refs.entries()) {
    let thread = await threadOf(desk, ref);
    if (!draftOf(thread)) continue; // decided elsewhere in the meantime
    let text: string | undefined;
    const place = refs.length > 1 ? `${i + 1} of ${refs.length}` : '';
    console.log(card(thread, place));
    for (;;) {
      process.stdout.write(keys());
      const pressed = await key();
      process.stdout.write('\r\u001b[2K');
      if (pressed === 'q' || pressed === '\u001b') return tell(count);
      if (pressed === 's' || pressed === ' ') { count.skipped++; break; }
      if (pressed === 'o') { console.log(`\n${threadLines(thread)}\n`); continue; }
      if (pressed === 'e') {
        const asked = [...thread.messages].reverse().find((m) => m.from.kind === 'customer');
        const next = edit(text ?? draftOf(thread)!.body, asked && `${asked.from.name}:\n${asked.body}`);
        if (next) text = next;
        console.log(card(thread, place, text));
        continue;
      }
      let action: Action;
      if (pressed === 'a') action = { type: 'approve', proposalId: draftOf(thread)!.id, ...(text ? { body: text } : {}) };
      else if (pressed === 'r') {
        const why = await ask('Why not? The agent reads it. Enter: no reason, Esc: back to the draft. ');
        if (why === null) { console.log(`\n${dim('Not rejected. The draft still waits.')}`); continue; }
        action = { type: 'reject', proposalId: draftOf(thread)!.id, why: why || undefined };
      } else continue;
      const done = await desk.act(ref, action);
      if (done.ok) {
        count[pressed === 'a' ? 'approved' : 'rejected']++;
        console.log(pressed === 'a' ? sent(done) : waiting('Rejected. The ticket needs a reply again.'));
        break;
      }
      console.log(late(done.error));
      thread = await threadOf(desk, ref);
      if (!draftOf(thread)) break;
      text = undefined;
      console.log(card(thread, place));
    }
  }
  tell(count);
}

const tell = (c: { approved: number; rejected: number; skipped: number }) =>
  console.log(`\n${c.approved} approved, ${c.rejected} rejected${c.skipped ? `, ${c.skipped} skipped` : ''}.`);

export function registerApproveCommand(program: Command): void {
  program.command('approve [ticket]').description('decide on the drafts, one key each, or send one')
    .action(async (ref: string | undefined) => {
      const desk = await openHere();
      if (desk.me.kind === 'agent') {
        throw new Unknown(process.env.CLIAAS_API_URL
          ? `People decide on drafts in the web inbox: ${process.env.CLIAAS_API_URL.replace(/\/+$/, '')}/tickets. The API key of this command line counts as an agent, whoever types.`
          : `A person decides on drafts, and here you are ${desk.me.name}, an agent. Leave it to them: in the web inbox, or in a terminal of their own.`);
      }
      if (ref) {
        const done = must(await desk.act(ref, { type: 'approve' }));
        output(done, () => console.log(`${sent(done)} #${done.ticket.number} is ${done.ticket.status}.`));
        return;
      }
      const { drafts } = overviewOf(await desk.rows());
      if (drafts.length && process.stdin.isTTY && process.stdout.isTTY) return review(desk, drafts.map((t) => t.id));
      output(drafts, () => console.log(drafts.length
        ? [...rowLines(drafts, (t) => dim(`${t.proposal!.actor.name}, ${Math.round(t.proposal!.confidence * 100)} % sure`)), '', `  Without a terminal say which: ${SELF} approve NUMBER`].join('\n')
        : 'No draft waits.'));
    });
}
