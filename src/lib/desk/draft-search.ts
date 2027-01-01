/** Finds the passage of an article that answers a question, and says how sure that is. */

import type { Article } from './types';
import { languageOf, mentionsIn, NOT_IN_A_DATE, stem, words, type Mention } from './draft-words';

export interface Passage {
  article: Article;
  heading: string;
  text: string;
  kind: 'steps' | 'item' | 'paragraph';
  /** Where a word stands: in the passage, above it, beside it under the same heading, in the title. */
  own: Set<string>;
  inHeading: Set<string>;
  beside: Set<string>;
  inTitle: Set<string>;
}

/** A question of the mail with what the customer says around it. */
export interface Ask {
  /** The question itself, literally. */
  said: string;
  /** With the sentences it points to. */
  text: string;
  /** What else the mail tells, without its other questions. */
  around: string;
  /** What of it has to fit, too: not the question before, which has an answer of its own. */
  story: string;
  /** What was said before in this conversation. */
  before: string;
  /** False when the mail only tells something. */
  question: boolean;
}

/** A piece of an article under one heading, and what of it answers the question. */
export interface Match {
  article: Article;
  heading: string;
  /** The passages to answer with, in the order of the article. */
  told: Passage[];
  score: number;
  signs: Signs;
}

/** What speaks for and against a match; `surenessOf` makes a number of it. */
export interface Signs {
  /** How much of the question the section speaks of, 0 to 1. */
  covered: number;
  /** How far the next best section is behind, 0 to 1. */
  ahead: number;
  /** Wishes named in the question and in no article. */
  missing: string[];
  /** Names in the question that no article has: another product, or a person. */
  strange: number;
}

const NUMBER_OF_MONEY = /(?:€|\$|£|\b(?:eur|usd|gbp|chf)\b|%)/i;
const LENGTH_OF_TIME = /\b(\d+|one|two|few|same|next|every)\b[^.]{0,20}\b(minutes?|hours?|days?|weeks?|months?|years?)\b|\b\d{1,2}:\d{2}\b|\bat once\b/i;

const keysOf = (text: string, language: string): Set<string> =>
  new Set(mentionsIn(text, language).flatMap((m) => [...m.things, ...(m.root ? [`=${m.root}`] : [])]));

export function passagesOf(article: Article): Passage[] {
  const language = languageOf(article.body);
  const inTitle = keysOf(article.title, language);
  const found: Array<Pick<Passage, 'heading' | 'text' | 'kind'>> = [];
  let heading = '';
  const add = (text: string, kind: Passage['kind'], under = heading) => found.push({ heading: under, text: text.trim(), kind });
  for (const block of article.body.split(/\n\s*\n/)) {
    const text = block.trim();
    const title = /^(?:#{1,6}\s+(.+)|\*\*([^*]+)\*\*)$/.exec(text);
    if (!text) continue;
    if (title) heading = (title[1] ?? title[2]).replace(/[.:]$/, '');
    else if (/^\d+[.)]\s/.test(text)) add(text, 'steps');
    else if (/^[-*]\s/.test(text)) for (const item of text.split(/\n(?=[-*]\s)/)) add(item, 'item');
    else add(text, 'paragraph', /^\*\*([^*]+?)[.:]?\*\*\s/.exec(text)?.[1] ?? heading);
  }
  const keys = found.map((p) => keysOf(p.text, language));
  return found.map((p, i) => ({
    // What stands before the first heading is what the title says.
    ...p, article, inTitle, own: keys[i], inHeading: p.heading ? keysOf(p.heading, language) : inTitle,
    beside: new Set(found.flatMap((other, k) => (k !== i && other.heading === p.heading ? [...keys[k]] : []))),
  }));
}

export const plain = (markdown: string): string => markdown.replace(/\*\*/g, '').replace(/^(?:[-*]|\d+[.)])\s+/gm, '').trim();

const SENTENCE_ENDS = new RegExp(`\\n+|(?<=[.!?])\\s+${NOT_IN_A_DATE}(?=[A-ZÄÖÜ0-9"])`);
export const sentencesOf = (text: string): string[] =>
  plain(text).split(SENTENCE_ENDS).map((s) => s.trim()).filter((s) => s.length > 12);

/** How much of a passage was in our answers before, 0 to 1. People put it in other words, so most words of a sentence are enough. */
export function saidAlready(text: string, before: string): number {
  const old = new Set(words(before).map(stem));
  const all = sentencesOf(text);
  return all.filter((s) => {
    const own = words(s).map(stem).filter((w) => w.length > 2);
    return own.filter((w) => old.has(w)).length >= 0.8 * own.length;
  }).length / Math.max(1, all.length);
}

