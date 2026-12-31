import type { Metadata } from "next";
import { redirect } from "next/navigation";
import CustomerFrame from "@/components/sample/CustomerFrame";
import { WriteNew } from "@/components/sample/CustomerSide";
import { VISITOR, visitorId } from "@/lib/desk/visit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Write to Spokeday" };

export default async function WritePage() {
  if (!(await visitorId())) redirect("/try");
  return (
    <CustomerFrame sees="You are the customer now" back="/tickets">
      <h1 className="text-3xl font-bold tracking-tight">Write to Spokeday</h1>
      <p className="mb-8 mt-2 text-zinc-600">They make booking software for bike workshops.</p>
      <WriteNew requester={VISITOR} />
    </CustomerFrame>
  );
}
