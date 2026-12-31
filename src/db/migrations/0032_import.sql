-- Migration 0032: Imports from files (src/lib/import): what came with which import, and the way back

ALTER TYPE provider ADD VALUE IF NOT EXISTS 'gorgias';
ALTER TYPE provider ADD VALUE IF NOT EXISTS 'front';
ALTER TYPE provider ADD VALUE IF NOT EXISTS 'file';

ALTER TABLE external_objects ADD COLUMN IF NOT EXISTS import_job_id UUID;
CREATE INDEX IF NOT EXISTS external_objects_import_idx ON external_objects (import_job_id);

ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS report JSONB;
ALTER TABLE import_jobs ADD COLUMN IF NOT EXISTS undo JSONB;

-- Taking an import out deletes many people and tags at once: Postgres looks for what still hangs on each.
CREATE INDEX IF NOT EXISTS tickets_requester_idx ON tickets (requester_id);
CREATE INDEX IF NOT EXISTS customers_org_idx ON customers (org_id);
CREATE INDEX IF NOT EXISTS ticket_tags_tag_idx ON ticket_tags (tag_id);
CREATE INDEX IF NOT EXISTS attachments_message_idx ON attachments (message_id);
