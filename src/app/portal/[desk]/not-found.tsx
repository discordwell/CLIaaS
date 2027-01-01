import type { Metadata } from "next";

export const metadata: Metadata = { title: "Not found" };

/** The ways on are in the bar above. */
export default function NotFound() {
  return <><h1>There is no such page</h1><p className="mt-1.5 max-w-[56ch] text-dim">It was moved or deleted, or the address has a typing mistake. Look through the articles, or write to us.</p></>;
}
