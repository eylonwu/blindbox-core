-- 盲盒抽卡系统 · 表结构
-- 目标库：SQLite（开发）。生产切 PostgreSQL 时见 BUILD.md「换库」一节。
--
-- 【施工约束】本文件的既有表与约束保持仓库原样，不得改动。
-- 唯一新增：idempotency_keys（BUILD.md 4.1 已给出的 DDL），用于防重复扣库存。
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  phone         TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  nickname      TEXT    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS series (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  code      TEXT    NOT NULL UNIQUE,
  title     TEXT    NOT NULL,
  theme     TEXT,
  cover_url TEXT,
  status    TEXT    NOT NULL DEFAULT 'draft'
            CHECK (status IN ('draft', 'active', 'archived'))
);

CREATE TABLE IF NOT EXISTS heroes (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  series_id INTEGER NOT NULL REFERENCES series(id),
  code      TEXT    NOT NULL,                -- 卡面编号，如 NO.001
  name      TEXT    NOT NULL,
  rarity    TEXT    NOT NULL CHECK (rarity IN ('N', 'R', 'SR', 'SSR')),
  title     TEXT,
  quote     TEXT,
  image_url TEXT,
  UNIQUE (series_id, code)
);

CREATE INDEX IF NOT EXISTS idx_heroes_series ON heroes(series_id, rarity);

CREATE TABLE IF NOT EXISTS pools (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  series_id   INTEGER NOT NULL REFERENCES series(id),
  code        TEXT    NOT NULL UNIQUE,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  -- 连续 pity_limit 抽未出 SR+ 时，第 pity_limit 抽强制 SR+（见 draw.js 注释）
  pity_limit  INTEGER NOT NULL DEFAULT 60 CHECK (pity_limit > 0),
  status      TEXT    NOT NULL DEFAULT 'draft'
              CHECK (status IN ('draft', 'active', 'paused', 'closed'))
);

CREATE TABLE IF NOT EXISTS pool_items (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  pool_id INTEGER NOT NULL REFERENCES pools(id),
  hero_id INTEGER NOT NULL REFERENCES heroes(id),
  weight  INTEGER NOT NULL CHECK (weight > 0),   -- 权重，整数；不用小数避免浮点误差
  stock   INTEGER NOT NULL CHECK (stock >= 0),   -- 最后一道防线：写错也写不成负数
  UNIQUE (pool_id, hero_id)
);

CREATE INDEX IF NOT EXISTS idx_pool_items_pool ON pool_items(pool_id, stock);

CREATE TABLE IF NOT EXISTS user_cards (
  user_id  INTEGER NOT NULL REFERENCES users(id),
  hero_id  INTEGER NOT NULL REFERENCES heroes(id),
  count    INTEGER NOT NULL DEFAULT 1 CHECK (count > 0),
  first_at TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, hero_id)
);

CREATE TABLE IF NOT EXISTS pity_counters (
  user_id    INTEGER NOT NULL REFERENCES users(id),
  pool_id    INTEGER NOT NULL REFERENCES pools(id),
  since_sr   INTEGER NOT NULL DEFAULT 0 CHECK (since_sr >= 0),
  updated_at TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, pool_id)
);

CREATE TABLE IF NOT EXISTS draw_logs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id),
  pool_id         INTEGER NOT NULL REFERENCES pools(id),
  pool_item_id    INTEGER NOT NULL REFERENCES pool_items(id),
  hero_id         INTEGER NOT NULL REFERENCES heroes(id),
  rarity          TEXT    NOT NULL,
  roll            INTEGER NOT NULL,            -- 加权抽样的随机数，复算用
  pity_roll       INTEGER,                     -- 触发保底时用的随机数，未触发为 NULL
  weight_total    INTEGER NOT NULL,            -- 当时权重总和
  weight_snapshot TEXT    NOT NULL,            -- JSON 候选快照，复算用
  pity_applied    INTEGER NOT NULL DEFAULT 0 CHECK (pity_applied IN (0, 1)),
  cost_cents      INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_draw_logs_user ON draw_logs(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_draw_logs_pool ON draw_logs(pool_id, created_at);

-- 新增：幂等键（BUILD.md 4.1）。查 key 必须与抽卡在同一事务内，否则挡不住并发重放。
CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id    INTEGER NOT NULL,
  key        TEXT    NOT NULL,
  response   TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, key)
);
