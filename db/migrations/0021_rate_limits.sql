-- 0021 Rate limits kept in Postgres, so every app process (and every server
-- behind a load balancer) counts the same attempts. One row per bucket, key
-- and fixed time window. The key is a hash (an email or an IP is never kept
-- in clear). Not per organization, so no row level security: the app reads and
-- writes it only through src/server/kernel/rate-limit.ts.
CREATE TABLE rate_limit_counters (
  bucket       text        NOT NULL,
  key_hash     text        NOT NULL,
  window_start timestamptz NOT NULL,
  hits         integer     NOT NULL DEFAULT 0 CHECK (hits >= 0),
  expires_at   timestamptz NOT NULL,
  PRIMARY KEY (bucket, key_hash, window_start)
);
CREATE INDEX rate_limit_counters_expiry_idx ON rate_limit_counters (expires_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON rate_limit_counters TO lafta_app;
