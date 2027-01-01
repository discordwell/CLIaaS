import Link from "next/link";
import PublicNav from "@/components/PublicNav";
import DeskPreview from "@/components/sample/DeskPreview";
import TryButton from "@/components/sample/TryButton";
import { showcase } from "@/lib/desk/showcase";

// Where the program is built there is no database yet.
export const dynamic = "force-dynamic";

const CONNECTORS = ["Zendesk", "Intercom", "Freshdesk", "Help Scout", "HubSpot", "Zoho Desk"];

const PLANS: Array<{ name: string; price: React.ReactNode; note: React.ReactNode; points: string[]; href: string; action: string; main?: boolean; code?: boolean }> = [
  {
    name: "BYOC", price: "Self-Hosted", note: <p className="mt-1 font-medium text-zinc-600">Free Forever*</p>,
    points: ["Your infra, your data", "Unrestricted CLI & Web GUI", "Unlimited tickets & agents", "Bring your own AI models"],
    href: "/docs#install", action: "npm install -g cliaas", code: true,
  },
  {
    name: "Pro Hosted", price: <><span className="text-lg text-zinc-500 line-through">$79</span> <span>$59</span><span className="text-base font-normal text-zinc-600">/mo</span></>,
    note: <p className="mt-1 font-medium text-green-700">Early adopter lifetime discount</p>,
    points: ["Everything in BYOC", "10,000 tickets/mo", "Unlimited AI queries", "Full fancy GUI", "We manage your infra", "Priority support"],
    href: "/sign-up", action: "Start Pro Hosted", main: true,
  },
  {
    name: "Enterprise", price: "Custom", note: <p className="mt-1 text-zinc-600">For teams with &gt;10k tickets/mo</p>,
    points: ["Everything in Pro Hosted", "Unlimited everything", "SSO / SAML / SCIM", "Dedicated support", "Custom SLA guarantees", "On-prem deploy integration"],
    href: "mailto:hello@cliaas.com", action: "Let's Talk",
  },
];

const QUESTIONS: Array<[question: string, answer: string]> = [
  ["Where is my data?", "Self-hosted: on your machine, in plain files or your Postgres. Hosted: in our database, apart from every other company."],
  ["Is the model included?", "Pro Hosted comes with unlimited AI queries. Self-hosted you use your own key, or Claude Code with the plan you have. Without either, a simple agent looks answers up in your articles."],
  ["Who reads my customers' mail?", "Your team. When a model drafts an answer, that ticket goes to its maker, Anthropic or OpenAI. With a model on your own server it goes nowhere."],
  ["Can it write to a customer by itself?", "Only if you allow it. Until then every answer waits for a person."],
];

const HEADLINE = "text-[2.4rem] font-bold leading-[1.04] tracking-tight sm:whitespace-nowrap sm:text-[min(5rem,6.6cqw)]";
const H2 = "text-3xl font-bold leading-tight tracking-tight sm:text-4xl";
const LEAD = "mt-4 max-w-xl text-lg leading-relaxed text-zinc-600";

