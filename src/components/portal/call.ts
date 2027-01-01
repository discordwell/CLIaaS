/** For the customer's pages: asks the desk whose pages these are. Null: nobody is signed in. */
export async function call<T>(desk: string, path: string, body?: unknown): Promise<T | null> {
  const json = body && !(body instanceof FormData) ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { body: body as FormData };
  const res = await fetch(portalUrl(desk, path), body ? { method: "POST", ...json } : undefined).catch(() => null);
  if (!res) throw new Error("No connection. Try again.");
  if (res.status === 401) return null;
  const answer = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !answer) throw new Error(answer?.error ?? "That did not work. Try again.");
  return answer;
}

export const portalUrl = (desk: string, path: string): string => `/api/portal/${path}${path.includes("?") ? "&" : "?"}desk=${encodeURIComponent(desk)}`;

/** As a form only when there are files. */
export function withFiles(fields: Record<string, string>, files: File[]): FormData | Record<string, string> {
  if (!files.length) return fields;
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  for (const file of files) form.append("files", file);
  return form;
}

export const STATUS: Record<string, string> = { open: "we are on it", pending: "waits for you", on_hold: "on hold", solved: "solved", closed: "closed" };
