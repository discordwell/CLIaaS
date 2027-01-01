/** Is this a letter to us, or something else? */

import type { LeftOut, Mail } from './types';

const AWAY = /^\s*(?:(?:re|aw):\s*)?(?:automatic reply|auto(?:matic|matische|mated)?[ -]?(?:reply|response|antwort)|automatische antwort|out of (?:the )?office|abwesenheits|abwesend|réponse automatique|respuesta automática|risposta automatica|automatisch antwoord|autosvar|自動返信|自动回复)/i;
const NOBODY = /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer-daemon|postmaster|bounces?|notifications?|nicht-?antworten)(?:[-+_.].*)?@/i;

export const domainOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1).toLowerCase();
export const readsNothing = (address: string): boolean => NOBODY.test(address);

/** Everybody can have an address there: the same domain says nothing about who they are. */
const FREE = /^(?:gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|aol|icloud|me|mac|gmx|web|t-online|freenet|proton|protonmail|pm|mail|posteo|mailbox|orange|free|laposte|wanadoo|libero|virgilio|seznam|yandex|zoho|fastmail|qq|163|126|naver|hey)\.[a-z]{2,3}(?:\.[a-z]{2})?$/i;
export const sameFirm = (a: string, b: string): boolean => domainOf(a) === domainOf(b) && !FREE.test(domainOf(a));

/** Null: it becomes a ticket. `thread`: it answers a mail of ours or one we know. */
export function judge({ headers, from, subject, bounce, replyTo }: Mail, own: string, thread: boolean): LeftOut | null {
  const says = (name: string): string => headers.get(name)?.toLowerCase() ?? '';
  if (bounce) return 'bounce';
  const auto = says('auto-submitted');
  const precedence = says('precedence');
  // A form on the firm's own website writes in the name of a visitor.
  const form = sameFirm(from.address, own) && !!replyTo && replyTo.address !== own && !sameFirm(replyTo.address, own);
  if (auto.startsWith('auto-replied') || headers.has('x-autoreply') || headers.has('x-autorespond') || headers.has('x-autoresponder') || precedence === 'auto_reply' || AWAY.test(subject)) return 'auto_reply';
  if (/^<\s*>$/.test(says('return-path')) && readsNothing(from.address)) return 'automatic';
  if (form) return null;
  if (auto && auto !== 'no') return 'automatic';
  if (/^yes/.test(says('x-spam-flag')) || /^yes/.test(says('x-spam-status'))) return 'spam';
  if (from.address === own) return 'own';
  if (!thread) {
    // support@ is often a group (Google Groups): then its own list id stands on every letter.
    const list = `${says('list-id')} ${says('list-post')}`;
    const ours = !own ? false : list.includes(own) || list.includes(own.replace('@', '.')) || list.includes(`.${domainOf(own)}>`);
    if (!ours && (headers.has('list-id') || headers.has('list-unsubscribe') || precedence === 'bulk' || precedence === 'list' || precedence === 'junk')) return 'newsletter';
  }
  return null;
}
