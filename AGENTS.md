# AGENTS.md

## Domain Topology
- Primary domain: `https://cliaas.com` (including `https://www.cliaas.com`)
- Primary domain code location: `/Users/discordwell/Projects/Zachathon`
- Canonical repository: `https://github.com/discordwell/CLIaaS`
- Infrastructure note: deployed to a VPS via `scripts/deploy_vps.sh`, with systemd + nginx config from `deploy/`.

## Guardrails
- Keep framework as Next.js App Router.
- Prioritize clean deploy path to a public URL.
- Ignore any code in the EasterEgg folder unless you are specifically tasked with developing it.

---

# Working the desk as an agent

CLIaaS is a support desk that people and agents share. An agent takes a ticket, writes a draft and says why; a person approves it in the web inbox or in a terminal of their own. Everything goes through one write path, `src/lib/desk`, whether the desk is kept in files or in Postgres.

## Start

```bash
pnpm install
pnpm cliaas demo        # a sample company with 46 tickets in ~/.cliaas/data
pnpm cliaas mcp test    # starts the MCP server and lists its tools
```

`.mcp.json` in this folder gives Claude Code the server `cliaas`, `.claude/commands` the command `/clear-queue`. For any other folder `cliaas init FOLDER` writes both, and a section with house rules in `CLAUDE.md`.

## The tools

These 15 are there without any setting. Together they take about 2,400 tokens, `next_ticket` about 700 a ticket.

| Tool | What it does |
|------|--------------|
| `desk_overview` | What waits, who works on what, and whether replies go out or wait for a person |
| `next_ticket` | Takes the next ticket for 10 minutes and returns all of it: conversation, customer, other tickets, the articles that fit, titles of others, house rules |
| `read_ticket` | The same for one ticket, without taking it |
| `find_tickets` | By words (messages too), status, assignee, tag |
| `draft_reply` | Stores an answer that a person approves; with reasons, sources, confidence, doubt and what else changes |
| `send_reply` | Answers directly where the desk allows it, otherwise it becomes a draft; the result says which |
| `hand_over` | Gives the ticket to a person, with the reason; `to` names the person, `same_cause` takes other tickets about the same thing along |
| `release_ticket` | Gives it back unanswered |
| `add_note` | Internal note |
| `update_ticket` | Status, priority, assignee, tags, each with a why |
| `undo` | Takes back the last such change or handover |
| `create_ticket` | Opens a ticket for a customer |
| `search_articles`, `read_article` | The knowledge base |
| `whats_new` | What others did since the last call: approvals, rejections with their reason, new messages |

One prompt, `clear-queue`, works through the queue. Tickets can be mentioned as `@cliaas:ticket://1024`.

More tools load on request: `cliaas mcp --tools kb,people`, or `CLIAAS_TOOLS=all`. The groups are `tickets`, `kb`, `automation`, `people` and `connect`; `cliaas mcp --help` says what is in them.

Parts that are not finished (campaigns, chatbots, workflows, forums, schedules, reports, quality reviews, plugins, compliance and others) are hidden and off. `CLIAAS_UNFINISHED=1` shows their commands and tool groups. They say what they cannot do yet, for example that no campaign is sent.

## Rules the desk enforces

- **Claims are exclusive.** Two sessions never get the same ticket, also when both are called "Claude Code". A claim ends after 10 minutes, with the draft, or when the session ends.
- **A person approves.** `cliaas policy send 0.9` lets agents send what they are at least 90 % sure of. Only a person can change this.
- **No answer to half a conversation.** If a message arrived after the agent read the ticket, the draft is refused and the new message comes back with the refusal. That counts as read: the next draft is taken.
- **Quotes are checked.** A source has to exist, and its quote has to be in it word for word.
- **An agent with a shell is still an agent.** Inside Claude Code, Codex, Cursor and Gemini CLI the command line writes drafts and cannot approve. One place decides that for all commands: `whoAmI` in `cli/desk.ts`.

House rules for every agent live in an article with the category "House rules" (Automation, Agents in the web app), or in `house-rules.md` in the data folder. They come with every ticket.

## Settings

| Variable | Meaning |
|----------|---------|
| `CLIAAS_DATA_DIR` | Folder of a desk in files. Default `~/.cliaas/data` |
| `DATABASE_URL` | The desk is in Postgres |
| `CLIAAS_WORKSPACE` | Which desk, where the database holds several. An unknown name is refused |
| `CLIAAS_API_URL`, `CLIAAS_API_KEY` | The desk is on a server. A key counts as an agent |
| `CLIAAS_AGENT` | Name of the agent in the inbox. Default: the MCP client's name |
| `CLIAAS_USER` | Name or e-mail address of the person at the command line. In Postgres needed where several people have an account |
| `CLIAAS_TOOLS` | Tool groups to load besides the default ones |
| `CLIAAS_UNFINISHED` | `1` shows the parts that are not finished |

A checkout reads them from `.env.local` and `.env`, the npm package from `~/.cliaas/.env`. `cliaas setup` shows which desk that is and under which name you work.

## Where things are

```
cli/index.ts            the command line; other commands load when they are used
cli/desk.ts             opens the desk, finds the next ticket and fitting articles
cli/commands/           everyday.ts, approve.ts, watch.ts, init.ts, and the rest
cli/mcp/desk-tools.ts   the default tools
cli/mcp/text.ts         what a ticket looks like for a model
cli/mcp/groups.ts       the tool groups, finished and not
src/lib/desk/           rules, both stores, and remote.ts for a desk on a server
scripts/play-queue.ts   plays the whole scene without a model and counts calls and tokens
```

Never write to stdout in MCP code: it carries the protocol.
