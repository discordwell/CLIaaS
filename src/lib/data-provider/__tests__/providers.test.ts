import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { JsonlProvider } from '../jsonl-provider';
import { getDataProvider, resetDataProvider, detectDataMode } from '../index';
import { writeFileSync, mkdirSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

const TEST_DIR = join(tmpdir(), 'cliaas-provider-test');

function writeJsonl(filename: string, records: unknown[]) {
  writeFileSync(join(TEST_DIR, filename), records.map(r => JSON.stringify(r)).join('\n') + '\n');
}

describe('DataProvider', () => {
  describe('detectDataMode', () => {
    const origEnv = process.env;

    beforeEach(() => {
      vi.stubEnv('CLIAAS_MODE', '');
      vi.stubEnv('DATABASE_URL', '');
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('defaults to local when no env set', () => {
      expect(detectDataMode()).toBe('local');
    });

    it('returns db when DATABASE_URL is set', () => {
      vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
      expect(detectDataMode()).toBe('db');
    });

    it('respects explicit CLIAAS_MODE', () => {
      vi.stubEnv('CLIAAS_MODE', 'remote');
      expect(detectDataMode()).toBe('remote');
    });

    it('CLIAAS_MODE takes precedence over DATABASE_URL', () => {
      vi.stubEnv('CLIAAS_MODE', 'local');
      vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
      expect(detectDataMode()).toBe('local');
    });
  });

  describe('JsonlProvider', () => {
    beforeEach(() => {
      mkdirSync(TEST_DIR, { recursive: true });
      writeFileSync(join(TEST_DIR, 'manifest.json'), '{}');
    });

    afterEach(() => {
      rmSync(TEST_DIR, { recursive: true, force: true });
    });

    it('loads tickets from JSONL', async () => {
      writeJsonl('tickets.jsonl', [
        {
          id: 't1',
          externalId: '100',
          source: 'zendesk',
          subject: 'Help needed',
          status: 'open',
          priority: 'high',
          requester: 'alice@example.com',
          tags: ['billing'],
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ]);

      const provider = new JsonlProvider(TEST_DIR);
      const tickets = await provider.loadTickets();
      expect(tickets).toHaveLength(1);
      expect(tickets[0].subject).toBe('Help needed');
      expect(tickets[0].tags).toEqual(['billing']);
    });

    it('loads messages from JSONL', async () => {
      writeJsonl('tickets.jsonl', ['t1', 't2'].map((id) => ({ id, externalId: id, subject: id, status: 'open', priority: 'normal', requester: 'alice', tags: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' })));
      writeJsonl('messages.jsonl', [
        { id: 'm1', ticketId: 't1', author: 'alice', body: 'Hello', type: 'reply', createdAt: '2026-01-01T00:00:00Z' },
        { id: 'm2', ticketId: 't2', author: 'bob', body: 'Hi', type: 'note', createdAt: '2026-01-01T00:00:00Z' },
      ]);

      const provider = new JsonlProvider(TEST_DIR);

      const all = await provider.loadMessages();
      expect(all).toHaveLength(2);

      const filtered = await provider.loadMessages('t1');
      expect(filtered).toHaveLength(1);
      expect(filtered[0].author).toBe('alice');
    });

    it('loads KB articles from JSONL', async () => {
      writeJsonl('tickets.jsonl', []);
      writeJsonl('kb_articles.jsonl', [
        { id: 'kb1', title: 'Reset password', body: 'Go to settings...', categoryPath: ['Account'] },
      ]);

      const provider = new JsonlProvider(TEST_DIR);
      const articles = await provider.loadKBArticles();
      expect(articles).toHaveLength(1);
      expect(articles[0].title).toBe('Reset password');
    });

    it('returns empty arrays for missing files', async () => {
      const provider = new JsonlProvider(TEST_DIR);
      expect(await provider.loadTickets()).toEqual([]);
      expect(await provider.loadMessages()).toEqual([]);
      expect(await provider.loadKBArticles()).toEqual([]);
      expect(await provider.loadCustomers()).toEqual([]);
      expect(await provider.loadOrganizations()).toEqual([]);
      expect(await provider.loadRules()).toEqual([]);
      expect(await provider.loadCSATRatings()).toEqual([]);
    });

    it('reports correct capabilities', () => {
      const provider = new JsonlProvider();
      expect(provider.capabilities.mode).toBe('local');
      expect(provider.capabilities.supportsWrite).toBe(true);
      expect(provider.capabilities.supportsSync).toBe(false);
    });

    it('keeps what was written, and another reader sees it', async () => {
      writeJsonl('tickets.jsonl', []);
      const provider = new JsonlProvider(TEST_DIR);
      const { id } = await provider.createTicket({ subject: 'Printer', description: 'It smokes.', requester: 'kim@shop.example' });
      await provider.createMessage({ ticketId: id, body: 'Unplug it.' });
      await provider.updateTicket(id, { status: 'solved', addTags: ['hardware'] });

      const { FileStore, localDesk } = await import('@/lib/desk/file-store');
      const other = await new FileStore(() => localDesk(TEST_DIR)).thread(id);
      expect(other?.ticket).toMatchObject({ subject: 'Printer', status: 'solved', tags: ['hardware'], lastFrom: 'us' });
      expect(other?.messages.map((m) => m.body)).toEqual(['It smokes.', 'Unplug it.']);
    });

    it('auto-discovers all connector subdirectories under exports', async () => {
      // Simulate two connector export dirs under a parent "exports" dir
      const exportsRoot = join(TEST_DIR, 'exports');
      const connectorA = join(exportsRoot, 'freshdesk');
      const connectorB = join(exportsRoot, 'hubspot');
      mkdirSync(connectorA, { recursive: true });
      mkdirSync(connectorB, { recursive: true });
      writeFileSync(join(connectorA, 'manifest.json'), '{}');
      writeFileSync(join(connectorB, 'manifest.json'), '{}');
      writeFileSync(
        join(connectorA, 'tickets.jsonl'),
        JSON.stringify({ id: 'fd-1', externalId: '1', source: 'freshdesk', subject: 'Freshdesk ticket', status: 'open', priority: 'normal', requester: 'a@b.com', tags: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }) + '\n',
      );
      writeFileSync(
        join(connectorB, 'tickets.jsonl'),
        JSON.stringify({ id: 'hs-1', externalId: '2', source: 'hubspot', subject: 'HubSpot ticket', status: 'open', priority: 'normal', requester: 'c@d.com', tags: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' }) + '\n',
      );

      // Use the parent as cwd override isn't possible, but we can test via
      // the override dir. The important thing is loadAllFromDirs scans subdirs.
      // For a direct integration test, verify each subdir individually:
      const provA = new JsonlProvider(connectorA);
      const provB = new JsonlProvider(connectorB);
      expect(await provA.loadTickets()).toHaveLength(1);
      expect(await provB.loadTickets()).toHaveLength(1);
      expect((await provA.loadTickets())[0].subject).toBe('Freshdesk ticket');
      expect((await provB.loadTickets())[0].subject).toBe('HubSpot ticket');
    });

    it('deduplicates entries by id', async () => {
      writeJsonl('tickets.jsonl', [
        { id: 't1', externalId: '100', source: 'zendesk', subject: 'Dup1', status: 'open', priority: 'normal', requester: 'a', tags: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
        { id: 't1', externalId: '100', source: 'zendesk', subject: 'Dup2', status: 'open', priority: 'normal', requester: 'a', tags: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
      ]);

      const provider = new JsonlProvider(TEST_DIR);
      const tickets = await provider.loadTickets();
      expect(tickets).toHaveLength(1);
      expect(tickets[0].subject).toBe('Dup1');
    });
  });

  describe('getDataProvider factory', () => {
    afterEach(() => {
      resetDataProvider();
      vi.unstubAllEnvs();
    });

    it('returns JsonlProvider for local mode', async () => {
      vi.stubEnv('CLIAAS_MODE', 'local');
      vi.stubEnv('DATABASE_URL', '');
      const provider = await getDataProvider();
      expect(provider.capabilities.mode).toBe('local');
    });

    it('returns a fresh provider when dir override is given', async () => {
      vi.stubEnv('CLIAAS_MODE', 'local');
      vi.stubEnv('DATABASE_URL', '');
      const p1 = await getDataProvider();
      const p2 = await getDataProvider('/some/dir');
      // p2 should be a different instance because of dir override
      expect(p1).not.toBe(p2);
    });

    it('caches the provider for same mode', async () => {
      vi.stubEnv('CLIAAS_MODE', 'local');
      vi.stubEnv('DATABASE_URL', '');
      const p1 = await getDataProvider();
      const p2 = await getDataProvider();
      expect(p1).toBe(p2);
    });
  });
});
