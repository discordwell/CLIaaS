/**
 * Canned response store — JSONL-backed in-memory storage.
 * Follows the same pattern as src/lib/campaigns/campaign-store.ts.
 */

import { readJsonlFile, writeJsonlFile } from '../jsonl-store';
import { withRls } from '../store-helpers';

export interface CannedResponse {
  id: string;
  workspaceId?: string;
  createdBy?: string;
  title: string;
  body: string;
  category?: string;
  scope: 'personal' | 'shared';
  shortcut?: string;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

const CANNED_FILE = 'canned-responses.jsonl';

function persist(): void {
  writeJsonlFile(CANNED_FILE, responses);
}

const responses: CannedResponse[] = [];
let loaded = false;

function load(): void {
  if (loaded) return;
  loaded = true;

  responses.push(...readJsonlFile<CannedResponse>(CANNED_FILE));
}

// ---- Public API ----

export async function getCannedResponses(filters?: {
  category?: string;
  scope?: 'personal' | 'shared';
  search?: string;
  createdBy?: string;
}, workspaceId?: string): Promise<CannedResponse[]> {
  if (workspaceId) {
    const result = await withRls(workspaceId, async ({ db, schema }) => {
      const rows = await db.select().from(schema.cannedResponses);
      return rows.map(r => ({
        id: r.id,
        workspaceId: r.workspaceId,
        createdBy: r.createdBy ?? undefined,
        title: r.title,
        body: r.body,
        category: r.category ?? undefined,
        scope: r.scope as 'personal' | 'shared',
        shortcut: r.shortcut ?? undefined,
        usageCount: r.usageCount,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }));
    });
    if (result !== null) {
      let filtered = result;
      if (filters?.category) filtered = filtered.filter(r => r.category === filters.category);
      if (filters?.scope) filtered = filtered.filter(r => r.scope === filters.scope);
      if (filters?.createdBy) filtered = filtered.filter(r => r.scope === 'shared' || r.createdBy === filters.createdBy);
      if (filters?.search) {
        const q = filters.search.toLowerCase();
        filtered = filtered.filter(r => r.title.toLowerCase().includes(q) || r.body.toLowerCase().includes(q));
      }
      return filtered.sort((a, b) => b.usageCount - a.usageCount);
    }
  }
  load();
  let result = [...responses];
  if (filters?.category) {
    result = result.filter(r => r.category === filters.category);
  }
  if (filters?.scope) {
    result = result.filter(r => r.scope === filters.scope);
  }
  if (filters?.createdBy) {
    result = result.filter(r => r.scope === 'shared' || r.createdBy === filters.createdBy);
  }
  if (filters?.search) {
    const q = filters.search.toLowerCase();
    result = result.filter(r =>
      r.title.toLowerCase().includes(q) || r.body.toLowerCase().includes(q),
    );
  }
  return result.sort((a, b) => b.usageCount - a.usageCount);
}

export function getCannedResponse(id: string): CannedResponse | undefined {
  load();
  return responses.find(r => r.id === id);
}

export function createCannedResponse(input: {
  title: string;
  body: string;
  category?: string;
  scope?: 'personal' | 'shared';
  shortcut?: string;
  createdBy?: string;
}): CannedResponse {
  load();
  const now = new Date().toISOString();
  const cr: CannedResponse = {
    id: `canned-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: input.title,
    body: input.body,
    category: input.category,
    scope: input.scope ?? 'personal',
    shortcut: input.shortcut,
    createdBy: input.createdBy,
    usageCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  responses.push(cr);
  persist();
  return cr;
}

export function updateCannedResponse(
  id: string,
  updates: Partial<Pick<CannedResponse, 'title' | 'body' | 'category' | 'scope' | 'shortcut'>>,
): CannedResponse | null {
  load();
  const idx = responses.findIndex(r => r.id === id);
  if (idx === -1) return null;
  responses[idx] = {
    ...responses[idx],
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  persist();
  return responses[idx];
}

export function deleteCannedResponse(id: string): boolean {
  load();
  const idx = responses.findIndex(r => r.id === id);
  if (idx === -1) return false;
  responses.splice(idx, 1);
  persist();
  return true;
}

export function incrementCannedUsage(id: string): void {
  load();
  const cr = responses.find(r => r.id === id);
  if (cr) {
    cr.usageCount++;
    cr.updatedAt = new Date().toISOString();
    persist();
  }
}
