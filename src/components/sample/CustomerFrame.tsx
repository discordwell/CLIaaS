import Link from "next/link";

/** Around the customer's pages: whose eyes these are, and the way back. */
export default function CustomerFrame({ sees, back, children }: { sees: string; back: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white text-zinc-950">
      <div className="flex items-center gap-x-4 border-b border-zinc-300 bg-zinc-100 px-4 py-1 text-[13px] leading-8">
        <p className="mr-auto min-w-0 truncate"><b className="font-semibold">{sees}</b></p>
        <Link href={back} className="whitespace-nowrap bg-zinc-950 px-3 font-medium text-white hover:bg-zinc-700">Back to the desk</Link>
      </div>
      <main className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12">{children}</main>
    </div>
  );
}
