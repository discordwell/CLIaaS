/** Writing an article: the same for the pages, /api/desk/articles and the older /api/kb. */

import { newId } from './plan';
import type { Desk } from './desk';
import { HOUSE_RULES, type Article } from './types';

/** Agents answer by the house rules: what comes with an API key must not write its own. */
export const ONLY_ADMINS = 'Only an admin changes the house rules.';

export type ArticleInput = Partial<Pick<Article, 'title' | 'body' | 'category' | 'visibility'>>;

/** Without an id a new one. Says what is wrong instead of an article when it cannot be saved. */
export async function writeArticle(desk: Desk, input: ArticleInput, { id, mayRule }: { id?: string; /** May change the house rules: whoever may say what agents do. */ mayRule: boolean }): Promise<Article | string | null> {
  const known = id ? (await desk.store.library()).find((a) => a.id === id) : undefined;
  if (id && !known) return null;
  const article: Article = {
    id: id ?? newId(),
    title: (input.title ?? known?.title ?? '').trim(),
    body: (input.body ?? known?.body ?? '').trim(),
    category: (input.category ?? known?.category ?? '').split('/').map((part) => part.trim()).filter(Boolean).join(' / '),
    visibility: input.visibility ?? known?.visibility ?? 'public',
    updatedAt: new Date().toISOString(),
  };
  if (!mayRule && [known?.category, article.category].includes(HOUSE_RULES)) return ONLY_ADMINS;
  if (!article.title) return 'The article needs a title.';
  if (!article.body) return 'The article is empty.';
  if (article.body.length > 200_000) return 'The article is too long.';
  if (!['public', 'internal', 'draft'].includes(article.visibility!)) return 'Visibility is public, internal or draft.';
  await desk.store.saveArticle(article);
  return article;
}
