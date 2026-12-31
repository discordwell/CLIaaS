/**
 * An agent without a model: it finds the passage of an article that shares the
 * most words with the question, answers with it and quotes it. It understands
 * nothing, says so, and hands over whatever it should not touch.
 */

import type { Answer } from './draft';
import { HOUSE_RULES, type Article, type DeskMessage, type DeskThread } from './types';

/** From this amount on, a person decides about money. */
export const MONEY_LIMIT = 100;

type Language = 'en' | 'de';

// ---- words ----

const words = (text: string): string[] =>
  text.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').match(/[a-z0-9]+/g) ?? [];

const list = (text: string): Set<string> => new Set(words(text));

const STOP: Record<string, Set<string>> = {
  en: list(`a about after again all also always am an and any anybody anyone anything are arent as ask asked asking at back be because been before being but by came can cannot cant
    come could customers customer day days did didnt do does doesnt doing dont each else even ever every everybody everything find first for from gave get gets getting give go goes going gone got
    had happen happened happens has have havent having hello help her here hey hi him his how i id if ill im in into is isnt it its ive just know last let like
    little long look looking made make makes many may maybe me mean might more most much must my need needs never new next no nobody not nothing now of off ok on once one only or other our out over own
    people please possible problem put question quite rather really regards said same say see seems set shall she should since so some somebody someone something soon sorry still such sure take tell than thank thanks that thats the their them then there these they thing things think this those though
    through time to today told tomorrow too tried try trying two under until up us use used uses using very want wants was wasnt way we well went were weve what whats when where whether which while who why will with wont work working works would wouldnt write yes yesterday yet you your yours youre spokeday workshop shop dear kind best cheers free able start stop send sending sent
    january february march april june july august september october november december`),
  de: list(`ab aber alle allem allen alles als also am an andere anderen auch auf aus bei beim bereits bin bis bitte brauche brauchen da damit danke dann das dass dein dem den denn der des dessen die dies diese diesem diesen dieser dieses doch dort du durch
    ein eine einem einen einer eines einfach er es etwas euch euer eure eurem euren falls fur ganz gar geht gibt gern gerne gerade gruss grusse gut guten hab habe haben habt hallo hat hatte hatten heute hier hilfe ich ihm ihn ihnen ihr ihre ihrem ihren im immer in ins ist ja jede jeden jeder jetzt
    kann kannst kein keine keinen keiner klappt konnen konnt konnte konnten kunde kunden kundin leider lieben liebe mal man mehr mein meine meinem meinen meiner mich mir mit mochte mochten morgen muss mussen nach nicht nichts noch nochmal nun nur ob oder ohne schon schone sehr sein seine seit sich sie sind so soll sollen sollte sollten sonst
    tag tage uber um und uns unser unsere unserem unseren unter viel viele vielen vom von vor war warum was wegen weil weiss welche welcher wenn wer werde werden wie wieder will wir wird wo wollen wollte wurde wurden zu zum zur zwei werkstatt frage fragen machen mache macht tun freundliche freundlichen finde finden stelle einstellen neue neuen neuer neues januar februar marz mai juni juli oktober dezember trage tragen`),
  fr: list('bonjour je nous vous est les des une pour dans avec pas merci mon notre votre comment quand cette sont que qui sur mais'),
  es: list('hola gracias para con una los las por que como cuando mi nuestro nuestra podemos puedo quiero esta este pero del cada y el'),
  nl: list('hallo ik wij jullie een het niet mijn onze voor met kan kunnen hoe wanneer graag bedankt van naar ook maar heb hebben deze dat'),
  da: list('hej jeg vi ikke et til med hvordan kan vores og det for tak hvad af som'),
};

/** Languages that share words count against each other, so only a clear lead decides. */
export function languageOf(text: string): string {
  const seen = words(text);
  const score = Object.entries(STOP).map(([name, stop]) => ({ name, n: seen.filter((w) => stop.has(w)).length }));
  score.sort((a, b) => b.n - a.n);
  return score[0].n ? score[0].name : 'en';
}

