/** Draft after draft, one key each. */

import type { Command } from 'commander';
import { newId } from '@/lib/desk/plan';
import type { Action, ActResult, DeskThread } from '@/lib/desk';
import { ask } from '../ask.js';
import { Unknown, ago, openHere, overviewOf, threadOf, type DeskClient } from '../desk.js';
import { output } from '../output.js';
import { SELF } from '../self.js';
import { bold, clean, dim, draftLines, go, late, rowLines, threadLines, waiting, width, wrap } from '../text.js';
import { edit, must } from './everyday.js';

const draftOf = (thread: DeskThread) => thread.proposals.find((p) => p.state === 'waiting');

/** One key. What was typed before the draft was on the screen does not count: a double "a" must not send the next one unread. */
function key(within?: number): Promise<string> {
  const { stdin } = process;
  stdin.setRawMode(true);
  stdin.resume();
  const shown = Date.now();
  return new Promise((resolve) => {
    const end = (pressed: string) => {
      clearTimeout(timer);
      stdin.off('data', take);
      stdin.setRawMode(false);
      stdin.pause();
      resolve(pressed);
    };
    const take = (data: Buffer) => {
      const typed = data.toString();
      if (Date.now() - shown < 100 && typed !== '\u0003') return;
      end(typed === '\u0003' ? 'q' : typed.toLowerCase());
    };
    const timer = within === undefined ? undefined : setTimeout(() => end(''), within);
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

const keys = (back: boolean): string => {
  const narrow = width() < 70;
  return `${[['a', 'approve'], ['e', 'edit'], ['r', 'reject'], ['s', 'skip'], ['o', narrow ? 'all' : 'whole ticket'], ['q', 'quit'], ...(back ? [['u', 'undo']] : [])].map(([k, what]) => `${bold(k)} ${what}`).join(narrow ? ' ' : '   ')} `;
};

/** As long as in the web inbox. */
const HOLD_SECONDS = 5;
/** An approved draft: the desk holds it for some seconds and then sends it by itself, also when this program is gone. */
interface Going { ref: string; number: string; until: number; action: Extract<Action, { type: 'approve' }> & { hold: { id: string; seconds: number } } }

async function review(desk: DeskClient, refs: string[]): Promise<void> {
  const count = { approved: 0, rejected: 0, skipped: 0 };
  const queue = [...refs];
  const going: Going[] = [];
  const last = () => { const g = going.at(-1); return g && Date.now() < g.until ? g : undefined; };
  /** The ticket whose draft waits again, or nothing when it was too late. */
  const takeBack = async ({ ref, number, action }: Going): Promise<string | undefined> => {
    const done = await desk.act(ref, { type: 'withdraw', id: action.hold.id });
    console.log(done.ok ? waiting(`Taken back. #${number} was not sent.`) : late(done.error));
    if (!done.ok) return undefined;
    going.pop();
    count.approved--;
    return ref;
  };
  let quit = false;

  const decide = async (ref: string): Promise<void> => {
    let thread = await threadOf(desk, ref);
    if (!draftOf(thread)) return; // decided elsewhere in the meantime
    let text: string | undefined;
    const place = refs.length > 1 ? `${refs.length - queue.length} of ${refs.length}` : '';
    console.log(card(thread, place));
    for (;;) {
      const { number } = thread.ticket;
      process.stdout.write(keys(!!last()));
      const pressed = await key();
      process.stdout.write('\r\u001b[2K');
      if (pressed === 'q' || pressed === '\u001b') { quit = true; return; }
      if (pressed === 's' || pressed === ' ') { count.skipped++; return; }
      if (pressed === 'o') { console.log(`\n${threadLines(thread)}\n`); continue; }
      if (pressed === 'u') {
        const g = last();
        const back = g && await takeBack(g);
        if (!back) continue;
        queue.unshift(back, ref);
        return;
      }
      if (pressed === 'e') {
        const asked = [...thread.messages].reverse().find((m) => m.from.kind === 'customer');
        const next = edit(text ?? draftOf(thread)!.body, asked && `${asked.from.name}:\n${asked.body}`);
        if (next) text = next;
        console.log(card(thread, place, text));
        continue;
      }
      const proposalId = draftOf(thread)!.id;
      let action: Action;
      if (pressed === 'a') {
        const seen = thread.messages.at(-1)?.id;
        action = { type: 'approve', proposalId, ...(text ? { body: text } : {}), ...(seen ? { seen } : {}), hold: { id: newId(), seconds: HOLD_SECONDS } };
      } else if (pressed === 'r') {
        const why = await ask('Why not? The agent reads it. Enter: no reason, Esc: back to the draft. ');
        if (why === null) { console.log(`\n${dim('Not rejected. The draft still waits.')}`); continue; }
        action = { type: 'reject', proposalId, why: why || undefined };
      } else continue;
      const done = await desk.act(ref, action);
      if (done.ok && action.type === 'approve') {
        count.approved++;
        going.push({ ref, number, until: Date.now() + HOLD_SECONDS * 1_000, action: action as Going['action'] });
        console.log(go(thread.sends?.via === 'here' ? `Approved. Nothing is connected that sends it further, so it stays on #${number}. u takes it back.` : `Approved. It goes to ${thread.sends?.to} in ${HOLD_SECONDS} seconds. u takes it back.`));
        return;
      }
      if (done.ok) {
        count.rejected++;
        console.log(waiting('Rejected. The ticket needs a reply again.'));
        return;
      }
      console.log(late(done.error));
      thread = await threadOf(desk, ref);
      if (!draftOf(thread)) return;
      text = undefined;
      console.log(card(thread, place));
    }
  };

  for (;;) {
    while (queue.length && !quit) await decide(queue.shift()!);
    const g = last();
    if (!g) break;
    process.stdout.write(`#${g.number} can be taken back for ${Math.ceil((g.until - Date.now()) / 1_000)} seconds: ${bold('u')} undo `);
    const pressed = await key(g.until - Date.now());
    process.stdout.write('\r\u001b[2K');
    if (pressed === 'u') {
      const back = await takeBack(g);
      if (back && !quit) queue.unshift(back);
    } else if (pressed) await new Promise((resolve) => setTimeout(resolve, Math.max(0, g.until - Date.now())));
  }
  // Asked for once more with the same id, an answer is not sent again: the desk says what became of it.
  for (const { ref, number, action } of going) {
    const done = await desk.act(ref, action);
    if (!done.ok) console.log(late(`#${number} was not sent: ${done.error}`));
    else if (done.delivery && !done.delivery.ok) console.log(late(`#${number} was not delivered: ${done.delivery.error}`));
    if (!done.ok) count.approved--;
  }
  console.log(`\n${count.approved} approved, ${count.rejected} rejected${count.skipped ? `, ${count.skipped} skipped` : ''}.`);
}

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
