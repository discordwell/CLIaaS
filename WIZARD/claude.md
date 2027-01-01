# Setting up CLIaaS on your own machine

You are helping somebody set up CLIaaS, a support desk for people and agents, so that all data stays with them. Ask what they need before you start: files are enough to try it and for one person, a team needs Postgres.

## 1. Install

Node.js 20 or later, pnpm (`corepack enable`) and git.

```bash
git clone https://github.com/discordwell/CLIaaS.git
cd CLIaaS
pnpm install
```

## 2. Try it

No database and no key:

```bash
pnpm cliaas demo      # a made-up company with 46 tickets
pnpm cliaas           # the desk at a glance
pnpm dev              # the same desk in the browser: http://localhost:3000/tickets
```

## 3. Postgres, for a team

To look at it with the invented company: `pnpm db:setup`. It starts Postgres with Docker and prints an address and a login.

For real use `bash scripts/install-byoc.sh` asks for the database, a model key and a helpdesk to import from, and writes `.env`. By hand:

```bash
cp .env.example .env      # set DATABASE_URL and AUTH_SECRET
pnpm db:migrate
pnpm dev                  # then sign up in the browser: that makes the workspace
pnpm cliaas setup         # says which desk the terminal is at, and who you are there
```

A model key (`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`) is only for commands that call a model themselves, such as `cliaas triage`. Claude Code needs none.

## 4. Claude Code

This folder has a `.mcp.json` and the command `/clear-queue`: start `claude` here and allow the server `cliaas`. For a folder of its own, with house rules:

```bash
pnpm build:cli && npm install -g ./packages/cliaas
cliaas init ~/support
```

Check with `cliaas mcp test`. AGENTS.md lists the tools.

## 5. Tickets from another helpdesk

Zendesk, Freshdesk, Intercom, Help Scout, HubSpot, Zoho Desk, Groove, HelpCrunch and Kayako. With a file they gave you: `pnpm cliaas import FILE --dry-run` says what would come in, without `--dry-run` it does. Over their API, with the credentials in `.env` (`.env.example` names them), for example:

```bash
pnpm cliaas zendesk verify
pnpm cliaas zendesk export                # into ./exports/zendesk
pnpm cliaas import ./exports/zendesk
```

If the invented company is still in the desk, take it out first: `pnpm cliaas demo --remove`.

## If something fails

`pnpm cliaas setup` says which desk it is and what is missing. WIZARD/TROUBLESHOOTING.md has the rest.