export default async function Home() {
  const accounts = !!process.env.DATABASE_URL;
  const data = await showcase();
  const handedOver = data.run.filter((r) => r.handedOver).length;
  return (
    <div className="bg-white text-zinc-950">
      <PublicNav accounts={accounts} />
      <main className="mx-auto w-full max-w-6xl px-5 pb-20 pt-10 sm:px-10 sm:pt-12">

        {/* ── What it is ── */}
        <header className="@container">
          <h1>
            <span className={`block text-zinc-500 ${HEADLINE}`}>AI lives in the command line</span>
            <span className={`block ${HEADLINE}`}>Now, so does your helpdesk</span>
          </h1>
          <div className="mt-6 gap-10 lg:flex lg:items-end lg:justify-between">
            <div>
              <p className="max-w-xl text-lg leading-relaxed text-zinc-600">
                Your team and agents such as Claude Code answer customers in one inbox. The agent writes, a person approves.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
                <TryButton />
                <span className="text-zinc-600">No account, no installation</span>
              </div>
            </div>
            {/* human-requested: crossed-out Ides of March, extended to Parilia with Caesar overlay */}
            <div className="mt-8 flex max-w-md items-center gap-4 lg:mt-0">
              <p className="font-mono text-xs text-emerald-600 font-bold uppercase">
                Sign up by <span className="line-through text-muted">the Ides of March</span>{" "}
                the Birthday of Rome (April 21) and get Claudeus Maximus ∞. Free, Forever.
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/caesar-brutus.webp" alt="Cartoon Julius Caesar saying Not today, Brutus!" width={128} height={99} className="hidden shrink-0 sm:block" />
            </div>
          </div>
        </header>

        {/* ── The inbox ── */}
        <section className="mt-10">
          <DeskPreview data={data} />
          <p className="mt-3 text-sm text-zinc-600">Press anything in it. It happens on a sample desk of your own.</p>
        </section>

        {/* ── Claude Code clears a queue ── */}
        <section className="mt-24 gap-12 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <h2 className={H2}>Claude Code clears the queue</h2>
            <p className={LEAD}>
              It takes a ticket, reads everything about it, leaves a draft with its reasons and takes the next one. You see in the inbox what it is working on.
            </p>
            <p className={LEAD}>
              Where a person has to decide, it stops and says why: money, legal matters, lost data.
            </p>
            <pre className="mt-6 overflow-x-auto bg-black px-4 py-3 font-mono text-sm text-zinc-100">cliaas init</pre>
          </div>
          <div className="mt-8 lg:mt-1">
            <ul className="border-t border-zinc-950">
              {data.run.slice(1, 6).map((r) => (
                <li key={r.number} className="border-b border-zinc-300 py-3">
                  <p className="flex items-baseline gap-3">
                    <span className="min-w-0 truncate font-medium">{r.subject}</span>
                    <span className={`ml-auto shrink-0 font-mono text-xs ${r.handedOver ? "text-amber-700" : "text-[#2f4bff]"}`}>{r.handedOver ? "handed over" : "draft"}</span>
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-sm leading-relaxed text-zinc-600">{r.why}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-zinc-600">On the sample desk: {data.run.length} tickets, {data.run.length - handedOver} drafts, {handedOver} handed over.</p>
          </div>
        </section>

        {/* ── Mailbox ── */}
        <section className="mt-24 gap-12 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <h2 className={H2}>Connect your mailbox</h2>
          <div>
            <p className={`${LEAD} lg:mt-1`}>
              Enter support@yourfirm.com and its password. Mails become tickets, and answers go out from the same address into the same thread.
            </p>
            <p className={LEAD}>
              Works with Gmail, iCloud, Fastmail, Zoho, GMX, IONOS and every server that speaks IMAP. Not yet with Microsoft 365.
            </p>
          </div>
        </section>

        {/* ── Import ── */}
        <section className="mt-24 gap-12 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <h2 className={H2}>Bring your tickets</h2>
          <div>
            <p className={`${LEAD} lg:mt-1`}>
              Drop in an export of your helpdesk or a CSV file. You see what will come in before anything is written.
            </p>
            <p className={LEAD}>
              Or keep the helpdesk you have and connect it. Tickets come in, answers go back.
            </p>
            <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-1 text-lg font-medium">
              {CONNECTORS.map((name) => <li key={name}>{name}</li>)}
            </ul>
          </div>
        </section>

        {/* ── What people ask first ── */}
        <section className="mt-24 gap-12 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <h2 className={H2}>Before you start</h2>
          <dl className="mt-6 border-t border-zinc-950 lg:mt-1">
            {QUESTIONS.map(([question, answer]) => (
              <div key={question} className="border-b border-zinc-300 py-4">
                <dt className="text-lg font-medium">{question}</dt>
                <dd className="mt-1 max-w-xl leading-relaxed text-zinc-600">{answer}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* ── Pricing ── */}
        <section className="mt-24 scroll-mt-20" id="pricing">
          <h2 className={H2}>Pricing</h2>
          <p className={LEAD}>Self-hosted or cloud-hosted. Pick the plan that fits your team.</p>
          <div className="mt-8 grid gap-10 lg:grid-cols-3">
            {PLANS.map((plan) => (
              <div key={plan.name} className="flex flex-col border-t-2 border-zinc-950 pt-4">
                <h3 className="font-medium">{plan.name}</h3>
                <p className="mt-3 text-3xl font-bold tracking-tight">{plan.price}</p>
                {plan.note}
                <ul className="mb-6 mt-5 space-y-1.5">
                  {plan.points.map((point) => <li key={point}>{point}</li>)}
                </ul>
                <a href={plan.href} className={`mt-auto block border border-zinc-950 py-3 text-center font-medium ${plan.main ? "bg-zinc-950 text-white hover:bg-zinc-700" : "hover:bg-zinc-100"} ${plan.code ? "font-mono text-sm" : ""}`}>{plan.action}</a>
              </div>
            ))}
          </div>
          <p className="mt-5 text-xs text-zinc-600">
            * Must sign up, install, and migrate or process at least 10 tickets by
            April 21, 2026, 11:59 PM PST (Parilia — Birthday of Rome)
          </p>
        </section>

        {/* ── Self-hosting ── */}
        <section className="mt-24 gap-12 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <h2 className={H2}>Open source. Ship it yourself.</h2>
          <div>
            <p className={`${LEAD} lg:mt-1`}>
              MIT-licensed. Runs on plain files or on your Postgres, with your model key or without one.
            </p>
            {/* human-requested: npm install command block */}
            <pre className="mt-6 overflow-x-auto bg-black px-4 py-3 font-mono text-sm text-emerald-400">
              npm install -g cliaas && cliaas init
            </pre>
            <p className="mt-5 flex gap-6 text-lg font-medium">
              <a href="https://github.com/discordwell/CLIaaS" className="underline underline-offset-4">GitHub</a>
              <a href="https://www.npmjs.com/package/cliaas" className="underline underline-offset-4">npm</a>
            </p>
          </div>
        </section>

        <footer className="mt-24 flex flex-wrap items-baseline gap-x-6 gap-y-3 border-t border-zinc-950 pt-5">
          <b className="mr-auto">CLIaaS</b>
          <Link href="/try" className="hover:underline">Try it</Link>
          <Link href="/docs" className="hover:underline">Docs</Link>
          {accounts && <Link href="/sign-in" className="hover:underline">Sign in</Link>}
          <a href="mailto:hello@cliaas.com" className="hover:underline">Contact</a>
        </footer>
      </main>
    </div>
  );
}