const keysOfMention = (m: Mention): string[] => [...m.things, ...(m.root ? [`=${m.root}`] : [])];

/** Found by trying values on practice tickets, not on those the result was measured with. */
export const WEIGHTS = {
  own: 1, heading: 0.6, title: 0.36, beside: 0.8,
  /** A word that is in the passage and above it, too. */
  alsoHeading: 0.4, alsoTitle: 0.52,
  /** What stands around the question, and what was said before it. */
  around: 0.38, before: 0.48,
  /** The best passage against the whole section. */
  passage: 0.6, samePage: 4, asked: 0.25, common: 0.38, unknown: 0.45, otherName: 0.76,
};

function placeOf(m: Mention, p: Passage): number {
  const W = WEIGHTS;
  const has = (keys: Set<string>) => (m.root && keys.has(`=${m.root}`) ? 1 : m.things.some((t) => keys.has(t)) ? W.otherName : 0);
  const [own, heading, title] = [has(p.own), has(p.inHeading), has(p.inTitle)];
  const best = Math.max(own * W.own, heading * W.heading, title * W.title, has(p.beside) * W.beside);
  return best + (own && heading ? W.alsoHeading : 0) + ((own || heading) && title ? W.alsoTitle : 0);
}

export function searcher(passages: Passage[]) {
  const inHowMany = new Map<string, number>();
  for (const p of passages) for (const key of new Set([...p.own, ...p.inHeading])) inHowMany.set(key, (inHowMany.get(key) ?? 0) + 1);
  const named = new Set(passages.flatMap((p) => [...p.inTitle]));
  // In a small help center a word is no less telling than in a big one.
  const size = Math.max(passages.length, 100);
  const known = (m: Mention) => keysOfMention(m).filter((k) => inHowMany.has(k) || named.has(k));
  const weight = (m: Mention): number => {
    const keys = known(m);
    const rare = keys.length ? Math.min(...keys.map((k) => Math.log(1 + size / (1 + (inHowMany.get(k) ?? 0))))) : Math.log(1 + size);
    // A thing with a name here that no article has says that they are about something else; any other word may only be part of the story.
    return rare * (m.common ? WEIGHTS.common : keys.length || m.things.length ? 1 : WEIGHTS.unknown);
  };
  const unique = (mentions: Mention[], not: Mention[] = []): Mention[] => {
    const seen = new Set(not.flatMap(keysOfMention));
    return mentions.filter((m) => {
      const keys = keysOfMention(m);
      if (keys.every((k) => seen.has(k)) || (m.day && !known(m).length)) return false;
      for (const k of keys) seen.add(k);
      return true;
    });
  };

  const sections = [...Map.groupBy(passages, (p) => `${p.article.id} ${p.heading}`).values()];

  return (ask: Ask, language: string): Match[] => {
    const asked = unique(mentionsIn(ask.text, language));
    const around = unique(mentionsIn(ask.around, language), asked);
    const before = unique(mentionsIn(ask.before, language), [...asked, ...around]);
    const all = [...asked.map((m) => ({ m, w: weight(m) })), ...around.map((m) => ({ m, w: WEIGHTS.around * weight(m) })), ...before.map((m) => ({ m, w: WEIGHTS.before * weight(m) }))];
    const total = asked.reduce((sum, m) => sum + weight(m), 0);
    const missing = asked.filter((m) => m.wish && !known(m).length).map((m) => m.said);
    const strange = language === 'en' ? asked.filter((m) => !m.things.length && !known(m).length && new RegExp(`[a-z,] ${m.said.charAt(0).toUpperCase()}${m.said.slice(1)}\\b`).test(ask.said)).length : 0;
    const fits = [
      { asked: /\b(cost|costs|price|how much|charged?|fee|expensive|kostet|kosten|preis|wie ?viel|teuer|zahle)\b/i, told: NUMBER_OF_MONEY, worth: 1.25 },
      { asked: /\b(when|how (long|soon|quickly|often)|until|wann|wie (lange|schnell|oft)|bis)\b/i, told: LENGTH_OF_TIME, worth: 1.15 },
      { asked: /\b(how (do|can|would|to)|where|can (i|we)|wie (kann|k(ö|oe)nnen|mache?n?|lege?n?|bekomme?n?|geht)|wo)\b/i, told: /\b(open|press|choose|enter|under settings)\b/i, worth: 1.15 },
    ].filter((f) => f.asked.test(ask.text));
    const old = new Map(passages.map((p) => [p, ask.before ? saidAlready(p.text, ask.before) : 0]));
    const spokenOf = new Set(passages.filter((p) => old.get(p)! >= 0.3).map((p) => p.article.id));

    const found = sections.map((section) => {
      const scored = section.map((p) => {
        const own = all.reduce((sum, { m, w }) => sum + w * placeOf(m, p), 0);
        return { p, old: old.get(p)! >= 0.5, score: fits.reduce((s, f) => (f.told.test(p.text) ? s * f.worth : s), own) };
      });
      const best = Math.max(0, ...scored.filter((x) => !x.old).map((x) => x.score));
      const places = asked.map((m) => ({ m, place: Math.max(...section.map((p) => (placeOf(m, p) > WEIGHTS.title ? Math.min(1, placeOf(m, p)) : placeOf(m, p)))) }));
      const hits = places.filter((x) => x.place);
      const together = all.reduce((sum, { m, w }) => sum + w * Math.max(...section.map((p) => placeOf(m, p))), 0);
      const covered = total ? hits.reduce((sum, { m, place }) => sum + weight(m) * place, 0) / total : 0;
      return {
        article: section[0].article, heading: section[0].heading, told: tell(scored, best),
        // What only fits the talk before is not what is asked now.
        score: best ? (1 - WEIGHTS.asked + WEIGHTS.asked * covered) * (WEIGHTS.passage * best + (1 - WEIGHTS.passage) * together) * (hits.length && spokenOf.has(section[0].article.id) ? WEIGHTS.samePage : 1) : 0,
        signs: {
          covered,
          ahead: 0,
          missing, strange,
        },
      };
    }).filter((m) => m.score > 0).sort((a, b) => b.score - a.score);
    // "Only the owner can do this" is no answer yet.
    const [first, second] = found;
    if (second && first.article === second.article && lengthOf(first.told) < SHORT) first.told = passages.filter((p) => first.told.includes(p) || second.told.includes(p));
    // In a young help centre often nothing else fits at all. That says something only where this one has all that was asked.
    const aheadOf = (m: Match) => (found[1] ? 1 - found[1].score / m.score : m.signs.covered > 0.8 ? 1 : 0);
    return found.map((m, i) => ({ ...m, signs: { ...m.signs, ahead: i ? 0 : aheadOf(m) } }));
  };
}

