/** The command line, as /docs shows it: every line here was typed and worked. */
export const SECTIONS: Array<{ id?: string; title: string; about: string; lines: Array<[command: string, about: string]> }> = [
  {
    id: "install",
    title: "Install",
    about: "Needs Node.js 20 or later and pnpm.",
    lines: [
      ["git clone https://github.com/discordwell/CLIaaS.git && cd CLIaaS && pnpm install", ""],
      ["pnpm build:cli && npm install -g ./packages/cliaas", "gives you the command cliaas in every folder"],
    ],
  },
  {
    title: "Begin",
    about: "Without a database the desk lives in ~/.cliaas/data.",
    lines: [
      ["cliaas demo", "a made-up company with 46 tickets, to try things out; --remove takes it out again"],
      ["cliaas", "the desk: who waits, which drafts wait for you, who works on what"],
      ["cliaas --help", "every command"],
    ],
  },
  {
    title: "Every day",
    about: "--json gives each of these answers as data.",
    lines: [
      ["cliaas inbox", "the tickets that need somebody"],
      ["cliaas next", "take the one that comes first"],
      ["cliaas show 1023", "one ticket with its whole conversation"],
      ['cliaas reply 1024 "It is under Company details."', "without a text your editor opens"],
      ["cliaas approve", "draft after draft, one key each"],
      ['cliaas reject 1028 "The price is wrong"', "the agent reads why"],
      ["cliaas assign 1010 priya", ""],
      ["cliaas tag 1042 billing", ""],
      ["cliaas solve 1027", ""],
      ["cliaas undo 1027", "takes back your last change"],
      ["cliaas find refund", "in every message"],
      ["cliaas watch", "live: who does what"],
    ],
  },
  {
    id: "agents",
    title: "Claude Code clears the queue",
    about: "It takes ticket after ticket and writes drafts, a person approves them. Nothing goes out before that.",
    lines: [
      ["cliaas init ~/support && cd ~/support", "writes .mcp.json, the command /clear-queue, and house rules into CLAUDE.md"],
      ["claude", "allow the server cliaas, then type /clear-queue"],
      ["cliaas approve", "in a terminal of your own, or approve in the inbox; an agent cannot"],
      ["cliaas policy send 0.9", "only if you want it: replies it is 90 % sure of go out by themselves"],
      ["cliaas mcp test", "starts the server and lists its tools"],
    ],
  },
  {
    title: "A desk on a server",
    about: "A key counts as an agent: what it writes waits for approval in the web inbox.",
    lines: [
      ["export CLIAAS_API_URL=https://cliaas.com", ""],
      ["export CLIAAS_API_KEY=cliaas_...", ""],
      ["cliaas", "the same commands, on that desk"],
    ],
  },
  {
    id: "server",
    title: "On the server itself",
    about: "For whoever runs the program. Type these in its folder, with the DATABASE_URL the program has.",
    lines: [
      ["pnpm cliaas sign-in-link you@company.com", "a link to a new password, when nobody else can make one"],
      ["CLIAAS_WORKSPACE=their-name pnpm cliaas", "which desk is meant, when there are several: its short name in the address of the portal"],
      ["CLIAAS_UNFINISHED=1", "shows the parts that are not finished"],
      ["STRIPE_SECRET_KEY=...", "takes payments for the hosted plan"],
    ],
  },
];

/** Requests as they were sent, with what came back, shortened. Without a database the key is not needed. */
export const REQUESTS: Array<{ about: string; request: string; answer: string }> = [
  {
    about: "Read a ticket",
    request: `curl https://cliaas.com/api/desk/tickets/1024 \\
  -H "Authorization: Bearer $CLIAAS_API_KEY"`,
    answer: `{"ticket": {"number": "1024", "status": "open", "subject": "Invoices to our bookkeeper, please", "waitingSince": "2026-12-30T02:12:19.646Z", ...},
 "messages": [{"from": {"kind": "customer", "name": "Jonas Ahrens"}, "kind": "reply", "body": "Hello, ..."}], "events": [...], "proposals": [...]}`,
  },
  {
    about: "Leave a draft that a person approves",
    request: `curl https://cliaas.com/api/desk/tickets/1031 \\
  -H "Authorization: Bearer $CLIAAS_API_KEY" -H "Content-Type: application/json" \\
  -H "x-cliaas-agent: Order bot" \\
  -d '{"type": "propose", "body": "Hi Dev, ...", "reasons": ["Article a6 says so"], "confidence": 0.9}'`,
    answer: `{"ok": true, "did": "propose", "ticket": {"number": "1031", "proposal": {"confidence": 0.9, "actor": {"kind": "agent", "name": "Order bot"}}, ...}}`,
  },
  {
    about: "Open a ticket for a customer",
    request: `curl https://cliaas.com/api/desk/tickets \\
  -H "Authorization: Bearer $CLIAAS_API_KEY" -H "Content-Type: application/json" \\
  -d '{"subject": "Parcel", "body": "Where is it?", "requester": {"email": "nora@shop.example"}}'`,
    answer: `{"ok": true, "ticket": {"number": "1047", "status": "open", ...}}`,
  },
];
