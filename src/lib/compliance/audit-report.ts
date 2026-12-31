/**
 * Audit evidence export: collects login events, data access records,
 * changes, and automation executions into a structured JSON report.
 */

import { getAuditLog } from '@/lib/automation/executor';
import { listResolutions } from '@/lib/ai/store';

export interface AuditReportSection {
  type: string;
  count: number;
  entries: Record<string, unknown>[];
}

export interface AuditReport {
  generatedAt: string;
  generatedBy: string;
  sections: AuditReportSection[];
  summary: {
    totalEvents: number;
    automationExecutions: number;
    aiResolutions: number;
  };
}

export async function generateAuditReport(generatedBy = 'system', workspaceId?: string): Promise<AuditReport> {
  const automationLog = getAuditLog();
  const drafts = await listResolutions({ workspaceId, limit: 200 });

  const sections: AuditReportSection[] = [];

  // Automation executions
  sections.push({
    type: 'automation_executions',
    count: automationLog.length,
    entries: automationLog.map(entry => ({
      id: entry.id,
      ruleId: entry.ruleId,
      ruleName: entry.ruleName,
      ticketId: entry.ticketId,
      event: entry.event,
      actions: entry.actions,
      timestamp: entry.timestamp,
      dryRun: entry.dryRun,
    })),
  });

  // AI resolutions
  sections.push({
    type: 'ai_resolutions',
    count: drafts.total,
    entries: drafts.records.map(r => ({
      ticketId: r.ticketId,
      status: r.status,
      confidence: r.confidence,
      reviewedBy: r.reviewedBy,
      reviewedAt: r.reviewedAt,
      kbArticlesUsed: r.kbArticlesUsed,
    })),
  });

  // DB audit events (if available)
  if (process.env.DATABASE_URL) {
    try {
      const { db } = await import('@/db');
      const schema = await import('@/db/schema');
      const { desc } = await import('drizzle-orm');

      const dbEvents = await db
        .select()
        .from(schema.auditEntries)
        .orderBy(desc(schema.auditEntries.timestamp))
        .limit(500);

      sections.push({
        type: 'audit_log_entries',
        count: dbEvents.length,
        entries: dbEvents.map(e => ({
          id: e.id,
          timestamp: e.timestamp,
          userId: e.userId,
          userName: e.userName,
          action: e.action,
          resource: e.resource,
          resourceId: e.resourceId,
        })),
      });
    } catch {
      // DB unavailable, skip
    }
  }

  const totalEvents = sections.reduce((sum, s) => sum + s.count, 0);

  return {
    generatedAt: new Date().toISOString(),
    generatedBy,
    sections,
    summary: {
      totalEvents,
      automationExecutions: automationLog.length,
      aiResolutions: drafts.total,
    },
  };
}
