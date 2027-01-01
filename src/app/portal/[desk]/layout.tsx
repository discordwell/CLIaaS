import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Branded from "@/components/portal/Branded";
import { getBrandById } from "@/lib/brands";
import { portalDesk } from "@/lib/portal/desk";

interface Props { params: Promise<{ desk: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const name = (await portalDesk((await params).desk))?.name;
  return { title: { default: name ? `Help: ${name}` : "Help", template: `%s | ${name ?? "Help"}` } };
}

/** Around the pages a customer sees: whose they are, and three ways to go. */
export default async function DeskLayout({ params, children }: Props & { children: React.ReactNode }) {
  const desk = await portalDesk((await params).desk);
  if (!desk) notFound();
  const at = `/portal/${desk.slug}`;
  // Brands are kept in files and do not say whose they are: only where there is one desk.
  const branded = !desk.workspaceId && !!getBrandById("brand-main");
  return (
    <>
      <header className="border-b border-hair">
        <div className="mx-auto flex max-w-[760px] flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 text-[14px]">
          <Link href={at} className="mr-auto min-w-0 truncate font-bold text-ink max-sm:w-full">{desk.name ?? "Help"}</Link>
          <Link href={at} className="text-dim hover:text-ink">Articles</Link>
          <Link href={`${at}/write`} className="text-dim hover:text-ink">Write to us</Link>
          <Link href={`${at}/tickets`} className="text-dim hover:text-ink">Your tickets</Link>
        </div>
      </header>
      <main className="page !mx-auto !max-w-[760px] !px-5">{branded ? <Branded>{children}</Branded> : children}</main>
    </>
  );
}
