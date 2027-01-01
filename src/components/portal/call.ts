/** For the customer's pages: asks the desk whose pages these are. Null: nobody is signed in. */
export async function call<T>(desk: string, path: string, body?: unknown): Promise<T | null> {
  const url = `/api/portal/${path}${path.includes("?") ? "&" : "?"}desk=${encodeURIComponent(desk)}`;
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined).catch(() => null);
  if (!res) throw new Error("No connection. Try again.");
  if (res.status === 401) return null;
  const answer = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !answer) throw new Error(answer?.error ?? "That did not work. Try again.");
  return answer;
}

export const STATUS: Record<string, string> = { open: "we are on it", pending: "waits for you", on_hold: "on hold", solved: "solved", closed: "closed" };
