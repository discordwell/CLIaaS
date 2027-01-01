/**
 * JsonlProvider: the older data interface on top of a desk kept in files.
 * Tickets and messages come from the desk (so what happened there shows up),
 * articles, customers and the rest straight from the export folders.
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { Desk } from '../desk/desk';
import { localDesk, type FileStore } from '../desk/file-store';
import { openLocalStore } from '../desk/open';
import { newId } from '../desk/plan';
import { sampleFolder } from '../desk/sample';
import { readJsonlFile } from '../jsonl-store';
import type { Action, DeskMessage, DeskRow, Priority, Status } from '../desk/types';
import type {
  CSATRating, Customer, DataProvider, KBArticle, KBArticleCreateParams, MergeHistoryEntry, Message, MessageCreateParams, Organization,
  ProviderCapabilities, RuleRecord, SurveyConfig, SurveyConfigUpdateParams, SurveyResponse, SurveyResponseCreateParams, SurveyType,
  Ticket, TicketCreateParams, TicketMergeParams, TicketMergeResult, TicketSource, TicketSplitParams, TicketSplitResult,
  TicketUnmergeParams, TicketUpdateParams,
} from './types';

/** Ratings of a desk without a database, in its data folder. */
export const RATINGS_FILE = 'csat.jsonl';

function readFolders<T extends { id?: string }>(dirs: string[], filename: string): T[] {
  const seen = new Set<string>();
  const items: T[] = [];
  for (const dir of dirs) {
    const path = join(dir, filename);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, 'utf-8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const item = JSON.parse(line) as T;
        const key = item.id ?? line;
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(item);
      } catch {
        // Skip malformed lines
      }
    }
  }
  return items;
}

const toTicket = (r: DeskRow): Ticket => ({
  id: r.id, externalId: r.number, source: (r.source ?? 'cliaas') as TicketSource, subject: r.subject, status: r.status, priority: r.priority,
  ...(r.assignee ? { assignee: r.assignee.name } : {}),
  requester: r.requester.email ?? r.requester.name, tags: r.tags, createdAt: r.createdAt, updatedAt: r.updatedAt,
});

const toMessage = (m: DeskMessage): Message => ({
  id: m.id, ticketId: m.ticketId, author: m.from.name, body: m.body, type: m.kind,
  visibility: m.kind === 'note' ? 'internal' : 'public', createdAt: m.at,
});

const needsDatabase = (what: string): never => {
  throw new Error(`${what} needs a database. Set DATABASE_URL.`);
};

export class JsonlProvider implements DataProvider {
  readonly capabilities: ProviderCapabilities = { mode: 'local', supportsWrite: true, supportsSync: false, supportsRag: false };

  private readonly store: FileStore;
  private readonly folders: () => string[];
  /** The desk of this machine, not a sample and not a folder somebody named. */
  private readonly mine: boolean;

  /** A folder, the store of a sample desk, or nothing for the desk of this machine. */
  constructor(from?: string | FileStore) {
    this.mine = !from;
    if (from && typeof from !== 'string') {
      this.store = from;
      this.folders = () => [sampleFolder()];
    } else {
      this.store = openLocalStore(from);
      this.folders = () => localDesk(from).base;
    }
  }

  private async act(ref: string, action: Action): Promise<string | undefined> {
    const done = await new Desk(this.store, { me: { kind: 'person', name: 'You' }, sample: true }).act(ref, action);
    if (!done.ok) throw new Error(done.error);
    return done.message?.id;
  }

  async loadTickets(): Promise<Ticket[]> {
    return (await this.store.rows()).map(toTicket);
  }

  async loadMessages(ticketId?: string): Promise<Message[]> {
    // Reports, quality scores and predictions tell customers from us by comparing the author with the ticket's requester.
    const asked = new Map((await this.store.rows()).map((r) => [r.id, r.requester.email ?? r.requester.name]));
    return (await this.store.messages(ticketId)).map((m) => ({ ...toMessage(m), ...(m.from.kind === 'customer' ? { author: asked.get(m.ticketId) ?? m.from.name } : {}) }));
  }

