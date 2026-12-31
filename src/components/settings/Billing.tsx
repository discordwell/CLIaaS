"use client";

import { useCallback, useEffect, useState } from "react";
import { Empty } from "@/components/Page";
import { day } from "@/lib/ago";

interface Account {
  plan: string;
  planName: string;
  price: number | null;
  quotas: { ticketsPerMonth: number | null };
  subscription: { status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  stripeConfigured: boolean;
}

export default function Billing({ tickets }: { tickets: number }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "none" | "failed">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setState("loading");
    const res = await fetch("/api/billing").catch(() => null);
    if (res?.ok) { setAccount((await res.json()) as Account); return setState("ready"); }
    // An account that belongs to no customer of ours has no plan; that is no error.
    setState(res && (res.status === 400 || res.status === 404) ? "none" : "failed");
  }, []);
  useEffect(() => { void load(); }, [load]);

  const go = async (path: string, body?: unknown) => {
    setBusy(true);
    setError("");
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) }).catch(() => null);
    const answer = (await res?.json().catch(() => null)) as { url?: string; error?: string } | null;
    if (answer?.url) return window.location.assign(answer.url);
    setError(answer?.error ?? "The payment page could not be opened. Try again.");
    setBusy(false);
  };

  if (state === "loading") return <p className="mt-5 text-dim">Loading</p>;
  if (state === "failed") return <Empty title="Your plan could not be loaded" action={<button className="btn" onClick={load}>Try again</button>} />;
  if (state === "none" || !account) return <Empty title="There is no plan">This installation is not billed.</Empty>;

  const { subscription: sub, price, quotas } = account;
  const free = !price && account.plan !== "enterprise";
  return (
    <>
      <dl className="mt-5 flex flex-wrap gap-x-14 gap-y-5">
        <div><dt className="text-[13px] text-dim">Plan</dt><dd className="text-[22px] font-semibold leading-8 text-ink">{account.planName}</dd><dd className="text-dim">{free ? "Free" : price === null ? "As agreed" : `$${price} a month`}</dd></div>
        <div><dt className="text-[13px] text-dim">Tickets this month</dt><dd className="text-[22px] font-semibold leading-8 text-ink">{tickets.toLocaleString("en")}</dd><dd className="text-dim">{quotas.ticketsPerMonth ? `of ${quotas.ticketsPerMonth.toLocaleString("en")}` : "no limit"}</dd></div>
        {sub?.currentPeriodEnd && <div><dt className="text-[13px] text-dim">{sub.cancelAtPeriodEnd ? "Ends" : "Renews"}</dt><dd className="text-[22px] font-semibold leading-8 text-ink">{day(sub.currentPeriodEnd)}</dd>{sub.status !== "active" && <dd className="text-wait">{sub.status.replace(/_/g, " ")}</dd>}</div>}
      </dl>
      {error && <p className="bad mt-5" role="alert">{error}</p>}
      {sub && <button className="btn btn-main mt-6" disabled={busy} onClick={() => go("/api/billing/portal")}>Invoices, card, cancel</button>}
      {free && (
        <section>
          <h2>Let us run it for you</h2>
          <p className="max-w-[60ch]">Pro Hosted, $59 a month: up to 10,000 tickets a month, support first.</p>
          {account.stripeConfigured ? <button className="btn btn-main mt-3" disabled={busy} onClick={() => go("/api/billing/checkout", { plan: "pro_hosted" })}>Change to Pro Hosted</button>
            : <p className="mt-2 text-dim">This installation takes no payments (STRIPE_SECRET_KEY is not set).</p>}
        </section>
      )}
    </>
  );
}
