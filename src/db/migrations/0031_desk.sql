-- Migration 0031: The desk (src/lib/desk): what happened on a ticket, by whom, and why

ALTER TABLE tickets ADD COLUMN IF NOT EXISTS number INTEGER;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS agent_assignee TEXT;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS claim JSONB;
ALTER TABLE tickets ADD COLUMN IF NOT EXISTS handoff JSONB;
CREATE INDEX IF NOT EXISTS tickets_workspace_updated_idx ON tickets (workspace_id, updated_at);

ALTER TABLE messages ADD COLUMN IF NOT EXISTS author_name TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS approved_by TEXT;

CREATE TABLE IF NOT EXISTS desk_events (
  seq BIGSERIAL PRIMARY KEY,
  id UUID NOT NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id),
  ticket_id UUID NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  actor JSONB NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}',
  at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS desk_events_ticket_idx ON desk_events (ticket_id, seq);
CREATE INDEX IF NOT EXISTS desk_events_workspace_idx ON desk_events (workspace_id, seq);

ALTER TABLE desk_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE desk_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation_desk_events ON desk_events;
CREATE POLICY workspace_isolation_desk_events ON desk_events
  USING (workspace_id = current_setting('app.current_workspace_id', true)::uuid);
