"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ago, day } from "@/lib/ago";
import type { ConnectResult, MailView } from "@/lib/mail/admin";
import type { Found } from "@/lib/mail/providers";
import type { MailSettings, Server } from "@/lib/mail/types";

const API = "/api/email/mailbox";

async function call<T>(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: T | null }> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }).catch(() => null);
  return { ok: !!res?.ok, data: (await res?.json().catch(() => null)) as T | null };
}

const many = (n: number, one: string): string => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;
const NO_ANSWER = "The program did not answer. Try again.";
const looksWhole = (address: string) => /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(address.trim());

export default function Mailbox({ first, inbound }: { first: MailView; inbound: string }) {
  const [view, setView] = useState(first);
  const c = view.connected;
  const watching = !!c && (c.fresh || !!c.reading);

  const look = useCallback(async () => {
    const { ok, data } = await call<MailView>(API, "GET");
    // What was counted when the page opened is not counted with every look.
    if (ok && data) setView((v) => ({ ...data, unsent: data.unsent ?? v.unsent }));
  }, []);
  useEffect(() => {
    if (!c) return;
    const timer = setInterval(() => void look(), watching ? 1_500 : 15_000);
    return () => clearInterval(timer);
  }, [!c, watching, look]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      {c ? <Connected view={view} c={c} set={setView} look={look} /> : <Connect set={setView} name={view.settings.name} before={view.before} />}
      {!c && view.installation && <p className="hint mt-5">Until then answers go out by {view.installation.by} from {view.installation.from}.</p>}
      {(c || view.installation) && <Answers view={view} set={setView} />}
      {(c || view.installation) && view.leftOut.length > 0 && <LeftOut view={view} look={look} />}
      <Provider address={`${inbound}${view.key}`} />
    </>
  );
}

// ---- connecting ----

const usual = (address: string): { imap: Server; smtp: Server } => {
  const domain = address.trim().split("@")[1] ?? "";
  return { imap: { host: `imap.${domain}`, port: 993, secure: true }, smtp: { host: `smtp.${domain}`, port: 465, secure: true } };
};
const nameFrom = (address: string): string => {
  const domain = address.trim().split("@")[1] ?? "";
  const label = domain.split(".").slice(0, -1).at(-1) ?? "";
  return label ? label[0].toUpperCase() + label.slice(1) : "";
};