  async loadKBArticles(): Promise<KBArticle[]> {
    const imported = new Map(readFolders<KBArticle>(this.folders(), 'kb_articles.jsonl').map((a) => [a.id, a]));
    return (await this.store.library()).map(({ id, title, body, category, visibility, updatedAt }) => ({
      ...imported.get(id), id, title, body, visibility, status: visibility === 'draft' ? 'draft' : 'published',
      categoryPath: category ? category.split(' / ') : [], ...(updatedAt ? { updatedAt } : {}),
    }));
  }

  async loadCustomers(): Promise<Customer[]> {
    return readFolders<Customer>(this.folders(), 'customers.jsonl');
  }

  async loadOrganizations(): Promise<Organization[]> {
    return readFolders<Organization>(this.folders(), 'organizations.jsonl');
  }

  async loadRules(): Promise<RuleRecord[]> {
    return this.store.rules();
  }

  async loadCSATRatings(): Promise<CSATRating[]> {
    return this.mine ? readJsonlFile<CSATRating>(RATINGS_FILE) : [];
  }

  async loadSurveyResponses(_type?: SurveyType): Promise<SurveyResponse[]> {
    return [];
  }

  async loadSurveyConfigs(): Promise<SurveyConfig[]> {
    return [];
  }

  async createSurveyResponse(_params: SurveyResponseCreateParams): Promise<{ id: string }> {
    return needsDatabase('A survey');
  }

  async updateSurveyConfig(_params: SurveyConfigUpdateParams): Promise<void> {
    return needsDatabase('A survey');
  }

  async createTicket(params: TicketCreateParams): Promise<{ id: string }> {
    const { ticket } = await this.store.create({
      subject: params.subject, body: params.description || params.subject, priority: params.priority as Priority | undefined, tags: params.tags,
      requester: params.requester?.includes('@') ? { email: params.requester } : { name: params.requester },
    }, { kind: 'person', name: 'You' }, new Date());
    return { id: ticket.id };
  }

  async updateTicket(ticketId: string, params: TicketUpdateParams): Promise<void> {
    await this.act(ticketId, {
      type: 'set', status: params.status as Status | undefined, priority: params.priority as Priority | undefined, addTags: params.addTags, removeTags: params.removeTags,
      ...(params.assignee !== undefined ? { assignee: params.assignee ? { kind: 'person', name: params.assignee } : null } : {}),
    });
  }

  async createMessage(params: MessageCreateParams): Promise<{ id: string }> {
    if (params.authorType === 'customer') {
      const thread = await this.store.receive(params.ticketId, params.body, new Date());
      if (!thread) throw new Error(`There is no ticket ${params.ticketId}.`);
      return { id: thread.messages[thread.messages.length - 1].id };
    }
    const id = await this.act(params.ticketId, params.visibility === 'internal' ? { type: 'note', body: params.body } : { type: 'reply', body: params.body });
    return { id: id! };
  }

  async createKBArticle({ title, body, categoryPath, status, visibility }: KBArticleCreateParams): Promise<{ id: string }> {
    const id = newId();
    await this.store.saveArticle({
      id, title, body, category: categoryPath?.join(' / ') ?? '', updatedAt: new Date().toISOString(),
      visibility: status === 'draft' ? 'draft' : visibility ?? 'public',
    });
    return { id };
  }

  async mergeTickets({ primaryTicketId, mergedTicketIds, mergedBy }: TicketMergeParams): Promise<TicketMergeResult> {
    const done = this.store.merge(primaryTicketId, mergedTicketIds, { kind: 'person', name: mergedBy || process.env.CLIAAS_USER?.trim() || 'You' });
    return {
      primaryTicketId, mergedCount: done.length, movedMessageCount: done.reduce((n, m) => n + m.messageIds.length, 0),
      mergedTags: done.flatMap((m) => m.tags), mergeLogIds: done.map((m) => m.id),
    };
  }

  async splitTicket(_params: TicketSplitParams): Promise<TicketSplitResult> {
    return needsDatabase('Splitting');
  }

  async unmergeTicket({ mergeLogId }: TicketUnmergeParams): Promise<void> {
    this.store.unmerge(mergeLogId);
  }

  async getMergeHistory(ticketId: string): Promise<MergeHistoryEntry[]> {
    return this.store.mergesOf(ticketId).map((m) => (
      { id: m.id, type: 'merge', primaryTicketId: m.into, mergedTicketId: m.from, movedMessageIds: m.messageIds, undone: m.undone, createdAt: m.at }));
  }
}
