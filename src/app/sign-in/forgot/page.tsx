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
      {mails ? <Forgot /> : (
        <>
          <p className="mt-3">Ask an admin of your team. Under Settings, Team they make a new sign-in link for you, and you choose a password.</p>
          <p className="mt-3 text-dim">It cannot come by mail: this installation is not connected to a mail server.</p>
        </>
      )}
      <section className="mt-8 border-t border-hair pt-4">
        <h2 className="font-semibold text-ink">Nobody else is an admin?</h2>
        <p className="mt-1 text-dim">Whoever runs the server makes the link there, in the folder of the program:</p>
        <p className="mono mt-2 overflow-x-auto whitespace-nowrap border border-hair px-3 py-2 text-ink">pnpm cliaas sign-in-link you@company.com</p>
      </section>
    </AuthFrame>
  );
}