function Connect({ set, name: known, address: fixed, before, done }: { set: (v: MailView) => void; name: string; /** Only the password is asked. */ address?: string; before?: MailView["before"]; done?: () => void }) {
  const [address, setAddress] = useState(fixed ?? before?.address ?? "");
  const [password, setPassword] = useState("");
  const [name, setName] = useState<string | null>(known || null);
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState(false);
  const [servers, setServers] = useState<{ imap: Server; smtp: Server } | null>(null);
  const [user, setUser] = useState("");
  const [start, setStart] = useState<"on" | "new" | "old" | null>(null);
  const [days, setDays] = useState("14");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Exclude<ConnectResult, { ok: true }> | null>(null);
  const asked = useRef("");

  const whole = looksWhole(address);
  const again = before?.address === address.trim().toLowerCase();
  const from = fixed ? "on" : start === "on" && !again ? "new" : start ?? (again ? "on" : "new");
  useEffect(() => {
    const at = address.trim().toLowerCase();
    if (!looksWhole(at) || asked.current === at) return;
    const timer = setTimeout(async () => {
      asked.current = at;
      setLooking(true);
      const { data } = await call<Found>("/api/email/find", "POST", { address: at });
      if (asked.current !== at) return;
      setLooking(false);
      setFound(data);
      // Nothing answered under the usual names: then a person has to say it.
      if (data && !data.closed && (!data.imap || !data.smtp)) setServers({ imap: data.imap ?? usual(at).imap, smtp: data.smtp ?? usual(at).smtp });
    }, 500);
    return () => clearTimeout(timer);
  }, [address]);

  const change = (value: string) => { setAddress(value); setFound(null); setServers(null); setFailed(null); asked.current = ""; };
  const connect = async () => {
    setBusy(true);
    setFailed(null);
    const { ok, data } = await call<MailView & ConnectResult>(API, "POST", {
      address, password, name: name ?? nameFrom(address), ...(servers ?? (found?.imap && found.smtp ? { imap: found.imap, smtp: found.smtp } : {})), ...(user.trim() ? { user } : {}), ...(from === "old" ? { days: Number(days) } : from === "new" ? { fresh: true } : {}),
    });
    setBusy(false);
    if (ok && data) { set(data); done?.(); } else setFailed((data as Exclude<ConnectResult, { ok: true }> | null) ?? { ok: false, error: NO_ANSWER });
  };
  const at = servers ?? (found?.imap && found.smtp ? { imap: found.imap, smtp: found.smtp } : null);

  return (
    <form className="mt-5 grid max-w-[460px] gap-4" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
      {!fixed && (
        <label className="field"><span>Address of your mailbox</span>
          <input className="input" type="email" value={address} onChange={(e) => change(e.target.value)} placeholder="support@yourfirm.com" required autoComplete="off" autoCapitalize="none" spellCheck={false} />
        </label>
      )}
      {whole && found?.closed ? <Closed found={found} /> : (
        <>
          <div>
            <label className="field"><span>Password</span>
              <input className="input" type="password" value={password} onChange={(e) => { setPassword(e.target.value); setFailed(null); }} required autoComplete="new-password" />
            </label>
            <p className="hint mt-1.5" aria-live="polite">
              {looking ? "Looking for your mail servers" : found?.hint ? <>{found.hint} {found.link && <a className="link" href={found.link} target="_blank" rel="noreferrer">How to get it</a>}</> : "It is kept encrypted and used for nothing else."}
            </p>
          </div>
          {at && !servers && (
            <p className="hint -mt-1.5">{found?.provider ? `${found.provider}: ` : ""}<span className="mono">{at.imap.host}</span>{at.smtp.host !== at.imap.host && <>, <span className="mono">{at.smtp.host}</span></>} <button type="button" className="link" onClick={() => setServers(at)}>Change</button></p>
          )}
          {servers && <Servers servers={servers} set={setServers} user={user} setUser={setUser} address={address} unknown={!!found && !found.sure && (!found.imap || !found.smtp)} />}
          {!fixed && (
            <>
              <label className="field"><span>Name of your firm, as customers read it</span>
                <input className="input" value={name ?? nameFrom(address)} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="organization" />
              </label>
              <fieldset className="grid gap-2">
                <legend className="mb-1.5 text-[13px] text-dim">Which mails become tickets?</legend>
                {again && <label className="flex items-center gap-2.5"><input type="radio" className="check" name="start" checked={from === "on"} onChange={() => setStart("on")} /><span>All since <Here iso={before!.until} says={moment} />, when it was disconnected</span></label>}
                <label className="flex items-center gap-2.5"><input type="radio" className="check" name="start" checked={from === "new"} onChange={() => setStart("new")} />New ones from now on</label>
                <label className="flex items-center gap-2.5"><input type="radio" className="check" name="start" checked={from === "old"} onChange={() => setStart("old")} />
                  <span>Also unanswered ones, <select className="input mx-1 !inline-block !h-7 !py-0" aria-label="Days" value={days} onFocus={() => setStart("old")} onChange={(e) => { setDays(e.target.value); setStart("old"); }}>{["3", "7", "14", "30", "90"].map((d) => <option key={d}>{d}</option>)}</select> days back</span>
                </label>
              </fieldset>
            </>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn btn-main" disabled={busy || !whole || !password || looking}>{busy ? "Trying both ways" : "Connect"}</button>
            {done && <button type="button" className="btn btn-bare" onClick={done}>Cancel</button>}
          </div>
          {failed && (
            <div role="alert" className="grid gap-1.5">
              {failed.error && <p className="bad">{failed.error}</p>}
              {(failed.imap || failed.smtp) && (
                <>
                  <p>{failed.imap ? <><b className="font-medium text-ink">Reading:</b> <span className="bad">{failed.imap}</span></> : "Reading works."}</p>
                  <p>{failed.smtp ? <><b className="font-medium text-ink">Sending:</b> <span className="bad">{failed.smtp}</span></> : "Sending works."}</p>
                </>
              )}
              {!servers && at && <p className="hint"><button type="button" className="link" onClick={() => setServers(at)}>Change servers or user name</button></p>}
            </div>
          )}
          {!fixed && !failed && <p className="hint">Your mailbox stays as it is: nothing is deleted, moved or marked as read.</p>}
        </>
      )}
    </form>
  );
}

function Servers({ servers, set, user, setUser, address, unknown }: { servers: { imap: Server; smtp: Server }; set: (s: { imap: Server; smtp: Server }) => void; user: string; setUser: (u: string) => void; address: string; unknown: boolean }) {
  const row = (side: "imap" | "smtp", label: string) => {
    const s = servers[side];
    const change = (part: Partial<Server>) => set({ ...servers, [side]: { ...s, ...part } });
    return (
      <div className="grid grid-cols-[1fr_76px] gap-x-2 gap-y-1.5">
        <label className="field"><span>{label}</span><input className="input mono" value={s.host} onChange={(e) => change({ host: e.target.value })} autoCapitalize="none" spellCheck={false} required /></label>
        <label className="field"><span>Port</span><input className="input mono" inputMode="numeric" value={s.port || ""} onChange={(e) => { const port = Number(e.target.value.replace(/\D/g, "")); change({ port, ...(port === 993 || port === 465 ? { secure: true } : port === 143 || port === 587 ? { secure: false } : {}) }); }} required /></label>
        <label className="col-span-2 flex items-center gap-2 text-[13px] text-dim"><input type="checkbox" className="check" checked={s.secure} onChange={(e) => change({ secure: e.target.checked })} />TLS from the start</label>
      </div>
    );
  };
  return (
    <div className="grid gap-3">
      {unknown && <p>Your mail servers could not be found. Your mail provider names them in its help.</p>}
      {row("imap", "Server for reading (IMAP)")}
      {row("smtp", "Server for sending (SMTP)")}
      <label className="field"><span>User name, if it is not the address</span><input className="input" value={user} onChange={(e) => setUser(e.target.value)} placeholder={address} autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
    </div>
  );
}

function Closed({ found }: { found: Found }) {
  return (
    <div className="grid gap-3">
      <p className="text-ink">{found.closed}</p>
      {found.provider === "Microsoft" ? (
        <>
          <p>What works today is a second mailbox:</p>
          <ol className="grid list-decimal gap-1.5 pl-5">
            <li>Get a mailbox at a provider that takes passwords, and connect it here.</li>
            <li>Forward yours to it. In the Microsoft 365 admin centre: Teams &amp; groups, Shared mailboxes, your mailbox, Email forwarding.</li>
            <li>If mails come back with “5.7.520 Access denied”, <a className="link" href="https://learn.microsoft.com/en-us/defender-office-365/outbound-spam-policies-external-email-forwarding" target="_blank" rel="noreferrer">allow forwarding</a> for this mailbox.</li>
          </ol>
          <p>Your answers then come from the second address.</p>
        </>
      ) : <p>Connect a mailbox at another provider, and forward your mails to it.</p>}
    </div>
  );
}

// ---- connected ----

function Connected({ view, c, set, look }: { view: MailView; c: NonNullable<MailView["connected"]>; set: (v: MailView) => void; look: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const leave = async () => {
    setBusy(true);
    const { ok, data } = await call<MailView>(API, "DELETE");
    setBusy(false);
    if (ok && data) set(data);
  };
  const state = c.problem ? <span className="bad">Not connected since <Here iso={c.problem.at} says={clock} />. {c.problem.text}</span>
    : c.fresh ? <span className="text-dim">Connected. Looking into it for the first time.</span>
      : c.reading ? <span>Reading: <span className="num">{c.reading.of - c.reading.left}</span> of <span className="num">{c.reading.of}</span> mails.</span>
        : <span><span className="text-go">Connected.</span> {c.lastMailAt ? `Last mail ${ago(c.lastMailAt)}.` : "No new mail yet."}</span>;

  return (
    <section className="!mt-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-y border-hair py-3">
        <div className="min-w-0 flex-1 basis-[300px]">
          <p className="text-[16px] font-medium text-ink [overflow-wrap:anywhere]">{c.address}</p>
          <p role="status">{state}</p>
        </div>
        {c.problem && <button className="btn" disabled={busy} onClick={async () => { setBusy(true); await call("/api/email/find", "PUT"); setTimeout(() => { void look(); setBusy(false); }, 2_500); }}>{busy ? "Trying" : "Try again"}</button>}
        {asking ? (
          <span className="flex flex-wrap items-center gap-2">
            <span>The password is forgotten, the tickets stay.</span>
            <button className="btn btn-bad" disabled={busy} onClick={leave}>Disconnect</button>
            <button className="btn btn-bare" onClick={() => setAsking(false)}>Cancel</button>
          </span>
        ) : <button className="btn btn-bad" onClick={() => setAsking(true)}>Disconnect</button>}
      </div>
      {!!view.unsent?.all && (
        <p className="mt-3 border-l-2 border-wait pl-3">
          {view.unsent.lately ? <><b className="font-medium text-ink">{many(view.unsent.lately, "answer")}</b> of the last 14 days never left, because nothing was connected{view.unsent.all > view.unsent.lately && `, and ${view.unsent.all - view.unsent.lately} older ones`}.</>
            : <><b className="font-medium text-ink">{many(view.unsent.all, "older answer")}</b> never left, because nothing was connected.</>}{" "}
          <Link className="link text-ink" href="/tickets?view=all&q=is%3Aunsent">Show {view.unsent.all > 1 ? "them" : "it"}</Link> {view.unsent.all > 1 && "You send each one yourself."}
        </p>
      )}
      {c.problem?.password && (again
        ? <Connect set={set} name={view.settings.name} address={c.address} done={() => setAgain(false)} />
        : <button className="btn btn-main mt-3" onClick={() => setAgain(true)}>Enter the password again</button>)}
    </section>
  );
}

/** "today, 14:05", "31 Dec, 14:05" */
const moment = (iso: string): string => { const said = clock(iso); return said.includes(",") ? said : `today, ${said}`; };
const dayOrTime = (iso: string): string => clock(iso).replace(/, .*/, "");
/** The server does not know what time it is where the reader sits. */
function Here({ iso, says }: { iso: string; says: (iso: string) => string }) {
  const [said, setSaid] = useState("");
  useEffect(() => setSaid(says(iso)), [iso, says]);
  return <>{said}</>;
}
const clock = (iso: string): string => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${day(iso)}, ${time}`;
};

const CONFIRMATION = "We have your mail, number {number}.";

function Answers({ view, set }: { view: MailView; set: (v: MailView) => void }) {
  const [s, setS] = useState<MailSettings>(view.settings);
  const [state, setState] = useState<"" | "busy" | "saved" | "failed">("");
  const change = (part: Partial<MailSettings>) => { setS({ ...s, ...part }); setState(""); };
  const from = view.connected?.address ?? view.installation?.from;
  const same = (Object.keys(s) as Array<keyof MailSettings>).every((k) => s[k] === view.settings[k]);

  return (
    <section>
      <h2>Your answers</h2>
      <form className="grid max-w-[460px] gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setState("busy");
        const { ok, data } = await call<MailView>(API, "PATCH", s);
        if (ok && data) { set(data); setS(data.settings); }
        setState(ok ? "saved" : "failed");
      }}>
        <div>
          <label className="field"><span>Name of your firm</span><input className="input" value={s.name} onChange={(e) => change({ name: e.target.value })} maxLength={80} /></label>
          <p className="hint mt-1.5">Customers see: <span className="text-ink [overflow-wrap:anywhere]">Kim{s.name.trim() && `, ${s.name.trim()}`} &lt;{from}&gt;</span></p>
        </div>
        <label className="field"><span>Answers an agent wrote and a person approved come from</span>
          <select className="input" value={s.signAs} onChange={(e) => change({ signAs: e.target.value as MailSettings["signAs"] })}><option value="person">the person who approved</option><option value="agent">the agent</option></select>
        </label>
        <div>
          <label className="field"><span>Signature</span><textarea className="input" rows={3} value={s.signature} onChange={(e) => change({ signature: e.target.value })} placeholder={"{name}\n" + (s.name || "Your firm")} maxLength={2000} /></label>
          <p className="hint mt-1.5">{"{name}"} becomes the name of whoever answers.</p>
        </div>
        <div className="grid gap-2">
          <label className="flex items-center gap-2.5"><input type="checkbox" className="check" checked={!!s.confirmation} onChange={(e) => change({ confirmation: e.target.checked ? view.settings.confirmation || CONFIRMATION : "" })} />Confirm every new ticket by mail</label>
          {!!s.confirmation && <textarea className="input" aria-label="Text of the confirmation" rows={2} value={s.confirmation} onChange={(e) => change({ confirmation: e.target.value })} maxLength={2000} />}
        </div>
        <div className="flex items-center gap-3">
          <button className="btn btn-main" disabled={same || state === "busy"}>Save</button>
          <span role="status" className={state === "failed" ? "bad" : "text-dim"}>{state === "saved" ? "Saved." : state === "failed" ? "It could not be saved. Try again." : ""}</span>
        </div>
      </form>
    </section>
  );
}

function LeftOut({ view, look }: { view: MailView; look: () => Promise<void> }) {
  const [busy, setBusy] = useState("");
  const [said, setSaid] = useState<{ id: string; number?: string; error?: string } | null>(null);
  const take = async (id: string) => {
    setBusy(id);
    const { data } = await call<{ number?: string; error?: string }>(`/api/email/left-out/${id}`, "POST");
    setSaid(data?.number ? { id, number: data.number } : { id, error: data?.error ?? NO_ANSWER });
    setBusy("");
    await look();
  };
  return (
    <section>
      <h2>Left out</h2>
      <p>These mails did not become tickets.</p>
      {said?.number && <p role="status" className="mt-2">It is <a className="link" href={`/tickets/${said.number}`}>ticket {said.number}</a> now.</p>}
      {said?.error && <p role="alert" className="bad mt-2">{said.error}</p>}
      <ul className="list mt-3">
        {view.leftOut.map((l) => (
          <li key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 py-2 sm:grid-cols-[76px_minmax(0,1fr)_170px_110px]">
            <time className="text-dim max-sm:hidden" dateTime={l.at}><Here iso={l.at} says={dayOrTime} /></time>
            <span className="min-w-0 truncate"><span className="text-ink">{l.from}</span> {l.subject}</span>
            <span className="text-dim max-sm:col-start-1">{l.why}</span>
            <span className="text-right max-sm:col-start-2 max-sm:row-start-1">{l.again && <button className="link" disabled={!!busy} onClick={() => take(l.id)}>{busy === l.id ? "Fetching" : "Make a ticket"}</button>}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** For firms whose mails arrive at a service and not in a mailbox. */
function Provider({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <details className="mt-9 max-w-[68ch]">
      <summary className="text-ink">Mails arrive at SendGrid, Postmark or Mailgun instead</summary>
      <p className="mt-2">Let it post them to this address. With SendGrid tick “POST the raw, full MIME message”. Whoever knows the address can write tickets to this desk, so keep it to yourself.</p>
      <div className="mt-3 flex items-stretch">
        <p className="mono min-w-0 flex-1 overflow-x-auto whitespace-nowrap border border-hair px-3 py-2 text-ink">{address}</p>
        <button type="button" className="btn !h-auto -ml-px" onClick={() => void navigator.clipboard?.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2_000); })}>{copied ? "Copied" : "Copy"}</button>
      </div>
    </details>
  );
}
