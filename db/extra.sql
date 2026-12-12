-- 增量表（不改动 db/schema.sql 已定稿的 8 张核心表）
-- 幂等键：BUILD.md 4.1 指定；卡池运营元数据：给"分级卡池"提供展示层字段。

CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id      INTEGER NOT NULL,
  key          TEXT    NOT NULL,
  endpoint     TEXT    NOT NULL DEFAULT '',
  request_hash TEXT    NOT NULL DEFAULT '',
  response     TEXT    NOT NULL,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS pool_meta (
  pool_id    INTEGER PRIMARY KEY REFERENCES pools(id),
  tier       TEXT    NOT NULL DEFAULT 'standard'
             CHECK (tier IN ('starter', 'standard', 'premium', 'legend')),
  tier_name  TEXT    NOT NULL DEFAULT '进阶',
  tagline    TEXT,
  accent     TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);
