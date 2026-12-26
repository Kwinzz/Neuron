-- Continuous work: until then (Unix ms), a group that has nothing left to do starts another round. NULL: off.
ALTER TABLE group_chats ADD COLUMN work_until INTEGER;
