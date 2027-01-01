-- Migration 0036: Columns that a database from before the numbered steps has in another shape than src/db/schema.ts.
-- Only tables that such a database never used. Each line may run again.

ALTER TABLE routing_log ALTER COLUMN ticket_id DROP NOT NULL;
ALTER TABLE routing_log ALTER COLUMN ticket_id TYPE UUID USING ticket_id::text::uuid;
ALTER TABLE routing_log ALTER COLUMN duration_ms DROP NOT NULL, ALTER COLUMN duration_ms DROP DEFAULT;
ALTER TABLE routing_log ALTER COLUMN reasoning DROP NOT NULL, ALTER COLUMN reasoning DROP DEFAULT;
ALTER TABLE routing_log ALTER COLUMN matched_skills DROP NOT NULL;
ALTER TABLE routing_log ALTER COLUMN scores DROP NOT NULL;
ALTER TABLE routing_rules ALTER COLUMN target_id TYPE UUID USING target_id::text::uuid;

ALTER TABLE agent_capacity_rules ALTER COLUMN channel_type TYPE channel_type USING channel_type::text::channel_type;
ALTER TABLE agent_capacity_rules ALTER COLUMN max_concurrent SET DEFAULT 10;
ALTER TABLE agent_skills ALTER COLUMN proficiency DROP DEFAULT;
ALTER TABLE agent_skills ALTER COLUMN proficiency TYPE INTEGER USING proficiency::integer;
ALTER TABLE agent_skills ALTER COLUMN proficiency SET DEFAULT 100;

ALTER TABLE ai_resolutions ALTER COLUMN confidence DROP DEFAULT;
UPDATE ai_resolutions SET kb_articles_used = '{}' WHERE kb_articles_used IS NULL;
ALTER TABLE ai_resolutions ALTER COLUMN kb_articles_used SET NOT NULL;
UPDATE kb_articles SET created_at = now() WHERE created_at IS NULL;
ALTER TABLE kb_articles ALTER COLUMN created_at SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS survey_responses_token_idx ON survey_responses (token);
