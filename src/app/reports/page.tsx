import type { Metadata } from "next";
import Reports from "@/components/reports/Reports";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const days = Number((await searchParams).days);
  return <Reports start={[1, 7, 30, 90].includes(days) ? days : 7} />;
}
