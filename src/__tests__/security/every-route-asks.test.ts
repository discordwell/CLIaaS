/**
 * Every API route asks who is there, or stands here with the reason why not. And
 * whoever may only read does not change anything: a route that writes asks for
 * more than a right to view. What the routes then really do is tried in
 * db-integration/two-companies.test.ts.
 */

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', 'app', 'api');
const GUARD = /\b(requirePerm|requirePerson|withDesk|withImporter|withPortal|decide|requireSCIMAuth|getSession|getPortalEmail|byKey|validateSession|requireSDKAuth)\(/;

/** Reached without an account, each with a check of its own or with nothing to protect. */
const OPEN: Record<string, RegExp[]> = {
  'the way in': [/^auth\/(signin|signup|signout|link|forgot)$/, /^auth\/google\//, /^auth\/sso\/(oidc|saml)\//, /^auth\/mfa\/verify$/, /^portal\/auth\/(verify|signout)$/],
  'another service calls, with a signature or a secret': [/^channels\/.*(webhook|inbound|status|events|commands|interact|messages|callback)$/, /^connectors\/\[name\]\/webhook$/, /^webhooks\/(jira|linear)$/, /^(stripe|zendesk)\/webhook$/, /^email\//],
  'whoever has the link': [/^(dashboards|reports)\/share\/\[token\]$/, /^surveys$/],
  'says nothing about any desk': [/^(docs|health|metrics|setup)$/, /^chat\/widget(-standalone)?\.js$/, /^marketplace(\/\[pluginId\](\/reviews)?)?$/, /^sdk\/init$/],
};

/** They look something up with a body, or change what belongs to one person alone. */
const READS_BY_POST = [
  /^notifications\//, /^presence(\/batch)?$/, /^push$/, /^tickets\/\[id\]\/presence$/, /^(chat|kb)\/suggest-articles$/,
  /^reports\/\[id\]\/(drill|execute)$/, /^rules\/try$/, /^segments\/(evaluate|preview)$/, /^sla\/check$/, /^views\/preview-count$/,
  /^desk\/tickets\/\[ref\]\/customer$/, // only the sample desk does something there
];

const handlers = (readdirSync(ROOT, { recursive: true }) as string[]).filter((f) => f.endsWith('route.ts')).sort().flatMap((file) => {
  const source = readFileSync(join(ROOT, file), 'utf-8');
  const starts = [...source.matchAll(/^export (?:async function|const|function) (GET|POST|PUT|PATCH|DELETE)\b/gm)];
  return starts.map((start, i) => ({
    path: file.replace(/\/?route\.ts$/, ''), method: start[1], body: source.slice(start.index, starts[i + 1]?.index),
  }));
});

it('there are routes to look at', () => expect(handlers.length).toBeGreaterThan(500));

it('each asks who is there', () => {
  const open = Object.values(OPEN).flat();
  expect(handlers.filter((h) => !GUARD.test(h.body) && !open.some((o) => o.test(h.path))).map((h) => `${h.method} ${h.path}`)).toEqual([]);
});

it('each waits for the answer: a refusal is handed back', () => {
  const ignored = handlers.filter((h) => [...h.body.matchAll(/const (\w+) = await (?:requirePerm|requirePerson|requireAuth)\(/g)].some(([, name]) => !new RegExp(`['"]error['"] in ${name}\\b`).test(h.body)));
  expect(ignored.map((h) => `${h.method} ${h.path}`)).toEqual([]);
});

it('none that writes is content with a right to view', () => {
  const writes = handlers.filter((h) => h.method !== 'GET' && /(?:requirePerm|withDesk)\(\w+, '[a-z]+:view'/.test(h.body) && !READS_BY_POST.some((r) => r.test(h.path)));
  expect(writes.map((h) => `${h.method} ${h.path}`)).toEqual([]);
});
