-- Usage of paired hosts merged into this device's dashboard, chosen host by host (see src/usage_sync.rs).
ALTER TABLE remote_hosts ADD COLUMN merge_usage INTEGER NOT NULL DEFAULT 0;
ALTER TABLE remote_hosts ADD COLUMN usage_synced_at INTEGER; -- NULL = nothing copied yet

-- Copy of what each merged host consumed itself, summed by 15-minute slice and agent.
CREATE TABLE remote_usage (
    device_id          TEXT NOT NULL REFERENCES remote_hosts(node_id) ON DELETE CASCADE,
    agent              TEXT NOT NULL,
    input_tokens       INTEGER NOT NULL,
    output_tokens      INTEGER NOT NULL,
    cache_read_tokens  INTEGER NOT NULL,
    cache_write_tokens INTEGER NOT NULL,
    cost_usd           REAL NOT NULL,
    turns              INTEGER NOT NULL,
    ts                 INTEGER NOT NULL  -- first usage of the slice
);
CREATE INDEX idx_remote_usage_device_ts ON remote_usage(device_id, ts);
CREATE INDEX idx_remote_usage_ts ON remote_usage(ts);

-- This device (`device_id` NULL) and the merged hosts. Only the dashboard reads it: what this device sends to
-- others comes from `usage_effective`, so two devices merging each other never count anything twice.
CREATE VIEW usage_merged AS
SELECT NULL AS device_id, agent, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd,
       1 AS turns, ts
FROM usage_effective
UNION ALL
SELECT device_id, agent, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, turns, ts
FROM remote_usage;
