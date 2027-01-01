/** What somebody wrote, apart from what their mail program put below it. */

import { clean, htmlToText } from '../import/text';

const QUOTED = /^\s*>/;
/** "-----Original Message-----" in the languages of Outlook and others. */
const DIVIDER = /^\s*[-_=*]{2,}\s*(?:original message|original appointment|forwarded message|ursprüngliche nachricht|originalnachricht|weitergeleitete nachricht|message d['’]origine|message transféré|mensaje original|mensaje reenviado|messaggio originale|messaggio inoltrato|oorspronkelijk bericht|doorgestuurd bericht|ursprungligt meddelande|opprinnelig melding|oprindelig meddelelse|wiadomość oryginalna|původní zpráva|元のメッセージ|原始邮件|転送メッセージ)\s*[-_=*]{2,}\s*$/i;
const FROM = /^[\s*]{0,9}(?:from|von|de|da|van|från|fra|od|lähettäjä|差出人|发件人|寄件者|送信者)[\s*]{0,5}[:：]/i;
const SUBJECT = /^[\s*]{0,9}(?:subject|betreff|objet|asunto|oggetto|onderwerp|ämne|emne|temat|předmět|aihe|assunto|件名|主题|主旨)[\s*]{0,5}[:：]/i;
/** The line a program writes above a quote: it ends with a colon and names a day or an address. */
const INTRO = /(?:\d|@)[^\n]*[:：]\s*$/;
const BEGINS_INTRO = /^\s*(?:on|am|le|el|il|op|den|em|dne|dnia|w dniu|\d{4}[年/.-])\b/i;
const PHONE = /^\s*(?:(?:sent|gesendet|envoyé|enviado|inviato|verzonden|skickat|sendt|wysłane) (?:from|with|von|mit|via|de|desde|da|vanaf|från|fra|z) .{2,60}|(?:diese nachricht wurde )?von meinem .{2,50} gesendet.{0,20}|(?:get|holen sie sich|téléchargez|obtener|download) outlook (?:for|für|pour|para|per) .{2,40}|outlook (?:for|für) (?:ios|android).{0,40}|(?:i?phone|ipad|android)から送信.*)\.?\s*$/i;
/** A signature is short. Longer, and the two dashes were only a line. */
const SIGNATURE_LINES = 18;

const trimmed = (lines: string[]): string => lines.join('\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd();

/** Where the earlier mail begins when it carries no ">": everything from there on is old. */
function dividerAt(lines: string[]): number {
  return lines.findIndex((line, i) => DIVIDER.test(line)
    || (FROM.test(line) && !QUOTED.test(line) && lines.slice(i + 1, i + 7).some((l) => SUBJECT.test(l))));
}

/** The line above a quote may be broken into two or three. */
function introStart(lines: string[], quote: number): number {
  let end = quote - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  if (end < 0 || lines[end].length > 200) return quote;
  const joined = (from: number): string => lines.slice(from, end + 1).join(' ');
  for (let from = end; from >= Math.max(0, end - 2) && lines[from].trim() && lines[from].length < 200; from--) if (BEGINS_INTRO.test(lines[from]) && INTRO.test(joined(from))) return from;
  if (!INTRO.test(lines[end])) return quote;
  return end > 0 && /<[^<>\s]{1,200}@[^<>\s]{1,200}>/.test(lines[end - 1]) ? end - 1 : end;
}

export function split(text: string): { text: string; rest: string } {
  let lines = text.split('\n');
  let below: string[] = [];
  const cut = (at: number): void => {
    below = [...lines.slice(at), ...below];
    lines = lines.slice(0, at);
  };

  const divider = dividerAt(lines);
  if (divider >= 0) {
    // A rule of underscores stands above it in Outlook.
    cut(divider > 0 && /^\s*_{10,}\s*$/.test(lines[divider - 1]) ? divider - 1 : divider);
  }

  const first = lines.findIndex((l) => QUOTED.test(l));
  if (first >= 0) {
    const last = lines.findLastIndex((l) => QUOTED.test(l));
    const after = lines.slice(last + 1).findIndex((l) => l.trim());
    const start = introStart(lines, first);
    const before = lines.slice(0, start).some((l) => l.trim());
    const ends = after < 0 || /^\s*--\s*$/.test(lines[last + 1 + after]) || PHONE.test(lines[last + 1 + after]);
    if (ends) {
      // All the quotes at the end go; those with answers in between stay with their answers.
      let from = last;
      while (from > 0 && (QUOTED.test(lines[from - 1]) || !lines[from - 1].trim())) from--;
      while (!QUOTED.test(lines[from])) from++;
      cut(introStart(lines, from));
    } else if (!before) {
      // The answer stands below the whole quote.
      below = [...lines.slice(start, last + 1), ...below];
      lines = lines.slice(last + 1);
      if (lines.some((l) => QUOTED.test(l))) return { text: trimmed([...below, ...lines]), rest: '' };
    }
  }

  const dashes = lines.findLastIndex((l) => /^--\s*$/.test(l));
  if (dashes >= 0 && lines.length - dashes <= SIGNATURE_LINES) cut(dashes);
  const end = lines.findLastIndex((l) => l.trim());
  if (end >= 0 && PHONE.test(lines[end])) cut(end);

  const own = trimmed(lines);
  const rest = trimmed(below);
  // A mail that was only passed on: then the earlier one is what they want to say.
  if (!own && rest) return { text: trimmed(below.map((l) => l.replace(/^\s*> ?/, ''))), rest: '' };
  return { text: own, rest };
}

/** HTML first: only there do Outlook and others say where the earlier mail begins. */
export function bodyOf(text: string | undefined, html: string | undefined): { text: string; rest: string } {
  const fromHtml = html?.trim() ? clean(htmlToText(html)).text : '';
  return split(fromHtml.trim() ? fromHtml : clean(text ?? '').text);
}

const ANSWER = /^\s*(?:(?:re|aw|antw|antwort|sv|vs|rif|ref|odp|res|ynt|回复|答复|返信|回覆)\s*(?:\[\d+\]|\(\d+\))?\s*[:：]\s*)+/i;
export const isAnswer = (subject: string): boolean => ANSWER.test(subject);
export const bare = (subject: string): string => subject.replace(ANSWER, '').replace(/\s+/g, ' ').trim();

/** Stands where a message has files and not a word. */
export const ONLY_FILES = '(no text, only files)';
