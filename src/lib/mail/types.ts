/** The mailbox of a desk: mails become tickets, answers go out from the same address. */

import type { NewFile } from '../desk/types';

export interface Server {
  host: string;
  port: number;
  /** TLS from the first byte (993, 465). Otherwise it begins after the greeting (143, 587). */
  secure: boolean;
}

export interface Address {
  address: string;
  name?: string;
}

/** What people can change without connecting again. */
export interface MailSettings {
  /** What customers read beside the address: "Werkhof". */
  name: string;
  /** `{name}` is whoever answers. */
  signature: string;
  /** Sent once to whoever opens a ticket. `{number}` is its number. Empty: nothing is sent. */
  confirmation: string;
  /** Whose name stands on an answer an agent wrote and a person approved. */
  signAs: 'person' | 'agent';
}

export interface Connection {
  address: string;
  user: string;
  imap: Server;
  smtp: Server;
  /** Sealed, see secret.ts. */
  password: string;
}

export interface Problem {
  at: string;
  text: string;
  /** The password is no longer accepted: waiting does not help. */
  password?: boolean;
}

/** How far the mailbox was read. `todo` is written before anything in it is done, so a restart goes on exactly there. */
export interface Reading {
  since: string;
  /** Still to do at the first connection: unanswered mails of so many days. */
  days?: number;
  folders: Record<string, { validity: string; last: number }>;
  todo: Array<[folder: string, uid: number, tries?: number]>;
  /** Length of the queue when it was made, to show how far it is. */
  of?: number;
  checkedAt?: string;
  lastMailAt?: string;
  problem?: Problem;
  /** Disconnected: which mailbox it was. The same one goes on here when it is connected again. */
  was?: { address: string; host: string };
}

export interface Mailbox {
  settings: MailSettings;
  /** Null: nothing is connected, only the address for providers works. */
  connection: (Connection & { id: string }) | null;
  /** Without a connection: how far the last one got. */
  reading: Reading | null;
}

/** Why a mail did not become a ticket. */
export type LeftOut = 'bounce' | 'auto_reply' | 'newsletter' | 'automatic' | 'spam' | 'own' | 'unreadable';

/** One line of the register: every mail that came in or went out. */
export interface MailRecord {
  /** Of the mail itself (take.ts), so that a second copy is recognised. */
  id: string;
  direction: 'in' | 'out';
  messageId: string;
  at: string;
  ticketId?: string;
  /** The message of the ticket. */
  message?: string;
  leftOut?: LeftOut;
  from: Address;
  to: Address[];
  cc: Address[];
  /** Where an answer should go instead of `from`. */
  replyTo?: string;
  subject: string;
  references: string[];
  /** Written by a program: theirs is never answered by one of ours. */
  auto?: boolean;
  /** Where it lies in the mailbox. */
  place?: { folder: string; validity: string; uid: number };
}

/** A mail after reading, however it came. */
export interface Mail {
  messageId: string;
  /** Nearest first: what it answers, then what that answered. */
  references: string[];
  from: Address;
  replyTo?: Address;
  to: Address[];
  cc: Address[];
  subject: string;
  at: Date;
  /** What they wrote, and what stood below it: signature and earlier mails. */
  text: string;
  rest: string;
  files: NewFile[];
  /** Header names in small letters. */
  headers: Map<string, string>;
  bounce?: { failed: boolean; to?: string; why: string; original?: string };
  place?: MailRecord['place'];
}
