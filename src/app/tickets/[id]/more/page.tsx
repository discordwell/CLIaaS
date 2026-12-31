import { headers } from "next/headers";
import { redirect } from "next/navigation";
import More from "@/components/inbox/More";
import { SAMPLE_HEADER } from "@/lib/desk/sample-id";
import { unfinishedOn } from "@/lib/features/unfinished";

export const metadata = { title: "Ticket" };

export default async function MorePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // None of this is part of the sample desk.
  if ((await headers()).has(SAMPLE_HEADER)) redirect(`/tickets/${id}`);
  return <More key={id} id={id} database={!!process.env.DATABASE_URL} objects={unfinishedOn()} />;
}