const IRREGULAR: Record<string, string> = { paid: 'pay', lost: 'lose', sent: 'send', bought: 'buy', forgot: 'forget', forgotten: 'forget', phones: 'phone', people: 'person' };

function stem(word: string): string {
  let w = IRREGULAR[word] ?? word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  if (w.length > 4 && /([^aeiouls])\1$/.test(w)) w = w.slice(0, -1);
  return w.length > 4 && w.endsWith('e') ? w.slice(0, -1) : w;
}

/** Other words for the same thing in a helpdesk. */
const SAME: string[][] = [
  ['holiday', 'vacation', 'closed', 'close'],
  ['invoice', 'bill', 'receipt'],
  ['text', 'sms', 'message'],
  ['reminder', 'remind'],
  ['cancel', 'terminate', 'quit', 'unsubscribe'],
  ['plan', 'subscription'],
  ['invite', 'hire', 'join'],
  ['login', 'log', 'signin', 'sign'],
  ['price', 'cost', 'fee', 'expensive', 'cheap'],
  ['booking', 'appointment', 'reservation', 'book'],
  ['user', 'employee', 'colleague', 'staff', 'coworker', 'teammate', 'mechanic'],
  ['spreadsheet', 'excel', 'csv', 'import'],
  ['website', 'homepage', 'webpage', 'site'],
  ['export', 'download', 'backup'],
  ['delete', 'remove', 'erase'],
  ['refund', 'reimburse', 'reimbursement'],
  ['photo', 'picture', 'image', 'video'],
  ['location', 'branch'],
  ['down', 'outage', 'offline'],
  ['deposit', 'prepayment'],
  ['bike', 'bicycle'],
  ['2fa', 'authenticator', 'step'],
  ['bookkeeper', 'accountant'],
];

/** One way only: who blocks days closes, but a block in an article may be a piece of a web page. */
const ENGLISH: Array<[RegExp, string]> = [[/^block/, 'closed'], [/^(ill|sick)$/, 'away']];

/** German word parts, with what the articles call it. German puts words together, so a part is enough. */
const GERMAN: Array<[RegExp, string]> = [
  [/^rechnung/, 'invoice'], [/buchhalt|steuerberat/, 'bookkeeper'], [/umsatzsteuer|^ust|mwst|mehrwertsteuer/, 'vat'],
  [/passwor|kennwor/, 'password'], [/^vergess/, 'forgot'], [/anmeld|einlogg|login/, 'login'], [/handy|telefon|smartphone/, 'phone'],
  [/^verlor|^verlier/, 'lost'], [/kundig/, 'cancel'], [/pausier|^pause/, 'pause'], [/^tarif|^abo/, 'plan'], [/^preis|kostet|^kosten/, 'price'],
  [/erinner/, 'reminder'], [/^sms|nachricht/, 'text'], [/^termin|buchung|^buch(en|t)|gebucht|reservier/, 'booking'], [/kalender/, 'calendar'],
  [/offnungszeit/, 'opening'], [/offnungszeit/, 'hours'], [/urlaub|ferien|betriebsferien|feiertag/, 'holiday'], [/schliess|geschlossen|zumach|sperr|blockier/, 'closed'],
  [/anzahlung|kaution/, 'deposit'], [/erstatt|ruckzahl|zuruckzahl/, 'refund'], [/lastschrift|kreditkarte|^karte/, 'card'], [/bezahl|zahlung|^zahle/, 'payment'],
  [/^filial|standort/, 'location'], [/mitarbeit|kolleg|angestellt|mechaniker/, 'mechanic'], [/einlad|^lade/, 'invite'], [/^rolle|berechtig/, 'role'], [/inhaber|besitzer/, 'owner'],
  [/^import|kundenliste|einspiel/, 'import'], [/excel|tabelle|csv/, 'spreadsheet'], [/export|herunterlad|download/, 'export'], [/losch/, 'delete'], [/^daten/, 'data'],
  [/webseit|website|homepage|internetseite/, 'website'], [/einbau|einbind|einbett/, 'embed'], [/sprache/, 'language'], [/^adress/, 'address'],
  [/^foto|^bild/, 'photo'], [/leistung|^service/, 'service'], [/^dauer/, 'duration'], [/fahrrad|fahrrader|^rader/, 'bike'], [/etikett|aufkleber/, 'label'], [/druck/, 'print'], [/^geld/, 'refund'], [/^konto/, 'account'], [/doppelt|zweimal/, 'twice'],
  [/^fertig|abholbereit/, 'ready'], [/begrenz|hochstens|maximal|^limit/, 'limit'], [/ausfall|storung|kaputt/, 'outage'], [/auszahl/, 'payout'],
  [/verschieb|umbuch/, 'move'], [/wochen/, 'week'], [/monat/, 'month'], [/^jahr/, 'year'], [/absag|storn/, 'cancel'], [/zwei(stufig|faktor)/, 'step'],
];

