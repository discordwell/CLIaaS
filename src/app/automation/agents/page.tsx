import type { Metadata } from "next";
import Link from "next/link";
import AgentPolicy from "@/components/automation/AgentPolicy";
import HouseRules from "@/components/automation/HouseRules";
import Only from "@/components/Only";
import Page from "@/components/Page";
import { deskAndRight } from "@/lib/desk/page";
import { HOUSE_RULES } from "@/lib/desk/types";
import { AUTOMATION_TABS } from "../tabs";

export const metadata: Metadata = { title: "Agents" };
export const dynamic = "force-dynamic";

export default async function AgentsPage() {
  const { desk, mayChange } = await deskAndRight("automation:edit");
  const [policy, library, stats] = await Promise.all([desk.policy(), desk.store.library(), desk.stats(30, "UTC")]);
  const agents = stats.who.filter((w) => w.actor.kind === "agent");
  return (
    <Page title="Automation" tabs={AUTOMATION_TABS} at="/automation/agents">
      <section className="!mt-6">
        <h2>What agents may do</h2>
        <Only may={mayChange}><AgentPolicy policy={policy} /></Only>
      </section>
      <section>
        <h2>House rules</h2>
        <Only may={mayChange}><HouseRules article={library.find((a) => a.category === HOUSE_RULES)} /></Only>
      </section>
      <section>
        <h2>Agents on this desk</h2>
        {agents.length ? (
          <div className="overflow-x-auto"><table className="grid-table">
            <thead><tr><th className="w-full">Last 30 days</th><th className="num">Replies</th><th className="num">Sent as written</th><th className="num">Changed</th><th className="num">Rejected</th></tr></thead>
            <tbody>{agents.map((a) => <tr key={a.actor.name}><td className="text-agent">{a.actor.name}</td><td className="num">{a.replies}</td><td className="num">{a.asWritten}</td><td className="num">{a.edited}</td><td className="num">{a.rejected}</td></tr>)}</tbody>
          </table></div>
        ) : <p className="max-w-[60ch] text-dim">None has worked here in the last 30 days.</p>}
        <p className="mt-3 text-dim">Claude Code and other agents connect through the command line. <Link className="link" href="/docs#agents">How to connect one</Link></p>
      </section>
    </Page>
  );
}
