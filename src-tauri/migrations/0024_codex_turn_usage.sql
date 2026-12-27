-- `codex exec` reports the running total of its thread at each turn, and Neuron stored it as the usage of the turn:
-- the tokens and the cost of a chat grew much faster than what was used. Each turn gets back its own share: the
-- difference with the previous turn of the chat (same as 0008 for Claude Code). A lower total means a new thread:
-- kept as is. Turns that failed without usage (all zeros) don't count as a previous total.

WITH ordered AS (
    SELECT id,
           LAG(input_tokens) OVER w AS input,
           LAG(output_tokens) OVER w AS output,
           LAG(cache_read_tokens) OVER w AS cache_read,
           LAG(cache_write_tokens) OVER w AS cache_write,
           LAG(cost_usd) OVER w AS cost
    FROM token_usage
    WHERE source IS NULL AND agent = 'codex' AND thread_id IS NOT NULL
      AND input_tokens + output_tokens + cache_read_tokens + cache_write_tokens > 0
    WINDOW w AS (PARTITION BY thread_id ORDER BY ts, id)
)
UPDATE token_usage
SET input_tokens = token_usage.input_tokens - o.input,
    output_tokens = token_usage.output_tokens - o.output,
    cache_read_tokens = token_usage.cache_read_tokens - o.cache_read,
    cache_write_tokens = token_usage.cache_write_tokens - o.cache_write,
    cost_usd = MAX(token_usage.cost_usd - o.cost, 0.0)
FROM ordered o
WHERE token_usage.id = o.id AND o.input IS NOT NULL
  AND token_usage.input_tokens >= o.input AND token_usage.output_tokens >= o.output
  AND token_usage.cache_read_tokens >= o.cache_read AND token_usage.cache_write_tokens >= o.cache_write;

WITH turns AS (
    SELECT m.id, m.thread_id, m.seq,
           COALESCE(json_extract(m.meta_json, '$.usage.input'), 0) AS input,
           COALESCE(json_extract(m.meta_json, '$.usage.output'), 0) AS output,
           COALESCE(json_extract(m.meta_json, '$.usage.cacheRead'), 0) AS cache_read,
           COALESCE(json_extract(m.meta_json, '$.usage.cacheWrite'), 0) AS cache_write,
           COALESCE(json_extract(m.meta_json, '$.usage.costUsd'), 0.0) AS cost
    FROM messages m
    JOIN threads t ON t.id = m.thread_id
    WHERE m.role = 'turn' AND t.agent = 'codex' AND json_valid(m.meta_json)
      AND json_type(m.meta_json, '$.usage') = 'object'
),
ordered AS (
    SELECT id, input, output, cache_read, cache_write, cost,
           LAG(input) OVER w AS p_input,
           LAG(output) OVER w AS p_output,
           LAG(cache_read) OVER w AS p_cache_read,
           LAG(cache_write) OVER w AS p_cache_write,
           LAG(cost) OVER w AS p_cost
    FROM turns
    WHERE input + output + cache_read + cache_write > 0
    WINDOW w AS (PARTITION BY thread_id ORDER BY seq)
)
UPDATE messages
SET meta_json = json_set(messages.meta_json,
        '$.usage.input', o.input - o.p_input,
        '$.usage.output', o.output - o.p_output,
        '$.usage.cacheRead', o.cache_read - o.p_cache_read,
        '$.usage.cacheWrite', o.cache_write - o.p_cache_write,
        '$.usage.costUsd', MAX(o.cost - o.p_cost, 0.0))
FROM ordered o
WHERE messages.id = o.id AND o.p_input IS NOT NULL
  AND o.input >= o.p_input AND o.output >= o.p_output
  AND o.cache_read >= o.p_cache_read AND o.cache_write >= o.p_cache_write;
