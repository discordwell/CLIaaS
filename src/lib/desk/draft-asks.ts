/** Takes a mail apart: what is asked, and what is only told. */

import type { Ask } from './draft-search';
import { languageOf, mentionsIn } from './draft-words';

const GREETING = /^\s*(hi|hello|hey|dear|good (morning|afternoon|evening|day)|morning|hallo|guten (tag|morgen|abend)|sehr geehrte\w*|moin|servus|liebe[srn]?)\b[^\n,.!?]{0,40}[,.!:]?\s*(\n|$)|^\s*(hi|hello|hey|hallo|moin|guten (tag|morgen|abend))( there| team| all| zusammen)?[,!.]?\s+/i;
/** From here on only names follow. */
const CLOSING = /\n\s*((many |kind |best |warm |with kind |worried )?(thanks|thank you|regards|cheers|best|sincerely|yours|ta)\b|danke|vielen dank|(mit )?(freundliche|viele|liebe|beste|herzliche|sch(ö|oe)ne)n? gr(ü|ue|u)(ß|ss)e|gru(ß|ss)|mfg|lg|vg)[^\n?]{0,40}(\n[^\n?]{0,60}){0,4}\s*$/i;

const BEGINS_QUESTION = 'how|what|whats|when|where|which|who|why|can|could|do|does|did|is|are|will|would|should|must|may|wie|was|wann|wo|welche[rsnm]?|wer|warum|wieso|kann|k(?:ö|oe)nnen|gibt|gibts|ist|sind|muss|m(?:ü|ue)ssen|wird|werden|geht|darf|d(?:ü|ue)rfen|soll|bekomm(?:e|t|en)|krieg(?:e|t|en)|reicht|habt';
const NEXT_QUESTION = new RegExp(`(?:\\s*[,;:–-]\\s*|\\s+)(?:and|und|or|oder|also|plus|but|aber)\\s+(?:(?:also|then|and|auch|dann)\\s+)?(?=(?:${BEGINS_QUESTION})\\b)|,\\s+(?=(?:${BEGINS_QUESTION})\\b)`, 'i');
const ASKS = new RegExp(`^(?:(?:and|und|also|but|so|or|oder|aber|also|ok|then|dann|hi|hello|hey|hallo|please|bitte|\\d+[.)])[,\\s]+)*(?:${BEGINS_QUESTION})\\b`, 'i');
const WISHES = /\b(how (do|can|to)|i('d| would) (like|rather|love|much rather)|(i|we) (want|need|must|have) to|(i|we) (want|need)|is there|please|looking for|wondering|any chance|(ich|wir) (m(ö|oe)chten?|w(ü|ue)rden?|wollen|will|brauchen?)|bitte|gibt es|w(ü|ue)rde)\b/i;

/** Without greeting, name and what the mail program quoted. */
function bare(body: string): string {
  const own = body.replace(/\r/g, '').split('\n').filter((line) => !line.startsWith('>')).join('\n');
  return own.replace(GREETING, '').replace(CLOSING, '').trim() || own.trim();
}

const sentencesOf = (text: string): string[] =>
  text.split(/\n+|(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => /\p{L}{2}/u.test(s));

export const beginsLikeQuestion = (text: string): boolean => ASKS.test(text);

/** Names something to look for. */
const carries = (text: string): boolean => mentionsIn(text, languageOf(text)).some((m) => m.things.length && !m.common);
const POINTS = /\b(it|that|this|them|they|there|das|es|den|sie|ihn|da|der)\b/i;

export function asksOf(subject: string, conversation: Array<{ body: string; ours: boolean }>): Ask[] {
  const lastOurs = conversation.findLastIndex((m) => m.ours);
  const text = conversation.slice(lastOurs + 1).map((m) => bare(m.body)).join('\n');
  const before = lastOurs < 0 ? '' : [subject, ...conversation.slice(0, lastOurs + 1).slice(-4).map((m) => bare(m.body))].join('\n');
  const about = lastOurs < 0 ? subject : '';
  const parts = sentencesOf(text).flatMap((s) => (s.includes('?') || beginsLikeQuestion(s) ? s.split(NEXT_QUESTION) : [s])).map((s) => s.trim()).filter(Boolean);
  const question = (s: string) => s.endsWith('?') || (beginsLikeQuestion(s) && !s.endsWith('.'));
  let asked = parts.filter(question);
  if (!asked.length) asked = parts.filter((s) => WISHES.test(s));
  if (!asked.length) return [{ said: text || subject, text: text || subject, around: about, before, question: false }];
  return asked.map((said) => {
    // "Is that right?" asks nothing by itself: what it points to was said before it.
    let from = parts.indexOf(said);
    let whole = said;
    while (from > 0 && !carries(whole)) whole = `${parts[--from]}\n${whole}`;
    const at = parts.indexOf(said);
    // "Does it cost more?" has its own matter, but what "it" is stands in the sentence before.
    const rest = parts.filter((p, i) => (i < from || i > at) && (!asked.includes(p) || (i === at - 1 && POINTS.test(said))));
    return { said, text: carries(whole) || !about ? whole : `${about}\n${whole}`, around: [about, ...rest].join('\n'), before, question: true };
  });
}