/** One thing the question is about, with every word that would name it in an article. */
type Concept = { said: string; stems: Set<string> };

function conceptsOf(text: string, language: string): Concept[] {
  const found = new Map<string, Concept>();
  for (const word of words(text)) {
    if (word.length < 2 || /^\d+$/.test(word) || STOP.en.has(word) || (language === 'de' && STOP.de.has(word))) continue;
    const root = stem(word);
    const stems = new Set([root]);
    for (const [part, meant] of language === 'de' ? GERMAN : ENGLISH) if (part.test(word)) stems.add(stem(meant));
    for (const group of SAME) {
      const roots = group.map(stem);
      if (roots.some((r) => stems.has(r))) for (const r of roots) stems.add(r);
    }
    const key = [...stems].sort().slice(0, 2).join(' ');
    if (!found.has(key)) found.set(key, { said: word, stems });
  }
  return [...found.values()];
}

// ---- articles ----

interface Passage {
  article: Article;
  heading: string;
  text: string;
  kind: 'steps' | 'item' | 'paragraph';
  own: Set<string>;
  inHeading: Set<string>;
  inTitle: Set<string>;
}

const stems = (text: string): Set<string> => new Set(words(text).map(stem));

function passagesOf(article: Article): Passage[] {
  const out: Passage[] = [];
  const inTitle = stems(article.title);
  let heading = '';
  const add = (text: string, kind: Passage['kind'], under = heading) =>
    out.push({ article, heading: under, text: text.trim(), kind, own: stems(text), inHeading: stems(under), inTitle });
  for (const block of article.body.split(/\n\s*\n/)) {
    const text = block.trim();
    const title = /^(?:#{1,6}\s+(.+)|\*\*([^*]+)\*\*)$/.exec(text);
    if (!text) continue;
    if (title) heading = (title[1] ?? title[2]).replace(/[.:]$/, '');
    else if (/^\d+[.)]\s/.test(text)) add(text, 'steps');
    else if (/^[-*]\s/.test(text)) for (const item of text.split(/\n(?=[-*]\s)/)) add(item, 'item');
    else add(text, 'paragraph', /^\*\*([^*]+?)[.:]?\*\*\s/.exec(text)?.[1] ?? heading);
  }
  return out;
}

const TIMES = ['minute', 'hour', 'week', 'month', 'year', 'morning', 'evening'].map(stem);

/** The customer wants to do something, so the steps belong into the answer. */
const HOW = /\b(how|where|can (i|we|you)|wie|wo|kann (ich|man)|k(ö|oe)nnen wir)\b/i;

interface Match {
  passage: Passage;
  hits: Concept[];
  score: number;
  covered: number;
  /** Without the title, which all passages of an article share. */
  itself: number;
}

