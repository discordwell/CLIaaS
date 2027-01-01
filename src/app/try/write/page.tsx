import type { Metadata } from "next";
import { redirect } from "next/navigation";
import CustomerFrame from "@/components/sample/CustomerFrame";
import { WriteNew } from "@/components/sample/CustomerSide";
import { sampleDesk } from "@/lib/desk/sample";
import { VISITOR_AT, inventedName, isVisitor, visitorId } from "@/lib/desk/visit";
import { whoAnswers } from "@/lib/desk/sample-model";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Write to Spokeday" };

export default async function WritePage() {
  const id = await visitorId();
  if (!id) redirect("/try");
  const before = (await sampleDesk(id).rows()).find((t) => isVisitor(t.requester) && t.requester.name !== inventedName(id));
  const { model } = await whoAnswers(id);
  return (
    <CustomerFrame sees="You are the customer now" back="/tickets">
      <h1 className="text-3xl font-bold tracking-tight">Write to Spokeday</h1>
      <p className="mb-8 mt-2 text-zinc-600">They make booking software for bike workshops.</p>
      <WriteNew invented={inventedName(id)} at={VISITOR_AT} known={before?.requester.name ?? ""} />
      {model && <p className="mt-6 text-zinc-600">{model} answers. What you write here goes to its maker, so no real names of customers, please.</p>}
    </CustomerFrame>
  );
}
