"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Said, send, type State } from "./form";

function ToCopy({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      <input className="input mono min-w-0 flex-1 basis-64" readOnly value={text} onFocus={(e) => e.target.select()} aria-label={label} />
      <button className="btn" onClick={async () => { await navigator.clipboard.writeText(text).catch(() => null); setCopied(true); setTimeout(() => setCopied(false), 2_000); }}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

const inHtml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** `short` is what an admin may change; a desk of plain files has only the one address. */
export default function PortalAddress({ slug, short, company }: { slug: string; short: boolean; company: string | null }) {
  const router = useRouter();
  const [origin, setOrigin] = useState("");
  const [wish, setWish] = useState(slug);
  const [state, setState] = useState<State>("");
  useEffect(() => setOrigin(window.location.origin), []);
  const url = `${origin}/portal/${slug}`;

  return (
    <>
      <p className="mt-1 max-w-[62ch] text-dim">Here your customers read your articles, write to you and follow their tickets. They need no account.</p>
      <section className="!mt-6 max-w-[620px]">
        <h2>Address</h2>
        <ToCopy label="Address of the customer portal" text={url} />
        <p className="mt-2"><Link className="link" href={`/portal/${slug}`} target="_blank">Look at it</Link></p>
      </section>
      <section className="max-w-[620px]">
        <h2>On your own website</h2>
        <p className="text-dim">Put this where the link should be:</p>
        <ToCopy label="Link for your website, as HTML" text={`<a href="${inHtml(url)}">Help and contact</a>`} />
      </section>
      {short && (
        <section className="max-w-[420px]">
          <h2>Short name</h2>
          <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); setState("busy"); setState(await send("/api/workspace", "PATCH", { slug: wish })); router.refresh(); }}>
            <label className="field"><span>The end of the address. Links to the old one still work.</span><input className="input mono" value={wish} onChange={(e) => { setWish(e.target.value.toLowerCase().replace(/\s+/g, "-")); setState(""); }} required maxLength={40} autoCapitalize="none" spellCheck={false} aria-label={`Short name of ${company ?? "the desk"}`} /></label>
            <div className="flex items-center gap-3"><button className="btn btn-main" disabled={state === "busy" || !wish.trim() || wish === slug}>Save</button><Said state={state} /></div>
          </form>
        </section>
      )}
    </>
  );
}
