# CLIaaS

**A helpdesk where people and agents answer customers together.** Claude Code, or any other MCP client, takes a ticket, reads everything about it and writes a draft with its reasons. A person approves it with one key. In the browser, in the terminal, or both at once.

**Live:** https://cliaas.com · **Repo:** https://github.com/discordwell/CLIaaS · **Architecture:** [ARCHITECTURE.md](ARCHITECTURE.md)

![The inbox: a customer's question, the agent's draft and why it thinks so](docs/inbox.png)

## See it in a minute

```bash
pnpm install
pnpm dev            # http://localhost:3000, press "Try it"
```

No database, no key, no account. "Try it" opens the desk of an invented company with 46 tickets. Nothing is sent.

Your own tickets: open `/import` and drop the export of Zendesk, Freshdesk, Intercom, Help Scout, Gorgias or Front, or a CSV or Excel file. You see what comes in and what is wrong with it before anything is written, and can take it out again.

## What there is

| | |
|---|---|
| **Inbox** | Every ticket on one screen, sorted by who waits too long. Everything by key (`?` shows them), 10,000 tickets without a wait, live when others or agents work |
| **Drafts** | What the agent wants to send, why, from which article, how sure it is. Approve, edit, reject, or let it send by itself above a limit you set |
| **Customers, articles, automation, reports** | Who asks, what the answers rest on, rules and ready answers, numbers counted from the desk |
| **Command line** | The same desk in the terminal |
| **MCP server** | 15 tools with which an agent clears the queue |
| **Your mailbox** | Enter support@yourfirm.com and its password: mails become tickets, answers go out from there |
| **Import and sync** | Files of every common helpdesk; ten connectors keep a desk in step with Zendesk, Freshdesk, Groove, HelpCrunch, Kayako, Kayako Classic, Intercom, Help Scout, Zoho Desk or HubSpot |
| **Customer portal** | Customers write, follow their ticket, read the articles |

More exists in the code and is switched off until it is finished: campaigns, chat, workflows, shift planning, quality reviews, compliance, single sign-on and others. [docs/pages.md](docs/pages.md) says for each page how far it is. `CLIAAS_UNFINISHED=1` shows them all.

## Where it runs

- **Your own machine or server (BYOC, free).** Plain files in `~/.cliaas/data`, or Postgres when you set `DATABASE_URL`. If CLIaaS disappears, nothing breaks.
- **Hosted** on cliaas.com. The command line and your agents connect with an API key.
- **Hybrid:** a local copy of a hosted desk that pushes back when you say so.

Agents use the same tools in every case.

With a database (Docker):

```bash
pnpm db:setup       # starts Postgres and Redis, creates the tables, loads the invented company
pnpm dev
```

A model for drafts inside the web app is optional: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or an endpoint of your own (see `.env.example`). Without one, drafts come from your articles.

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
cliaas assign 1010 priya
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

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4. Postgres through Drizzle, or no database at all. BullMQ with Redis for background work, inline without it. Sentry, Prometheus (`/api/metrics`) and Pino for watching it.

## Repository Layout

```
src/app/        Next.js pages + API routes
src/lib/desk/   The desk: one way to read and change tickets, in files or Postgres
src/lib/        Everything else the web app, the CLI and the MCP server share
src/db/         Drizzle schema + SQL migrations
cli/            CLI commands, connectors, LLM providers, RAG, sync engine
cli/mcp/        MCP server
sdk/            Embeddable mobile/web SDK (@cliaas/sdk)
WIZARD/         Guide for an agent that sets up CLIaaS for you
deploy/         systemd + nginx configs
docs/           More documentation; docs/pages.md: every page and how finished it is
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
