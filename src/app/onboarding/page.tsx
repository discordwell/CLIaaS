"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const CHOICE = "group flex w-full items-baseline gap-4 border-b border-zinc-300 py-5 text-left hover:border-zinc-950 disabled:opacity-50";

/** Straight after signing up: how does the desk begin? */
export default function OnboardingPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function sampleTickets() {
    setError("");
    setLoading(true);
    try {
      const answer = await fetch("/api/onboarding/seed", { method: "POST" });
      if (answer.ok) return router.push("/tickets");
      setError(((await answer.json()) as { error?: string }).error ?? "The sample tickets could not be loaded.");
    } catch {
      setError("No connection. Please try again.");
    }
    setLoading(false);
  }

  return (
    <div className="min-h-screen bg-white text-zinc-950">
      <main className="mx-auto w-full max-w-xl px-6 py-16 sm:py-24">
        <h1 className="text-4xl font-bold leading-tight tracking-tight">How do you want to start?</h1>
        <div className="mt-8 border-t border-zinc-950">
          <Choice name="Connect your mailbox" about="Mails to support@ become tickets, answers go out from there" onClick={() => router.push("/settings/email")} disabled={loading} />
          <Choice name="Import my tickets" about="An export of your helpdesk, or a CSV file" onClick={() => router.push("/import")} disabled={loading} />
          <Choice name={loading ? "Loading the sample tickets" : "With sample tickets"} about="To look around first" onClick={sampleTickets} disabled={loading} />
          <Choice name="Empty" about="You write the first ticket" onClick={() => router.push("/tickets")} disabled={loading} />
        </div>
        {error && <p role="alert" className="mt-5 text-red-600">{error}</p>}
      </main>
    </div>
  );
}

function Choice({ name, about, onClick, disabled }: { name: string; about: string; onClick: () => void; disabled: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={CHOICE}>
      <span className="min-w-0">
        <span className="block text-xl font-medium">{name}</span>
        <span className="block text-zinc-600">{about}</span>
      </span>
      <span aria-hidden className="ml-auto text-xl text-zinc-400 group-hover:text-zinc-950">→</span>
    </button>
  );
}
