import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Desk } from '../desk';
import { draft } from '../draft';
import { openLocalStore } from '../open';
import { newSampleId, openSample } from '../sample';

let dir: string;
let desk: Desk;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'desk-'));
  process.env.CLIAAS_DATA_DIR = dir;
  desk = new Desk(openSample(newSampleId()), { me: { kind: 'person', name: 'Maren' }, sample: true });
});

afterEach(() => {
  delete process.env.CLIAAS_DATA_DIR;
  rmSync(dir, { recursive: true, force: true });
});

// The approval queue before the desk marked an edited draft as done and never sent it.
it('sends the edited text when a person changes a draft and approves it', async () => {
  const [draft] = (await desk.thread('1023'))!.proposals;
  const done = await desk.act('1023', { type: 'approve', proposalId: draft.id, body: 'Shorter, by hand.' });
  expect(done.ok).toBe(true);

  const { messages, proposals } = (await desk.thread('1023'))!;
  expect(messages.at(-1)).toMatchObject({ kind: 'reply', body: 'Shorter, by hand.', from: { name: 'Claude' }, approvedBy: 'Maren' });
  expect(proposals[0]).toMatchObject({ state: 'sent', body: draft.body, sentBody: 'Shorter, by hand.' });
});

// A visitor asked how to add a colleague and what it costs. They got the price list, and after asking again the steps for adding a service, "85 % sure".
it('answers each question of a mail, and a follow-up by what was said before', async () => {
  const requester = { name: 'Jana', email: 'jana@corner-cycles.example' };
  const body = 'A new mechanic starts on Monday. How do I give him a login, and does a further user cost more on the Team plan?\nThanks, Jana';
  const { ticket } = await desk.create({ subject: 'How do I add a colleague?', body, requester, channel: 'form' });
  await draft(desk, ticket.id);
  const both = (await desk.thread(ticket.id))!.proposals[0].body;
  expect(both).toContain('Settings > Users > Invite');
  expect(both).toContain('up to 6 mechanics');

  const other = (await desk.create({ subject: 'How do I add a colleague?', body: 'How do I add a colleague?', requester, channel: 'form' })).ticket.id;
  await draft(desk, other);
  await desk.act(other, { type: 'approve' });
  await desk.receive(other, 'That is not what I asked. Does it cost more or not?');
  await draft(desk, other);
  expect((await desk.thread(other))!.proposals[0]).toMatchObject({ state: 'waiting', sources: [{ title: 'Plans and prices' }] });
}, 20_000);

it('raises the priority of a ticket that says why it cannot wait', async () => {
  const requester = { name: 'Jana', email: 'jana@corner-cycles.example' };
  const { ticket } = await desk.create({ subject: 'white page', body: 'Nothing works since yesterday, the booking page is white. Fix it NOW.', requester, channel: 'form' });
  await draft(desk, ticket.id);
  const { ticket: after, events } = (await desk.thread(ticket.id))!;
  expect(after).toMatchObject({ priority: 'urgent', handoff: { actor: { name: 'Article agent' } } });
  expect(events.find((e) => e.type === 'priority')?.why).toContain('Nothing works');
});

// An article says "closed on 1 and 6 January", and the agent said that none answers this: it threw days and months away.
it('finds the day a customer names, however it is written, and does not take every mail with that day for it', async () => {
  const shop = new Desk(openLocalStore(dir), { me: { kind: 'person', name: 'Maren' }, sample: false });
  const article = (id: string, title: string, body: string) => shop.store.saveArticle({ id, title, body, category: 'The shop', visibility: 'public' });
  await article('open', 'When are you open?', 'Tuesday to Friday 10 to 18, Saturday 10 to 16. Closed on Sunday and Monday, and on public holidays (1 and 6 January).');
  await article('return', 'Can I return a lamp?', 'You can return an unused lamp in its box within 30 days of the purchase, with the receipt.');
  const answerTo = async (subject: string, body: string) => {
    const { ticket } = await shop.create({ subject, body, requester: { name: 'Odile', email: 'odile@guest.example' } });
    await draft(shop, ticket.id);
    return (await shop.thread(ticket.id))!.proposals[0]?.sources[0].title;
  };
  expect(await answerTo('Opening hours on 6 January?', 'Good evening,\n\nAre you open on 6 January? I would like to look at floor lamps with a friend.\n\nOdile')).toBe('When are you open?');
  expect(await answerTo('6 January', 'Hi, is the shop open on January 6th?')).toBe('When are you open?');
  expect(await answerTo('6.1.', 'Hallo, haben Sie am 6. Januar geöffnet?')).toBe('When are you open?');
  expect(await answerTo('Parcel', 'Will my parcel arrive before 6 January?')).toBeUndefined();
  expect(await answerTo('Summer', 'Can you repair my lamp by 6 January?')).toBeUndefined();
});
