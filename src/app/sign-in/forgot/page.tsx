import type { Metadata } from "next";
import Link from "next/link";
import AuthFrame, { NoAccounts } from "@/components/auth/AuthFrame";
import Forgot from "@/components/auth/Forgot";
import { mailStatus } from "@/lib/email/status";

export const metadata: Metadata = { title: "Forgot password" };
export const dynamic = "force-dynamic";

export default function ForgotPage() {
  if (!process.env.DATABASE_URL) return <NoAccounts />;
  const mails = !!mailStatus().out;
  return (
    <AuthFrame title="Forgot password" foot={<Link href="/sign-in" className="link text-ink">Back to sign in</Link>}>
      {mails ? <Forgot /> : <p className="mt-3">This installation sends no mail of its own, so somebody makes a new sign-in link for you and passes it on.</p>}
      <section className={mails ? "mt-8 border-t border-hair pt-4" : "mt-6"}>
        {mails && <h2 className="font-semibold text-ink">No mail arrives?</h2>}
        <dl className={`grid gap-4 ${mails ? "mt-2" : ""}`}>
          <div><dt className="font-medium text-ink">You work in the team</dt><dd className="text-dim">Ask an admin. They make the link under Settings, Team.</dd></div>
          <div>
            <dt className="font-medium text-ink">You are the owner</dt>
            <dd className="text-dim">
              Ask another owner; an admin cannot do it for you. Is there none, whoever runs the program makes the link, in its folder:
              <span className="mono mt-2 block overflow-x-auto whitespace-nowrap border border-hair px-3 py-2 text-ink">pnpm cliaas sign-in-link you@company.com</span>
            </dd>
          </div>
        </dl>
      </section>
    </AuthFrame>
  );
}
