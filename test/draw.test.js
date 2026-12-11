'use strict';
const test = require('node:test');
const assert = require('node:assert');

const { openDb } = require('../src/db');
const { createDrawService, DrawError, CODE } = require('../src/draw');
const { seed } = require('./helpers');

function setup(opts = {}, svcOpts = {}) {
  const db = openDb(':memory:');
  const ids = seed(db, opts);
  const svc = createDrawService(db, svcOpts);
  return { db, svc, ...ids };
}

test('I1 单抽：库存 -1、卡库 +1、审计 +1', () => {
  const { db, svc, userId, poolId } = setup();
  const before = db.prepare('SELECT SUM(stock) AS n FROM pool_items').get().n;

  const result = svc.draw(userId, poolId);

  assert.ok(result.hero.id > 0, '必须返回一张卡');
  assert.strictEqual(result.remaining, before - 1);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS c FROM draw_logs').get().c, 1);
  assert.strictEqual(db.prepare('SELECT count FROM user_cards').get().count, 1);
});

test('I2 权重分布与配置一致（10000 抽，4σ 容忍）', () => {
  const { svc, userId, poolId } = setup({ stock: 100000, pityLimit: 1000000000 });
  const TOTAL = 10000;
  const p = { N: 0.7, R: 0.2, SR: 0.08, SSR: 0.02 };
  const tally = { N: 0, R: 0, SR: 0, SSR: 0 };

  for (let i = 0; i < TOTAL; i += 1) {
    tally[svc.draw(userId, poolId).rarity] += 1;
  }

  for (const rarity of Object.keys(p)) {
    const expected = TOTAL * p[rarity];
    const sd = Math.sqrt(TOTAL * p[rarity] * (1 - p[rarity]));
    const delta = Math.abs(tally[rarity] - expected);
    assert.ok(
      delta <= 4 * sd,
      `${rarity} 实测 ${tally[rarity]}，期望 ${expected} ±${(4 * sd).toFixed(0)}`,
    );
  }
});

test('保底：第 pity_limit 抽强制 SSR，命中后计数归零', () => {
  const { db, svc, userId, poolId } = setup(
    { weights: { N: 1000, SSR: 1 }, pityLimit: 3 },
    { randomInt: () => 0 },
  );

  assert.strictEqual(svc.draw(userId, poolId).rarity, 'N');
  assert.strictEqual(svc.draw(userId, poolId).rarity, 'N');

  const third = svc.draw(userId, poolId);
  assert.strictEqual(third.rarity, 'SSR');
  assert.strictEqual(third.pityApplied, 1);

  const counter = db.prepare('SELECT since_sr FROM pity_counters').get();
  assert.strictEqual(counter.since_sr, 0);
});

test('库存耗尽：只成功 stock 次，库存停在 0，绝不为负', () => {
  const { db, svc, userId, poolId } = setup({ stock: 5, weights: { N: 1 }, pityLimit: 100 });
  let ok = 0;
  let rejected = 0;

  for (let i = 0; i < 20; i += 1) {
    try {
      svc.draw(userId, poolId);
      ok += 1;
    } catch (err) {
      assert.ok(err instanceof DrawError);
      assert.strictEqual(err.code, CODE.POOL_EMPTY);
      rejected += 1;
    }
  }

  assert.strictEqual(ok, 5);
  assert.strictEqual(rejected, 15);
  const row = db.prepare('SELECT SUM(stock) AS s, MIN(stock) AS m FROM pool_items').get();
  assert.strictEqual(row.s, 0);
  assert.strictEqual(row.m, 0);
});

test('I3 审计可复算：每条日志重算结果一致', () => {
  const { db, svc, userId, poolId } = setup({ stock: 1000 });
  for (let i = 0; i < 100; i += 1) svc.draw(userId, poolId);

  const logs = db.prepare('SELECT * FROM draw_logs').all();
  assert.strictEqual(logs.length, 100);
  assert.ok(logs.every((log) => svc.verifyLog(log)), '存在无法复算的审计记录');
});

test('表级兜底：stock 不允许被写成负数', () => {
  const { db } = setup({ stock: 1 });
  assert.throws(
    () => db.prepare('UPDATE pool_items SET stock = -1').run(),
    /CHECK constraint failed/i,
  );
});

test('十连原子性：中途池空则整笔回滚', () => {
  const { db, svc, userId, poolId } = setup({ stock: 3, weights: { N: 1, R: 1 }, pityLimit: 100 });

  assert.throws(
    () => svc.drawMany(userId, poolId, 10),
    (err) => err.code === CODE.POOL_EMPTY,
  );

  assert.strictEqual(db.prepare('SELECT SUM(stock) AS s FROM pool_items').get().s, 6);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS c FROM draw_logs').get().c, 0);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS c FROM user_cards').get().c, 0);
});