/** In the order of `evidence`. */
export const EVIDENCE = ['covered', 'ahead', 'strange', 'pointing', 'asks nothing', 'later', 'agrees', 'all covered'];

/** `whole`: what the mail as a whole would lead to, the best first. */
export function evidence({ signs, article, heading }: Match, ask: Ask, whole: Match[]): number[] {
  return [
    signs.covered, Math.min(0.5, signs.ahead) * 2, Math.min(1, signs.strange),
    Number(ask.text !== ask.said), Number(!ask.question), Number(!!ask.before),
    whole[0]?.article === article ? 1 : whole[1]?.article === article ? 0.5 : 0,
    whole.find((m) => m.article === article && m.heading === heading)?.signs.covered ?? 0,
  ];
}

const LONGEST = 650;
const SHORT = 220;

const lengthOf = (told: Passage[]): number => told.reduce((sum, p) => sum + p.text.length, 0);

/** A short section as a whole, of a long one what fits best, with the steps. */
function tell(scored: Array<{ p: Passage; old: boolean; score: number }>, best: number): Passage[] {
  // A list with holes would be wrong, so its items come again.
  const fresh = scored.filter((x) => x.score > 0 && (!x.old || x.p.kind === 'item'));
  const length = (list: typeof scored) => lengthOf(list.map((x) => x.p));
  if (length(fresh) <= LONGEST && fresh.length <= 4) return fresh.map((x) => x.p);
  const chosen: typeof scored = [];
  for (const x of [...fresh].sort((a, b) => b.score - a.score)) {
    const wanted = x.score >= 0.75 * best || (x.p.kind === 'steps' && x.score >= 0.4 * best);
    if (wanted && (!chosen.length || length([...chosen, x]) <= LONGEST)) chosen.push(x);
  }
  return fresh.filter((x) => chosen.includes(x)).map((x) => x.p);
}

export { stem, words };
