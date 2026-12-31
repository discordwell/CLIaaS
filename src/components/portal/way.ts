import { cookies } from "next/headers";
import { mailStatus } from "@/lib/email/status";
import { PORTAL_COOKIE_NAME, verify } from "@/lib/portal/cookie";

/** Can a customer get a link? Outside production it is shown instead of mailed. */
export const linkWorks = (): boolean => !!mailStatus().out || process.env.NODE_ENV !== "production";

export async function signedIn(): Promise<boolean> {
  const cookie = (await cookies()).get(PORTAL_COOKIE_NAME)?.value;
  return !!cookie && !!verify(cookie);
}