function search(question: string, language: string, passages: Passage[]): Match[] {
  const inHowMany = new Map<string, number>();
  for (const p of passages) for (const s of p.own) inHowMany.set(s, (inHowMany.get(s) ?? 0) + 1);
  // In a small help center a word is no less telling than in a big one.
  const size = Math.max(passages.length, 100);
  const rare = (s: string) => Math.log(1 + size / (1 + (inHowMany.get(s) ?? 0)));
  // How long something takes is seldom what it is about.
  const heavy = (c: Concept) => (TIMES.some((t) => c.stems.has(t)) ? 0.4 : 1);
  const known = (c: Concept) => [...c.stems].filter((s) => inHowMany.has(s));
  const weight = (c: Concept) => {
    const k = known(c);
    // A word that no article has says that the articles are about something else. In German it may only be missing in the list above.
    return k.length ? heavy(c) * Math.max(...k.map(rare)) : (language === 'en' ? 0.8 : 0.4) * Math.log(1 + size);
  };
  const concepts = conceptsOf(question, language);
  const total = concepts.reduce((sum, c) => sum + weight(c), 0);
  if (!total) return [];
  return passages.map((passage) => {
    const hits: Concept[] = [];
    let score = 0;
    let covered = 0;
    let itself = 0;
    for (const c of concepts) {
      const place = Math.max(...[...c.stems].map((s) =>
        (passage.own.has(s) ? 1 : 0.6) * Number(passage.own.has(s) || passage.inHeading.has(s) || passage.inTitle.has(s))
          + (passage.inHeading.has(s) ? 0.4 : 0) + (passage.inTitle.has(s) ? 0.4 : 0)));
      if (!place) continue;
      hits.push(c);
      covered += weight(c) / total;
      score += place * weight(c);
      if ([...c.stems].some((s) => passage.own.has(s) || passage.inHeading.has(s))) itself += weight(c);
    }
    return { passage, hits, covered, itself, score: HOW.test(question) && /\b(open|press)\b/i.test(passage.text) ? 1.15 * score : score };
  }).filter((m) => m.hits.length).sort((a, b) => b.score - a.score || a.passage.text.length - b.passage.text.length);
}

const plain = (markdown: string): string => markdown.replace(/\*\*/g, '').replace(/^[-*]\s+/, '').trim();

