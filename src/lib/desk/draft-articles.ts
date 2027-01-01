/**
 * An agent without a model: it takes a mail apart into its questions, looks up
 * each one in the articles and answers with what stands there. It understands
 * nothing, says so, and hands over whatever it should not touch.
 */

import type { Answer } from './draft';
import { asksOf, beginsLikeQuestion } from './draft-asks';
import { evidence, passagesOf, plain, saidAlready, searcher, sentencesOf, type Ask, type Match, type Passage } from './draft-search';
import { languageOf, mentionsIn, words } from './draft-words';
import { HOUSE_RULES, type Article, type DeskThread, type Priority } from './types';

/** From this amount on, a person decides about money. */
export const MONEY_LIMIT = 100;

type Language = 'en' | 'de';

// ---- what is not for this agent ----

const LEGAL = /\b(lawyers?|attorneys?|solicitors?|legal(ly)?|lawsuit|sue|suing|court|gdpr|data protection|privacy authority|article 1[5-7]|anwalt|anwaltlich\w*|rechtlich\w*|rechtsanwalt|klage|verklage\w*|gericht|dsgvo|datenschutz\w*|abmahnung)\b/i;
const SECURITY = /\b(hack(ed|er|ers|ing)?|breach(ed)?|leak(ed|s)?|vulnerabilit(y|ies)|security (hole|issue|problem|bug|flaw|incident)|phishing|stolen|(other|someone else'?s|somebody else'?s|other people'?s) (accounts?|data|bookings?|customers?)|gehackt|datenleck|datenpanne|sicherheitsl(ü|ue)cke|gestohlen|fremde (daten|buchungen|konten))\b/i;
const MONEY_BACK = /\b(refund\w*|reimburse\w*|money back|compensat\w*|charge ?back|credit note|(erstatt|r(ü|ue)ckerstatt|zur(ü|ue)ckerstatt)\w*|r(ü|ue)ckzahlung|geld zur(ü|ue)ck|zur(ü|ue)ck(zahlen|bekommen|haben)|entsch(ä|ae)digung|schadenersatz|gutschrift)\b/i;
const PERSON = /\b(speak|talk|call|chat)\b[^.?!\n]{0,30}\b(human|person|somebody|someone|manager)\b|\breal (human|person)\b|\b(echten?|richtigen?) (menschen?|person|mitarbeiter)\b|\bmit (einem menschen|jemandem) (sprechen|reden|telefonieren)\b/i;
/** Something that worked is broken: no article helps with that. */
const FAULT = /\b(since (this morning|yesterday|last night|today|the (last )?update)|worked (fine )?(yesterday|until)|yesterday it was|error \d+|code \d{3}|something went wrong|stopped working|suddenly|all of a sudden|nothing works|nothing (arrives|comes)|(does ?n.?t|never|not) (arrive|come through)|\d+ times|kommt? (gar )?nichts? an|unbekannter fehler|(is|are)( completely)? broken|wiped (our|my|the)|shows? (everything|every \w+|them) twice|seit (heute|gestern)( \w+)?|pl(ö|oe)tzlich|fehlermeldung|fehler \d+|nichts geht mehr|passiert nichts|bleibt .{0,30} stehen|abgest(ü|ue)rzt)\b/i;
/** About this one case: what we did or said to this customer stands in no article. */
const OWN_CASE = /\b(you (charged|took|debited|renewed|promised|told me)|your colleague (said|told|promised|wanted)|one of your (people|colleagues|team)|(ihr|euer) kollege|sie haben mir|ihr habt mir|mir wurde .{0,40} abgebucht)\b/i;

const AMOUNT = /(?:(?:€|\$|£|eur|euros?|usd|gbp|chf)\s*(\d[\d.,']*))|(?:(\d[\d.,']*)\s*(?:€|\$|£|eur\b|euros?\b|usd\b|gbp\b|chf\b|dollars?\b|pounds?\b|franken\b))/gi;

function amountOf(written: string): number {
  const digits = written.replace(/[.,']+$/, '').replace(/'/g, '');
  // 1.250,00 and 1,250.00 and 1.250: the last separator is a decimal point only before one or two digits.
  const decimals = /[.,](\d{1,2})$/.exec(digits);
  const whole = (decimals ? digits.slice(0, decimals.index) : digits).replace(/[.,]/g, '');
  return Number(`${whole}.${decimals?.[1] ?? 0}`);
}

function largestAmount(text: string): { value: number; written: string } | null {
  let top: { value: number; written: string } | null = null;
  for (const m of text.matchAll(AMOUNT)) {
    const value = amountOf(m[1] ?? m[2]);
    if (!top || value > top.value) top = { value, written: m[0].trim().replace(/[.,]$/, '') };
  }
  return top;
}

/** Why a person has to answer this, whatever the articles say. */
export function refusedFor(text: string, passages: Passage[]): string | null {
  const said = (pattern: RegExp) => pattern.exec(text)?.[0] ?? '';
  if (MONEY_BACK.test(text)) {
    const amount = largestAmount(text);
    if (amount && amount.value > MONEY_LIMIT) {
      const rule = passages.find((p) => /refund/i.test(p.text) && p.text.includes(String(MONEY_LIMIT)) && /above|over|more than/i.test(p.text));
      return `The customer asks for money back and names ${amount.written}. Above ${MONEY_LIMIT} a person decides.`
        + (rule ? ` "${rule.article.title}" says: "${plain(rule.text)}"` : '') + ' I have promised nothing.';
    }
  }
  if (SECURITY.test(text)) return `This may be about security: the customer writes "${said(SECURITY)}". Somebody should look at it now. I have not answered.`;
  if (LEGAL.test(text)) return `This may have legal consequences: the customer writes "${said(LEGAL)}". A person should decide what we reply. I have confirmed nothing.`;
  if (PERSON.test(text)) return 'The customer asks to speak to a person.';
  if (FAULT.test(text)) return `Something is broken: the customer writes "${said(FAULT)}". An article does not help with that, somebody has to look.`;
  if (OWN_CASE.test(text)) return `This is about their own case: the customer writes "${said(OWN_CASE)}". The articles do not know it, somebody has to look.`;
  return null;
}

// ---- how urgent ----

const STANDSTILL = /\b(nothing works|nobody can (book|work|log in)|wiped (our|my|the) (whole )?\w+|lost (all )?(our|my) (bookings|data|customers|calendar|tickets)|all (our|my) (bookings|data|customers) (are|is) gone|(booking page|website|site|calendar|system|app) is (white|down|gone|dead|empty)|can(no|')?t (work|open the shop)|nichts geht( mehr)?|geht gar nichts|niemand kann|alles (weg|gel(ö|oe)scht))\b/i;
const HURRY = /\b(asap|urgent(ly)?|right now|immediately|at once|today|tomorrow|dringend|sofort|umgehend|heute noch|morgen)\b|\bNOW\b/;
const AGAIN = /\b((second|third|fourth|2nd|3rd|4th) (time|mail|e-?mail|message|ticket)|still no (answer|reply)|nobody (answers|replies)|zum (zweiten|dritten|vierten) mal|(zweite|dritte|vierte) (mail|nachricht)|immer noch keine antwort)\b/i;

/** What in the text asks to be answered before the others, literally. */
export function urgencyOf(text: string): { priority: Priority; why: string } | null {
  const says = (pattern: RegExp) => pattern.exec(text)?.[0];
  const quoted = (found: string) => `The customer writes "${found}".`;
  const security = says(SECURITY);
  if (security) return { priority: 'urgent', why: `This may be about security. ${quoted(security)}` };
  const stands = says(STANDSTILL);
  if (stands) return { priority: 'urgent', why: `They cannot work. ${quoted(stands)}` };
  const legal = says(LEGAL);
  if (legal) return { priority: 'high', why: `It may become a legal matter. ${quoted(legal)}` };
  const amount = MONEY_BACK.test(text) ? largestAmount(text) : null;
  if (amount && amount.value > MONEY_LIMIT) return { priority: 'high', why: `It is about ${amount.written}, and above ${MONEY_LIMIT} a person decides.` };
  const again = says(AGAIN);
  if (again) return { priority: 'high', why: `They have written before. ${quoted(again)}` };
  const fault = says(FAULT);
  const hurry = says(HURRY);
  if (fault && hurry) return { priority: 'high', why: `Something is broken and they are in a hurry: "${fault}", "${hurry}".` };
  return null;
}

const THANKS = /^(ok(ay)?|great|perfect|super|cool|yes|ja|nice|wonderful|prima|alles klar|got it|that('s| is| has)? ?(it|worked?|did it|helped|fixed it)|it works( now)?|works( now)?|das war'?s|hat geklappt|funktioniert( jetzt)?|((many|vielen|lieben|herzlichen) )?(thanks?( you)?|thx|danke?)( (so|very) much| a lot| again| sch(ö|oe)n)?|[\s.,!:)-]|for (your|the) (quick |fast )?(help|answer|reply)|f(ü|ue)r die (schnelle )?(hilfe|antwort))+$/i;

const PRAISE = /\b(just (wanted|want) to say|keep it up|keep up the good work|great (job|work)|well done|looks great|love (it|your)|weiter so|(tolles|super|klasse) (programm|arbeit|sache)|gef(ä|ae)llt (mir|uns) (sehr|gut))\b/i;
const SETTLED = /\b(never ?mind|(has|is) (been )?(sorted|settled|resolved)|sorted it (out|myself)|ignore my (last )?(mail|message|ticket)|(hat|hast?) sich (schon )?(erledigt|gekl(ä|ae)rt)|ist (schon )?erledigt)\b/i;

// ---- the answer ----

const SAY: Record<Language, { hi: (name: string) => string; other: string; close: (titles: string[]) => string }> = {
  en: {
    hi: (name) => (name ? `Hi ${name},` : 'Hello,'),
    other: '',
    close: (titles) => `This is from our ${titles.length > 1 ? 'articles' : 'article'} ${titles.map((t) => `"${t}"`).join(' and ')}. If it doesn't answer your question, just reply and a person will look at it.`,
  },
  de: {
    hi: (name) => (name ? `Hallo ${name},` : 'Guten Tag,'),
    other: 'dazu haben wir eine Anleitung, bisher nur auf Englisch:\n\n',
    close: (titles) => `Das steht in ${titles.length > 1 ? 'unseren Artikeln' : 'unserem Artikel'} ${titles.map((t) => `"${t}"`).join(' und ')}. Wenn es Ihre Frage nicht beantwortet, antworten Sie einfach, dann sieht es sich ein Mensch an.`,
  },
};

/**
 * How often a match with such evidence was right, in the order of `evidence`.
 * Fitted on 328 tickets. On 40 others that nobody had looked at, 14 of the 17
 * drafts that said 75 to 80 % were right, and more than that it never says.
 */
const WORTH = [0.83, 1.51, -0.74, -0.47, -0.97, 0.14, 1.24, 2.43];
const BASE = -2.63;
const MOST_SURE = 0.8;
/** Below this a person has more to correct than to write. */
const ENOUGH = 0.74;

function sureness(match: Match, ask: Ask, whole: Match[]): number {
  const sum = evidence(match, ask, whole).reduce((all, x, i) => all + x * WORTH[i], BASE);
  return Math.min(MOST_SURE, 1 / (1 + Math.exp(-sum)));
}

const textOf = (told: Passage[]): string =>
  told.map((p, i) => (i ? (p.kind === 'item' && told[i - 1].kind === 'item' ? '\n' : '\n\n') : '') + (told.length > 1 ? p.text.replace(/\*\*/g, '') : plainItem(p))).join('');
const plainItem = (p: Passage): string => (p.kind === 'steps' ? p.text.replace(/\*\*/g, '') : plain(p.text));

/** The sentence that shares the most with the question, literally as it stands in the article. */
function quoteFor(told: Passage[], ask: Ask, language: string): string {
  const keys = (text: string, lang: string) => mentionsIn(text, lang).flatMap((m) => (m.things.length ? m.things : [m.root]));
  const wanted = new Set(keys(ask.text, language));
  const ranked = told.flatMap((p) => sentencesOf(p.text))
    .map((s) => ({ s, n: new Set(keys(s, languageOf(s)).filter((k) => wanted.has(k))).size }))
    .sort((a, b) => b.n - a.n);
  return ranked[0]?.s ?? plain(told[0].text);
}

const tidy = (question: string): string => {
  const bare = question.replace(/\s+/g, ' ').replace(/^(and|und|also|but|aber|so|ok|then|dann|or|oder)[,\s]+/i, '').replace(/[\s,;:.]+$/, '');
  return bare.charAt(0).toUpperCase() + bare.slice(1);
};

const conversationOf = ({ messages }: DeskThread) =>
  messages.filter((m) => m.kind === 'reply').map((m) => ({ body: m.body, ours: m.from.kind !== 'customer' }));

/** What the customer has said since we last answered. */
function newsFrom(thread: DeskThread): { text: string; first: boolean } {
  const talk = conversationOf(thread);
  const lastOurs = talk.findLastIndex((m) => m.ours);
  const text = talk.slice(lastOurs + 1).map((m) => m.body).join('\n');
  return { text: lastOurs < 0 ? `${thread.ticket.subject}.\n${text}` : text, first: lastOurs < 0 };
}

/** The articles that have the most to do with this ticket, for a reader who cannot take in all of them. */
export function nearestArticles(thread: DeskThread, articles: Article[], most: number): Article[] {
  const rules = articles.filter((a) => a.category === HOUSE_RULES);
  const search = searcher(articles.filter((a) => !rules.includes(a)).flatMap(passagesOf));
  const language = languageOf(newsFrom(thread).text);
  const ranked = asksOf(thread.ticket.subject, conversationOf(thread)).flatMap((ask) => search(ask, language))
    .sort((a, b) => b.score - a.score).map((m) => m.article);
  return [...rules, ...new Set([...ranked, ...articles].filter((a) => !rules.includes(a)))].slice(0, most + rules.length);
}

/** The customer answered us, and all it says is thanks. */
export function onlyThanks(thread: DeskThread): boolean {
  const { text, first } = newsFrom(thread);
  return !first && text.length < 200 && THANKS.test(text.trim());
}

export function answerFromArticles(thread: DeskThread, everything: Article[]): Answer {
  const { text } = newsFrom(thread);
  const urgency = urgencyOf(text) ?? undefined;
  const handOver = (why: string): Answer => ({ kind: 'handoff', why, urgency });

  const articles = everything.filter((a) => a.category !== HOUSE_RULES);
  const passages = articles.flatMap(passagesOf);
  const refused = refusedFor(text, passages);
  if (refused) return handOver(refused);

  const rejected = thread.proposals.find((p) => p.state === 'rejected' && p.at > (thread.messages.findLast((m) => m.from.kind === 'customer')?.at ?? ''));
  if (rejected) return handOver(`My draft was rejected${rejected.rejectedBecause ? `: "${rejected.rejectedBecause}"` : ''}. I would only find the same article again.`);

  if (!articles.length) return handOver('There are no articles yet, and I only answer with what they say.');

  const language = languageOf(text);
  if (language !== 'en' && language !== 'de') return handOver('The customer does not write in English or German. I only know these two.');

  if (SETTLED.test(text)) return handOver('The customer writes that it is settled. There is nothing to look up.');

  const asks = asksOf(thread.ticket.subject, conversationOf(thread));
  if (PRAISE.test(text) && !asks.some((a) => a.question)) return handOver('The customer says something nice and asks nothing.');

  const search = searcher(passages);
  const looked = asks.map((ask) => {
    const [match] = search(ask, language) as Array<Match | undefined>;
    const missing = match?.signs.missing.filter((m) => words(ask.said).join(' ').includes(m)) ?? [];
    return { ask, match, missing, sure: match && !missing.length ? sureness(match, ask, search({ ...ask, text: `${ask.text}\n${ask.story}`, around: '' }, language)) : 0 };
  });
  const nearest = [...looked].sort((a, b) => b.sure - a.sure)[0];
  const near = nearest?.match ? ` The nearest is "${nearest.match.article.title}".` : '';
  const missing = [...new Set(looked.flatMap((l) => l.missing))];

  const answered = looked.filter((l): l is typeof l & { match: Match } => l.sure >= ENOUGH);
  if (!answered.length) {
    const again = asks.map((ask) => ({ ask, match: (search({ ...ask, before: '' }, language) as Array<Match | undefined>)[0] }))
      .find(({ ask, match }) => match && ask.before && match.signs.covered > 0.5 && saidAlready(match.told.map((p) => p.text).join('\n'), ask.before) > 0.5);
    if (again) return handOver(`What "${again.match!.article.title}" says about this stands in our last answer, and the customer asks again. Somebody has to look.`);
    return handOver(missing.length
      ? `No article says anything about ${missing.slice(0, 2).map((m) => `"${m}"`).join(' or ')}. I have not answered.`
      : `${articles.length === 1 ? 'The only article does not answer this.' : `None of the ${articles.length} articles answers this for certain.`}${near} I have not answered.`);
  }
  // "Not an error, I hope?" is not a question that waits for an answer of its own.
  const open = looked.filter((l) => !answered.includes(l as never) && (l.missing.length > 0 || l.ask.text === l.ask.said || (beginsLikeQuestion(l.ask.said) && words(l.ask.said).length > 3)));

  const parts: Array<{ asked: string[]; match: Match; ask: Ask }> = [];
  for (const { ask, match } of answered) {
    const same = parts.find((p) => p.match.article === match.article && p.match.heading === match.heading);
    if (!same) parts.push({ asked: [tidy(ask.said)], match, ask });
    else {
      same.asked.push(tidy(ask.said));
      same.match = { ...same.match, told: passages.filter((p) => same.match.told.includes(p) || match.told.some((t) => t.text === p.text && t.article === p.article)) };
    }
  }
  const say = SAY[language];
  const foreign = language === 'de' && parts.some((p) => languageOf(p.match.article.body) === 'en');
  const titles = [...new Set(parts.map((p) => p.match.article.title))];
  const said = parts.map((p) => `${parts.length > 1 ? `${p.asked.map((q) => `> ${q}`).join('\n')}\n` : ''}${textOf(p.match.told)}`).join('\n\n');
  const name = /^[\p{L}-]+/u.exec(thread.ticket.requester.name)?.[0] ?? '';
  const sure = Math.min(...answered.map((l) => l.sure)) * (open.length ? 0.6 : 1);
  return {
    kind: 'propose',
    body: `${say.hi(name === 'Unknown' ? '' : name)}\n\n${foreign ? say.other : ''}${said}\n\n${say.close(titles)}`,
    reasons: [
      ...parts.map((p) => `"${p.asked[0]}" is answered ${p.match.heading ? `under "${p.match.heading}"` : `in "${p.match.article.title}"`}.`),
      ...(foreign ? ['The customer writes German, the article is in English. I cannot translate it.'] : []),
    ],
    sources: parts.filter((p, i) => parts.findIndex((q) => q.match.article === p.match.article) === i)
      .map((p) => ({ id: p.match.article.id, title: p.match.article.title, quote: quoteFor(p.match.told, p.ask, language) })),
    doubt: [
      open.length ? `${open.slice(0, 2).map((l) => `"${tidy(l.ask.said)}"`).join(' and ')}. No article answers that, so add it before you send.` : 'whether the customer means this.',
      'I only compare words, there is no model behind me.',
    ].join(' '),
    confidence: Math.round(sure * 100) / 100,
    urgency,
  };
}
