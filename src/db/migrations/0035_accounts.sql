-- Migration 0035: Accounts and the customer's side: an address for each desk, sessions that can be ended, links that open once

ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS slug TEXT;
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS former_slugs TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE workspaces ADD COLUMN IF NOT EXISTS url TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS workspaces_slug_idx ON workspaces (slug);

ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS link_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS link_until TIMESTAMPTZ;

-- A ticket that a teammate typed in
ALTER TYPE channel_type ADD VALUE IF NOT EXISTS 'manual';
