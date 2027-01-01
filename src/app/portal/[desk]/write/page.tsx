import type { Metadata } from "next";
import { cookies } from "next/headers";
import Write from "@/components/portal/Write";
import { PORTAL_COOKIE_NAME, verify } from "@/lib/portal/cookie";

export const metadata: Metadata = { title: "Write to us" };
export const dynamic = "force-dynamic";

export default async function WritePage({ params }: { params: Promise<{ desk: string }> }) {
  const cookie = (await cookies()).get(PORTAL_COOKIE_NAME)?.value;
  return <Write desk={(await params).desk} title="Write to us" knownAs={(cookie && verify(cookie)) || undefined} />;
}
