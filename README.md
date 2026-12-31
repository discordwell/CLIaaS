# CLIaaS

**Command-line native helpdesk platform.** CLIaaS (`cliaas.com`) is an AI-native customer support suite designed so that AI agents — Claude Code, or any MCP client — can read, triage, and act on support tickets as first-class operators, without locking you into proprietary AI features or workflows. Bring your own AI, your own processes, and (if you want) your own infrastructure. We provide the rails.

**Live:** https://cliaas.com · **Repo:** https://github.com/discordwell/CLIaaS · **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)

## Three Surfaces, One Platform

| Surface | What you get |
|---------|--------------|
| **Web app** | Full helpdesk UI — ticket inbox, customers, knowledge base, analytics, automation, WFM, QA, compliance, billing (90+ pages, 380+ API routes) |
| **CLI** (`cliaas`) | The desk in a terminal: inbox, answer, approve drafts one key at a time, watch who does what |
| **MCP server** | 15 tools with which Claude Code clears the queue while people approve; more on request |

## Feature Highlights

- **AI agent pipeline** — auto-triage, draft replies, AI resolution queue with approval workflow, hallucination guard (KB-citation enforcement), per-channel policies, procedures, circuit breaker
- **Omnichannel** — email, chat widget, SMS/WhatsApp/Voice (Twilio), Facebook/Instagram, Twitter/X, Telegram, Slack, MS Teams, mobile SDK
- **10 helpdesk connectors** — Zendesk, Freshdesk, Groove, HelpCrunch, Kayako (modern + classic), Intercom, Help Scout, Zoho Desk, HubSpot: one-shot migration *and* continuous bidirectional sync
- **Engineering & CRM integrations** — Jira Cloud, Linear, Salesforce, HubSpot CRM, plus a user-definable custom objects engine
- **Enterprise-grade** — RBAC (35 permissions, custom roles), SSO (SAML/OIDC + JIT), SCIM, MFA, row-level security, audit trails, GDPR/HIPAA tooling, PII detection & masking, SOC 2 dashboard
- **Automation** — rules, triggers, macros, SLA policies with business-hours math, visual workflow & chatbot builders, plugin marketplace with sandboxed execution
- **Analytics & WFM** — custom report builder, live dashboards (SSE), CSAT/NPS/CES surveys, forecasting, schedule optimization, adherence tracking

## Product Tiers

- **BYOC (free, self-hosted)** — clone the repo, run the `WIZARD/` setup, sync from your existing helpdesk, run the MCP server against your own Postgres. If CLIaaS disappears, nothing breaks.
- **Hosted** — full GUI and premium features on our infrastructure.
- **Hybrid** — hosted source of truth with a local syncing replica; explicit push-upstream with conflict detection. Survives outages.

The MCP server is tier-agnostic: same tools, same interface, different backend. Start BYOC, upgrade to hosted — your AI workflows don't change.

## Stack

- Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS v4
- PostgreSQL via Drizzle ORM (150+ tables, RLS-enforced, pgvector for RAG) — **or no database at all**: every store falls back to JSONL files for demo/BYOC-lite mode
- BullMQ + Redis job queues (optional — graceful inline fallback)
- LLM providers: Anthropic Claude, OpenAI, or any custom endpoint
- Observability: Sentry, Prometheus `/api/metrics`, Pino structured logging

## Local Development

```bash
pnpm install
pnpm dev            # web app on :3000, JSONL demo mode — no DB required
```

With a database (Docker):

```bash
pnpm db:setup       # compose up Postgres+Redis, migrate, seed
```

## CLI and MCP

Try it with a made-up company, no database and no key needed:

```bash
pnpm cliaas demo       # 46 tickets, in ~/.cliaas/data
pnpm cliaas            # the desk at a glance
pnpm cliaas approve    # draft after draft: a approve, e edit, r reject, s skip, q quit
pnpm cliaas --help     # every command
```

For the plain command `cliaas` in every folder:

```bash
pnpm build:cli
npm install -g ./packages/cliaas
```

Every day:

```bash
cliaas inbox                          # what needs somebody
cliaas show 1023                      # one ticket, whole conversation
cliaas reply 1024 "It is under Company details."
cliaas assign 1010 joost
cliaas tag 1042 billing
cliaas solve 1027
cliaas watch                          # live: who does what
```

`--json` gives every one of these answers as data.

### Claude Code clears the queue

```bash
mkdir support && cd support
cliaas init      # writes .mcp.json, the command /clear-queue, and house rules into CLAUDE.md
claude           # allow the server "cliaas", then type /clear-queue
```

Claude Code takes one ticket after the other and writes drafts, with its reasons and the article it used. You see it live in the web inbox or with `cliaas watch`, and approve there or with `cliaas approve` in a second terminal. Nothing reaches a customer before that, unless you say so: `cliaas policy send 0.9` lets it send what it is at least 90 % sure of.

Several sessions can work at once, no ticket is given out twice. [AGENTS.md](AGENTS.md) lists the tools.

### A desk on a server

```bash
export CLIAAS_API_URL=https://cliaas.com
export CLIAAS_API_KEY=cliaas_...
cliaas
```

`cliaas init` with these set writes the address into `.mcp.json`; the key stays in your environment. A key counts as an agent: what it writes waits for approval in the web inbox.

## Quality Checks

```bash
pnpm check          # lint + typecheck + build
pnpm test           # vitest suite
pnpm test:db        # database integration tests (needs Docker Postgres)
pnpm test:qa        # Playwright end-to-end
```

## Repository Layout

```
src/app/        Next.js pages + API routes
src/lib/        Business logic (shared by web, CLI, and MCP)
src/db/         Drizzle schema + SQL migrations
cli/            CLI commands, connectors, LLM providers, RAG, sync engine
cli/mcp/        MCP server
sdk/            Embeddable mobile/web SDK (@cliaas/sdk)
WIZARD/         BYOC guided-setup harness
deploy/         systemd + nginx configs
docs/           Additional documentation
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for the full system design and [AGENTS.md](AGENTS.md) for the tools an agent has.

## Deploy To VPS (`cliaas.com`)

1. Ensure SSH access to your server.
2. Ensure remote host has Node.js 20+ and `pnpm` (or `corepack`) installed.
3. Set deploy vars and run:

```bash
VPS_HOST=cliaas.com VPS_USER=root bash scripts/deploy_vps.sh
```

Optional overrides:

- `REMOTE_DIR` (default `/opt/cliaas`)
- `SERVICE_NAME` (default `cliaas`)
- `APP_PORT` (default `3101`)
- `SKIP_NGINX=1` to skip nginx config step

Deployment installs:

- `deploy/cliaas.service` -> systemd unit
- `deploy/nginx.cliaas.com.conf` -> nginx reverse proxy
