"use client";

export type State = "" | "busy" | { ok: boolean; text: string };

export async function send(url: string, method: string, body: unknown): Promise<State> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const answer = (await res?.json().catch(() => null)) as { error?: string } | null;
  return res?.ok ? { ok: true, text: "Saved." } : { ok: false, text: answer?.error ?? "It could not be saved. Try again." };
}

export const Said = ({ state }: { state: State }) => <span role="status" className={typeof state === "object" && !state.ok ? "bad" : "text-dim"}>{typeof state === "object" ? state.text : ""}</span>;
