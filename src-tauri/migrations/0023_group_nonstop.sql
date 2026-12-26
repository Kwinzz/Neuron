-- 24/7 work. nonstop: 0 off, 1 on, 2 paused by the user. quota_limit: percentage of a subscription window from which a
-- participant rests until its reset. briefed: 0 for a chat turned into a participant, not told about the group yet.
ALTER TABLE group_chats ADD COLUMN nonstop INTEGER NOT NULL DEFAULT 0;
ALTER TABLE group_chats ADD COLUMN nonstop_since INTEGER;
ALTER TABLE group_chats ADD COLUMN goal TEXT NOT NULL DEFAULT '';
ALTER TABLE group_chats ADD COLUMN quota_limit INTEGER NOT NULL DEFAULT 95;
ALTER TABLE group_members ADD COLUMN briefed INTEGER NOT NULL DEFAULT 1;
-- Why it isn't at work, and until when (quota | error | idle). NULL: it works, or the group isn't in 24/7 mode.
ALTER TABLE group_members ADD COLUMN rest_reason TEXT;
ALTER TABLE group_members ADD COLUMN rest_until INTEGER NOT NULL DEFAULT 0;
