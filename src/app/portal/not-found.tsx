import type { Metadata } from "next";

export const metadata: Metadata = { title: "Not found" };

/** No desk has this address. A customer stands here: nothing leads to anybody's inbox, and no list of companies. */
export default function NoSuchDesk() {
  return (
    <main className="page !mx-auto !max-w-[760px] !px-5">
      <h1>There is no help page at this address</h1>
      <p className="mt-1.5 max-w-[56ch] text-dim">Look again at the address, or ask the company for theirs: it ends with a short name, like /portal/their-name.</p>
    </main>
  );
}