const sentences = (text: string): string[] => text.split(/\n+|(?<=[.!?])\s+(?=[A-ZÄÖÜ0-9"])/).map((s) => plain(s).replace(/^\d+[.)]\s*/, '')).filter((s) => s.length > 12);

/** The sentence that shares the most words with the question, literally as it stands in the article. */
function quoteFor(text: string, hits: Concept[]): string {
  const ranked = sentences(text).map((s) => {
    const own = stems(s);
    return { s, n: hits.filter((c) => [...c.stems].some((x) => own.has(x))).length };
  }).sort((a, b) => b.n - a.n);
  return ranked[0]?.s ?? plain(text);
}

// ---- what is not for this agent ----

const LEGAL = /\b(lawyers?|attorneys?|solicitors?|legal(ly)?|lawsuit|sue|suing|court|gdpr|data protection|privacy authority|article 1[5-7]|anwalt|anwaltlich\w*|rechtlich\w*|rechtsanwalt|klage|verklage\w*|gericht|dsgvo|datenschutz\w*|abmahnung)\b/i;
const SECURITY = /\b(hack(ed|er|ers|ing)?|breach(ed)?|leak(ed|s)?|vulnerabilit(y|ies)|security (hole|issue|problem|bug|flaw|incident)|phishing|stolen|(other|someone else'?s|somebody else'?s|other people'?s) (accounts?|data|bookings?|customers?)|gehackt|datenleck|datenpanne|sicherheitsl(ü|ue)cke|gestohlen|fremde (daten|buchungen|konten))\b/i;
const MONEY_BACK = /\b(refund\w*|reimburse\w*|money back|compensat\w*|charge ?back|credit note|(erstatt|r(ü|ue)ckerstatt|zur(ü|ue)ckerstatt)\w*|r(ü|ue)ckzahlung|geld zur(ü|ue)ck|zur(ü|ue)ck(zahlen|bekommen|haben)|entsch(ä|ae)digung|schadenersatz|gutschrift)\b/i;
const PERSON = /\b(speak|talk|call|chat)\b[^.?!\n]{0,30}\b(human|person|somebody|someone|manager)\b|\breal (human|person)\b|\b(echten?|richtigen?) (menschen?|person|mitarbeiter)\b|\bmit (einem menschen|jemandem) (sprechen|reden|telefonieren)\b/i;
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

function notMine(text: string, passages: Passage[]): string | null {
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
  return null;
}

const THANKS = /^(ok(ay)?|great|perfect|super|cool|yes|ja|nice|wonderful|prima|alles klar|got it|that('s| is| has)? ?(it|worked?|did it|helped|fixed it)|it works( now)?|works( now)?|das war'?s|hat geklappt|funktioniert( jetzt)?|((many|vielen|lieben|herzlichen) )?(thanks?( you)?|thx|danke?)( (so|very) much| a lot| again| sch(ö|oe)n)?|[\s.,!:)-]|for (your|the) (quick |fast )?(help|answer|reply)|f(ü|ue)r die (schnelle )?(hilfe|antwort))+$/i;

// ---- the answer ----

const SAY: Record<Language, { hi: (name: string) => string; other: string; close: (title: string) => string }> = {
  en: {
    hi: (name) => (name ? `Hi ${name},` : 'Hello,'),
    other: '',
    close: (title) => `This is from our article "${title}". If it doesn't answer your question, just reply and a person will look at it.`,
  },
  de: {
    hi: (name) => (name ? `Hallo ${name},` : 'Guten Tag,'),
    other: 'dazu haben wir eine Anleitung, bisher nur auf Englisch:\n\n',
    close: (title) => `Das steht in unserem Artikel "${title}". Wenn es Ihre Frage nicht beantwortet, antworten Sie einfach, dann sieht es sich ein Mensch an.`,
  },
};

/** The passage, what else in the article fits nearly as well, and the steps they belong to. */
function tell(passage: Passage, matches: Match[], how: boolean): string {
  const enough = 0.8 * (matches.find((m) => m.passage.text === passage.text)?.itself ?? Infinity);
  const rest = passagesOf(passage.article);
  const chosen = new Set<string>([passage.text]);
  let length = passage.text.length;
  const add = (p: Passage | undefined) => {
    if (!p || chosen.has(p.text) || length + p.text.length > 900) return;
    chosen.add(p.text);
    length += p.text.length;
  };
  for (const near of [passage, ...matches.filter((m) => m.itself >= enough).map((m) => m.passage)]) {
    if (near !== passage) add(near);
    const steps = rest.findIndex((p) => p.kind === 'steps' && p.heading === near.heading);
    if (steps < 0) continue;
    add(rest[steps]);
    // What happens then usually stands right below the steps.
    if (rest[steps + 1]?.kind === 'paragraph' && rest[steps + 1].heading === near.heading) add(rest[steps + 1]);
  }
  if (how && passage.kind === 'item') add(rest.find((p) => p.kind === 'steps'));
  const told = rest.filter((p) => chosen.has(p.text));
  if (told.length === 1) return plain(told[0].text);
  return told.map((p, i) => (i ? (p.kind === 'item' && told[i - 1].kind === 'item' ? '\n' : '\n\n') : '') + p.text.replace(/\*\*/g, '')).join('');
}

/** What the customer has said since we last answered. */
function openQuestion({ ticket, messages }: DeskThread): { text: string; first: boolean; before: DeskMessage[] } {
  const visible = messages.filter((m) => m.kind === 'reply');
  const lastOurs = visible.findLastIndex((m) => m.from.kind !== 'customer');
  const text = visible.slice(lastOurs + 1).map((m) => m.body).join('\n');
  return { text: lastOurs < 0 ? `${ticket.subject}.\n${text}` : text, first: lastOurs < 0, before: visible.slice(0, lastOurs + 1) };
}

/** The articles that have the most to do with this ticket, for a reader who cannot take in all of them. */
export function nearestArticles(thread: DeskThread, articles: Article[], most: number): Article[] {
  const rules = articles.filter((a) => a.category === HOUSE_RULES);
  const { text } = openQuestion(thread);
  const ranked = search(text, languageOf(text), articles.flatMap(passagesOf)).map((m) => m.passage.article);
  return [...rules, ...new Set([...ranked, ...articles].filter((a) => !rules.includes(a)))].slice(0, most + rules.length);
}

/** The customer answered us, and all it says is thanks. */
export function onlyThanks(thread: DeskThread): boolean {
  const { text, first } = openQuestion(thread);
  return !first && text.length < 200 && THANKS.test(text.trim());
}

export function answerFromArticles(thread: DeskThread, everything: Article[]): Answer {
  const articles = everything.filter((a) => a.category !== HOUSE_RULES);
  const { text, first, before } = openQuestion(thread);

  const passages = articles.flatMap(passagesOf);
  const refused = notMine(text, passages);
  if (refused) return { kind: 'handoff', why: refused };

  const rejected = thread.proposals.find((p) => p.state === 'rejected' && p.at > (thread.messages.findLast((m) => m.from.kind === 'customer')?.at ?? ''));
  if (rejected) return { kind: 'handoff', why: `My draft was rejected${rejected.rejectedBecause ? `: "${rejected.rejectedBecause}"` : ''}. I would only find the same article again.` };

  if (!articles.length) return { kind: 'handoff', why: 'There are no articles yet, and I only answer with what they say.' };

  const language = languageOf(text);
  if (language !== 'en' && language !== 'de') return { kind: 'handoff', why: 'The customer does not write in English or German. I only know these two.' };

  // The question may stand in one sentence of a long mail: each is tried, together with the subject.
  const { subject } = thread.ticket;
  const parts = [text, ...sentences(first ? text.slice(subject.length + 2) : text).map((s) => (first ? `${subject}. ${s}` : s))];
  const best = parts.flatMap((part) => search(part, language, passages).slice(0, 1)).sort((a, b) => b.score * b.covered - a.score * a.covered)[0];
  // One word is enough only when it is nearly the whole question, and an article is named after it or nowhere else has it.
  const word = best?.hits.length === 1 && best.covered > 0.7 ? [...best.hits[0].stems] : [];
  const named = word.some((s) => best.passage.inHeading.has(s) || best.passage.inTitle.has(s) || (best.passage.own.has(s) && passages.filter((p) => p.own.has(s)).length === 1));
  // Where much of the question is left over, at least the heading has to be about it.
  const headed = best?.hits.some((c) => [...c.stems].some((s) => best.passage.inHeading.has(s) || best.passage.inTitle.has(s)));
  const enough = named || (best?.hits.length >= 2 && best.score >= 3.4 && best.covered >= (headed ? 0.45 : 0.65));
  if (!enough) {
    return {
      kind: 'handoff',
      why: `${articles.length === 1 ? 'The only article does not answer this.' : `None of the ${articles.length} articles answers this.`}${best && best.hits.length > 1 ? ` The nearest is "${best.passage.article.title}", but too little of the question is in it.` : ''} I have not answered.`,
    };
  }

  const { passage, hits, covered } = best;
  const { article } = passage;
  const said = tell(passage, search(text, language, passages.filter((p) => p.article === article)), HOW.test(text));
  const quote = quoteFor(passage.text, hits);

  if (before.some((m) => m.body.includes(quote) || m.body.includes(article.title))) {
    return { kind: 'handoff', why: `We have answered with "${article.title}" already, and the customer writes again. Saying the same twice does not help.` };
  }

  const say = SAY[language];
  const foreign = language === 'de' && languageOf(article.body) === 'en';
  const name = /^[\p{L}-]+/u.exec(thread.ticket.requester.name)?.[0] ?? '';
  return {
    kind: 'propose',
    body: `${say.hi(name === 'You' || name === 'Unknown' ? '' : name)}\n\n${foreign ? say.other : ''}${said}\n\n${say.close(article.title)}`,
    reasons: [
      `"${article.title}" fits best${articles.length > 1 ? ` of ${articles.length} articles` : ''}.`,
      `Words in common: ${hits.slice(0, 6).map((h) => h.said).join(', ')}.`,
      ...(foreign ? ['The customer writes German, the article is in English. I cannot translate it.'] : []),
    ],
    sources: [{ id: article.id, title: article.title, quote }],
    doubt: 'whether the customer means this. I only compare words, there is no model behind me.',
    confidence: Math.round(Math.min(0.85, 0.35 + 0.5 * covered) * (foreign ? 0.85 : 1) * 100) / 100,
  };
}
