import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import Page from "@/components/Page";
import { mailStatus } from "@/lib/email/status";

export const metadata: Metadata = { title: "E-mail" };
export const dynamic = "force-dynamic";

export default async function EmailPage() {
  const mail = mailStatus();
  const sent = await headers();
  const address = `${sent.get("x-forwarded-proto") ?? "http"}://${sent.get("x-forwarded-host") ?? sent.get("host")}/api/email/inbound`;
  return (
    <Page title="E-mail" back={{ href: "/settings", name: "Settings" }}>
      <section className="!mt-6 max-w-[68ch]">
        <h2>Answers going out</h2>
        {mail.out ? <p>They go out by {mail.out} from <span className="mono text-ink">{mail.from}</span>.</p> : (
          <>
            <p>No mail is connected. Answers are stored on the ticket, and customers see them in the <Link className="link" href="/portal">customer portal</Link>.</p>
            <p className="mt-3 text-dim">Set one of these where the program runs, then start it again:</p>
            <dl className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-[110px_1fr]">
              <dt>SMTP</dt><dd className="mono text-ink">SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM</dd>
              <dt>Resend</dt><dd className="mono text-ink">RESEND_API_KEY, EMAIL_FROM</dd>
              <dt>SendGrid</dt><dd className="mono text-ink">SENDGRID_API_KEY, EMAIL_FROM</dd>
            </dl>
          </>
        )}
      </section>
      <section className="max-w-[68ch]">
        <h2>Tickets coming in</h2>
        <p>Let your mail provider pass incoming mail on to this address. SendGrid and Postmark call it “inbound parse”. A mail becomes a ticket, an answer to one of yours lands on its ticket.</p>
        <p className="mono mt-3 overflow-x-auto border border-hair px-3 py-2 text-ink">{address}</p>
      </section>
    </Page>
  );
}
