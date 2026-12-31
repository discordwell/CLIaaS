import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <div className="page">
      <h1>There is no such page</h1>
      <p className="mt-1.5 max-w-[52ch] text-dim">It was moved or deleted, or the address has a typing mistake.</p>
      <div className="mt-4 flex gap-2"><Link className="btn btn-main" href="/tickets">Inbox</Link></div>
    </div>
  );
}
