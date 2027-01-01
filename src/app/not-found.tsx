import type { Metadata } from "next";
import Link from "next/link";
import { homeOf, visitorId } from "@/lib/desk/visit";

export const metadata: Metadata = { title: "Not found" };

/** Also strangers and customers get lost: the inbox is only offered to whoever has one. */
export default async function NotFound() {
  const desk = (await visitorId()) || (await homeOf());
  return (
    <div className="page">
      <h1>There is no such page</h1>
      <p className="mt-1.5 max-w-[52ch] text-dim">It was moved or deleted, or the address has a typing mistake.</p>
      <div className="mt-4 flex gap-2"><Link className="btn btn-main" href={desk ? "/tickets" : "/"}>{desk ? "Inbox" : "Start page"}</Link></div>
    </div>
  );
}
