/** What of a mail is read, and which mails are no letters. */

import { describe, expect, it } from 'vitest';
import { judge } from '../judge';
import { parseMail } from '../parse';
import { bare, split } from '../text';
import type { Mail } from '../types';

describe('what somebody wrote, and what their program put below', () => {
  const cases: Array<[name: string, text: string, own: string, rest: string]> = [
    ['a quote with the line above it', 'It works.\n\nAm Fr., 1. Jan. 2027 um 10:12 Uhr schrieb Kim\n<support@firm.com>:\n\n> Does it work?', 'It works.', 'schrieb Kim'],
    ['a name first, on two lines', 'Ok.\n\nKim Support <support@firm.com> schrieb am Fr., 1. Jan.\n2027, 10:12:\n> Does it work?', 'Ok.', 'Kim Support'],
    ['Outlook without quote marks', 'Saturday 10 to 14.\n\n________________________________\nVon: Desk <desk@firm.com>\nGesendet: Donnerstag\nAn: Carla\nBetreff: Hours\n\nWhich hours?', 'Saturday 10 to 14.', 'Which hours?'],
    ['the answer below the quote', 'On 31/12/2026 10:00, Kim wrote:\n> Yearly plan?\n\nYes, please.\n\n-- \nHans', 'Yes, please.', 'Hans'],
    ['a telephone', 'I cannot log in\n\nSent from my iPhone', 'I cannot log in', 'iPhone'],
    ['Japanese', '確認をお願いします。\n\n2026年12月31日(木) 18:02 サポート <help@firm.com>:\n> 以前のメール', '確認をお願いします。', '以前のメール'],
  ];
  it.each(cases)('%s', (_, text, own, rest) => {
    const done = split(text);
    expect(done.text).toBe(own);
    expect(done.rest).toContain(rest);
  });

  it('keeps questions that were answered one by one', () => {
    const text = '> How many?\n\nForty.\n\n> Since when?\n\nSince May.';
    expect(split(`Hi,\n\n${text}`)).toEqual({ text: `Hi,\n\n${text}`, rest: '' });
  });

  it('shows a forwarded mail that came without a word', () => {
    expect(split('---------- Forwarded message ---------\nFrom: Max <max@a.com>\nSubject: Link\n\nIt is broken.').text).toContain('It is broken.');
  });

  it('takes Re: and its sisters off the subject', () => {
    expect(['Re: AW: Bill', 'RE[2]: Bill', 'Antw: Bill', '返信: Bill', 'Recipe: Bill'].map(bare)).toEqual(['Bill', 'Bill', 'Bill', 'Bill', 'Recipe: Bill']);
  });
});

describe('left out', () => {
  const mail = (headers: Record<string, string>, more: Partial<Mail> = {}): Mail => ({
    messageId: '<1@a>', references: [], from: { address: 'ann@shop.com' }, to: [], cc: [], subject: 'Hello', at: new Date(), text: 'x', rest: '', files: [], headers: new Map(Object.entries(headers)), ...more,
  });
  const own = 'support@firm.com';
  const cases: Array<[string, Mail, boolean, ReturnType<typeof judge>]> = [
    ['a letter', mail({}), false, null],
    ['out of office', mail({ 'auto-submitted': 'auto-replied' }), true, 'auto_reply'],
    ['out of office of an old program', mail({}, { subject: 'Abwesenheitsnotiz: Re: Hello' }), true, 'auto_reply'],
    ['a newsletter', mail({ 'list-unsubscribe': '<https://x>' }), false, 'newsletter'],
    ['an answer that a list passed on', mail({ 'list-unsubscribe': '<https://x>' }), true, null],
    ['a letter to support@ that is a group', mail({ 'list-id': '<support.firm.com>', precedence: 'list' }), false, null],
    ['a monitoring program', mail({ 'auto-submitted': 'auto-generated' }), false, 'automatic'],
    ['the form on our website', mail({ 'auto-submitted': 'auto-generated' }, { from: { address: own }, replyTo: { address: 'gina@home.com' } }), false, null],
    ['our own mail', mail({}, { from: { address: own } }), false, 'own'],
  ];
  it.each(cases)('%s', (_, m, thread, verdict) => expect(judge(m, own, thread)).toBe(verdict));

  it('reads from a mail server\'s report who did not get it and why', async () => {
    const m = await parseMail(['From: Mail Delivery System <mailer-daemon@a.com>', 'To: support@firm.com', 'Subject: Undelivered', 'Content-Type: multipart/report; report-type=delivery-status; boundary="b"', '', '--b', 'Content-Type: message/delivery-status', '', 'Reporting-MTA: dns; a.com', '', 'Final-Recipient: rfc822; bob@a.com', 'Action: failed', 'Status: 5.1.1', '', '--b', 'Content-Type: text/rfc822-headers', '', 'Message-ID: <ticket-1@firm.com>', '', '--b--', ''].join('\r\n'));
    expect(m.bounce).toEqual({ failed: true, to: 'bob@a.com', why: 'there is no such mailbox', original: '<ticket-1@firm.com>' });
  });
});
