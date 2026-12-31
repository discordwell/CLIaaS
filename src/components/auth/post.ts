/** Sends one of the forms of the way in. Either the answer or what to tell the person. */
export async function post<T>(url: string, body: unknown): Promise<{ answer?: T; error?: string }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!res) return { error: "No connection. Try again." };
  const answer = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  return res.ok && answer ? { answer } : { error: answer?.error ?? "That did not work. Try again." };
}
