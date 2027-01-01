-- Migration 0033: An answer waits on the desk for the seconds in which it can be taken back, and keeps how it went on

ALTER TABLE tickets ADD COLUMN IF NOT EXISTS outgoing JSONB;
CREATE INDEX IF NOT EXISTS tickets_outgoing_idx ON tickets (workspace_id) WHERE outgoing IS NOT NULL;

ALTER TABLE messages ADD COLUMN IF NOT EXISTS delivery JSONB;
