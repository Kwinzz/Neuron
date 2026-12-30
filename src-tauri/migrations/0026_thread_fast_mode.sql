-- Claude Code fast mode asked for in this chat (billed extra: off by default), and what the CLI last reported about it
-- (JSON: state, reason, speed of the last answer).
ALTER TABLE threads ADD COLUMN fast_mode INTEGER NOT NULL DEFAULT 0;
ALTER TABLE threads ADD COLUMN fast_mode_report TEXT;
