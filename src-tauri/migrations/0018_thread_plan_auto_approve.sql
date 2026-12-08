-- Persisted opt-in for auto-approving non-interactive inspection tools (e.g. Bash, MCP) while a chat stays in Plan mode.
ALTER TABLE threads ADD COLUMN plan_auto_approve INTEGER NOT NULL DEFAULT 0;
