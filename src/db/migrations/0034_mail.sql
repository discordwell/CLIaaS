-- Migration 0034: A mailbox per desk (src/lib/mail): what came, what went out, and the files that came along

ALTER TABLE messages ADD COLUMN IF NOT EXISTS mail JSONB;

CREATE TABLE IF NOT EXISTS file_contents (
  id UUID PRIMARY KEY,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  bytes BYTEA NOT NULL
);

CREATE TABLE IF NOT EXISTS mailboxes (
  workspace_id UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  key TEXT NOT NULL UNIQUE,
  settings JSONB NOT NULL,
  connection JSONB,
  reading JSONB,
  reader TEXT,
  reader_until TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS mails (
  id UUID NOT NULL,
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  ticket_id UUID REFERENCES tickets(id) ON DELETE SET NULL,
  left_out TEXT,
  detail JSONB NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX IF NOT EXISTS mails_message_idx ON mails (workspace_id, message_id);
CREATE INDEX IF NOT EXISTS mails_ticket_idx ON mails (ticket_id);
CREATE INDEX IF NOT EXISTS mails_at_idx ON mails (workspace_id, at);

ALTER TABLE file_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE file_contents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation_file_contents ON file_contents;
CREATE POLICY workspace_isolation_file_contents ON file_contents
  USING (workspace_id = current_setting('app.current_workspace_id', true)::uuid);

ALTER TABLE mailboxes ENABLE ROW LEVEL SECURITY;
ALTER TABLE mailboxes FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation_mailboxes ON mailboxes;
CREATE POLICY workspace_isolation_mailboxes ON mailboxes
  USING (workspace_id = current_setting('app.current_workspace_id', true)::uuid);

ALTER TABLE mails ENABLE ROW LEVEL SECURITY;
ALTER TABLE mails FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspace_isolation_mails ON mails;
CREATE POLICY workspace_isolation_mails ON mails
  USING (workspace_id = current_setting('app.current_workspace_id', true)::uuid);
