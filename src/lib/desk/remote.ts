/** A desk on a server (cliaas.com or your own), reached over /api/desk with an API key. */

import type { Desk } from './desk';
import { liveClaim } from './plan';
import type { Stats } from './stats';
import type { Action, ActResult, Actor, Article, Changes, DeskRow, DeskThread, NewTicket, Policy } from './types';

/** What a program needs of a desk, wherever the desk is. */
export type DeskClient = Pick<Desk,
  'me' | 'rows' | 'thread' | 'search' | 'articles' | 'policy' | 'setPolicy' | 'changes' | 'people' | 'create' | 'act' | 'stats'>;

export class RemoteDesk implements DeskClient {
  private list = new Map<string, DeskRow>();
  private cursor: string | null = null;
  private team: Actor[] = [];

  constructor(private readonly url: string, private readonly key: string, readonly me: Actor) {}

  private async call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch(`${this.url.replace(/\/+$/, '')}/api/desk${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.key}`,
        'x-cliaas-agent': encodeURIComponent(this.me.name),
        ...(this.me.id ? { 'x-cliaas-session': this.me.id } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }).catch((err: Error) => {
      throw new Error(`${this.url} cannot be reached (${(err.cause as Error | undefined)?.message ?? err.message}).`);
    });
    const text = await response.text();
    let answer: { ok?: boolean; error?: string } | undefined;
    try { answer = JSON.parse(text); } catch { /* not ours */ }
    // A refused step is an answer, not a failure: the caller shows what the desk says.
    if (answer && (response.ok || (answer.ok === false && [400, 404, 409].includes(response.status)))) return answer as T;
    if (response.status === 401) throw new Error(`${this.url} does not accept this API key. Make a new one in the web app and set CLIAAS_API_KEY.`);
    if (response.status === 429) throw new Error(`${this.url} asks to slow down. Try again in a minute.`);
    throw new Error(`${this.url} answered ${response.status}: ${answer?.error ?? 'that is no CLIaaS desk'}`);
  }

  private async load(): Promise<void> {
    const all = await this.call<{ people: Actor[]; rows: DeskRow[]; cursor: string }>('');
    this.team = all.people;
    this.list = new Map(all.rows.map((r) => [r.id, r]));
    this.cursor = all.cursor;
  }

  /** The whole list travels once, afterwards only what changed. */
  async rows(): Promise<DeskRow[]> {
    if (!this.cursor) await this.load();
    else {
      const news = await this.changes(this.cursor);
      if (news.reset) await this.load();
      else {
        for (const row of news.rows) this.list.set(row.id, row);
        for (const id of news.gone ?? []) this.list.delete(id);
      }
      this.cursor = news.reset ? this.cursor : news.cursor;
    }
    const now = new Date();
    return [...this.list.values()].map((r) => ({ ...r, claim: liveClaim(r.claim, now) }));
  }

  async thread(ref: string): Promise<DeskThread | null> {
    const answer = await this.call<DeskThread & { ok?: boolean }>(`/tickets/${encodeURIComponent(ref.trim().replace(/^#/, ''))}`);
    return answer.ok === false ? null : answer;
  }

  act(ref: string, action: Action): Promise<ActResult> {
    return this.call(`/tickets/${encodeURIComponent(ref.trim().replace(/^#/, ''))}`, 'POST', action);
  }

  async create(input: NewTicket): Promise<DeskThread> {
    const answer = await this.call<DeskThread & { ok: boolean; error?: string }>('/tickets', 'POST', input);
    if (!answer.ok) throw new Error(answer.error);
    return answer;
  }

  async search(query: string): Promise<DeskRow[]> {
    return (await this.call<{ rows: DeskRow[] }>(`/search?q=${encodeURIComponent(query)}`)).rows;
  }

  async articles(): Promise<Article[]> {
    return (await this.call<{ articles: Article[] }>('/articles')).articles;
  }

  async people(): Promise<Actor[]> {
    if (!this.cursor) await this.load();
    return this.team;
  }

  stats(days: number, timeZone: string): Promise<Stats> {
    return this.call(`/stats?days=${days}&tz=${encodeURIComponent(timeZone)}`);
  }

  policy(): Promise<Policy> {
    return this.call('/policy');
  }

  async setPolicy(policy: Policy): Promise<void> {
    await this.call('/policy', 'PUT', policy);
  }

  changes(cursor: string | null): Promise<Changes> {
    return this.call(`/changes${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
  }
}
