-- Calls: data relayed through Cloudflare TURN this month (reported by the
-- phones after each call). Calls stop at 950 GB so the free 1,000 GB is never passed.
CREATE TABLE turn_usage (
  month  TEXT PRIMARY KEY,           -- 'YYYY-MM' (UTC)
  bytes  BIGINT NOT NULL DEFAULT 0,
  calls  INTEGER NOT NULL DEFAULT 0
);
