'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { openDb } = require('../src/db');
const { createDrawService } = require('../src/draw');
const { seedIfEmpty } = require('../src/seed');
const { seed } = require('./helpers');

test('种子数据：3 系列 24 角色 6 卡池，权重合计与公示一致', () => {
  const db = openDb(':memory:');
  seedIfEmpty(db, () => 'x');

  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM series').get().n, 3);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM heroes').get().n, 24);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM pools').get().n, 6);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM pool_items').get().n, 48);

  const rows = db.prepare(`
    SELECT p.code, h.rarity, SUM(pi.weight) AS w
    FROM pool_items pi
    JOIN pools p ON p.id = pi.pool_id
    JOIN heroes h ON h.id = pi.hero_id
    GROUP BY p.code, h.rarity
  `).all();

  const byPool = {};
  for (const row of rows) {
    byPool[row.code] = byPool[row.code] || {};
    byPool[row.code][row.rarity] = row.w;
  }

  for (const code of ['OP-STD', 'XX-STD', 'JY-STD']) {
    const pool = byPool[code];
    const total = Object.values(pool).reduce((sum, v) => sum + v, 0);
    assert.ok(Math.abs(pool.N / total - 0.7) < 0.001, `${code} N 权重应为 70%`);
    assert.ok(Math.abs(pool.R / total - 0.2) < 0.001, `${code} R 权重应为 20%`);
    assert.ok(Math.abs(pool.SR / total - 0.08) < 0.001, `${code} SR 权重应为 8%`);
    assert.ok(Math.abs(pool.SSR / total - 0.02) < 0.001, `${code} SSR 权重应为 2%`);
  }
});

test('种子重复执行不会重复写入', () => {
  const db = openDb(':memory:');
  seedIfEmpty(db, () => 'x');
  seedIfEmpty(db, () => 'x');
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM heroes').get().n, 24);
});

test('幂等键：同一 key 只会有一次占位', () => {
  const db = openDb(':memory:');
  const ids = seed(db);
  const svc = createDrawService(db);

  db.prepare('INSERT INTO idempotency_keys (user_id, key, response) VALUES (?, ?, ?)')
    .run(ids.userId, 'k1', '');
  assert.throws(
    () => db.prepare('INSERT INTO idempotency_keys (user_id, key, response) VALUES (?, ?, ?)')
      .run(ids.userId, 'k1', ''),
    /UNIQUE|PRIMARY/i,
  );
  assert.strictEqual(svc.draw(ids.userId, ids.poolId).hero.id > 0, true);
});

test('卡池公示：配置概率与实时概率合计均为 100', () => {
  const db = openDb(':memory:');
  seedIfEmpty(db, () => 'x');
  const svc = createDrawService(db);
  const desc = svc.describePool(1);
  const configured = desc.items.reduce((sum, i) => sum + i.pctConfigured, 0);
  const live = desc.items.reduce((sum, i) => sum + i.pctLive, 0);
  assert.ok(Math.abs(configured - 100) < 0.05, `配置概率合计 ${configured}`);
  assert.ok(Math.abs(live - 100) < 0.05, `实时概率合计 ${live}`);
});
