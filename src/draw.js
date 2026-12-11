'use strict';
/**
 * 抽卡内核：加权抽样 + 保底 + 原子扣池 + 审计。
 *
 * 三条不可协商的不变量（测试逐条验证）：
 *   I1  库存永不为负：扣减是条件更新，且表上有 CHECK (stock >= 0) 兜底。
 *   I2  概率与权重一致：抽样只走累积权重，绝不使用 ORDER BY RANDOM()。
 *   I3  结果可复算：draw_logs 存 roll / pity_roll / weight_snapshot，任何人可重算。
 *
 * 保底口径：since_sr 记录"连续未出 SR+ 的抽数"。
 * 当 since_sr + 1 >= pity_limit 时，本次抽卡强制 SR+（即第 pity_limit 抽必出）。
 */

const crypto = require('node:crypto');

const CODE = {
  INVALID_INPUT: 40001,
  POOL_EMPTY: 40003,
  POOL_NOT_FOUND: 40401,
  STOCK_CONFLICT: 40902,
};

const SR_PLUS = new Set(['SR', 'SSR']);
const FORCE_ORDER = ['SSR', 'SR'];

class DrawError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'DrawError';
    this.code = code;
    this.status = status;
  }
}

/** 按累积权重取一个候选；roll 由调用方给出，便于复算。 */
function pickByWeight(items, roll) {
  let acc = 0;
  for (const item of items) {
    acc += item.weight;
    if (roll < acc) return item;
  }
  // roll 落在边界外时兜底到最后一项（正常不会发生，roll < total）
  return items[items.length - 1];
}

const round4 = (v) => Math.round(v * 10000) / 10000;

function assertId(value, field) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new DrawError(CODE.INVALID_INPUT, `${field} 必须是正整数`);
  }
}

function createDrawService(db, opts = {}) {
  // 注入随机源只为让"保底"这一路径可被确定性测试；生产用 crypto.randomInt。
  const randomInt = opts.randomInt || crypto.randomInt;

  const stmt = {
    poolActive: db.prepare("SELECT * FROM pools WHERE id = ? AND status = 'active'"),
    poolAny: db.prepare('SELECT * FROM pools WHERE id = ?'),
    candidates: db.prepare(`
      SELECT pi.id, pi.hero_id, pi.weight, pi.stock,
             h.name, h.code AS hero_code, h.rarity, h.image_url
      FROM pool_items pi
      JOIN heroes h ON h.id = pi.hero_id
      WHERE pi.pool_id = ? AND pi.stock > 0
      ORDER BY pi.id
    `),
    take: db.prepare('UPDATE pool_items SET stock = stock - 1 WHERE id = ? AND stock > 0'),
    pityGet: db.prepare('SELECT since_sr FROM pity_counters WHERE user_id = ? AND pool_id = ?'),
    pitySet: db.prepare(`
      INSERT INTO pity_counters (user_id, pool_id, since_sr, updated_at)
      VALUES (?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, pool_id)
      DO UPDATE SET since_sr = excluded.since_sr, updated_at = excluded.updated_at
    `),
    addCard: db.prepare(`
      INSERT INTO user_cards (user_id, hero_id, count) VALUES (?, ?, 1)
      ON CONFLICT(user_id, hero_id) DO UPDATE SET count = count + 1
    `),
    insertLog: db.prepare(`
      INSERT INTO draw_logs
        (user_id, pool_id, pool_item_id, hero_id, rarity, roll, pity_roll,
         weight_total, weight_snapshot, pity_applied, cost_cents)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    remaining: db.prepare('SELECT COALESCE(SUM(stock), 0) AS n FROM pool_items WHERE pool_id = ?'),
    disclosure: db.prepare(`
      SELECT pi.id, pi.weight, pi.stock, h.id AS hero_id, h.name,
             h.code AS hero_code, h.rarity, h.image_url
      FROM pool_items pi
      JOIN heroes h ON h.id = pi.hero_id
      WHERE pi.pool_id = ?
      ORDER BY pi.id
    `),
  };

  /**
   * 单次抽取（不含事务）。调用方必须先开事务：
   * 选卡与扣减之间不能有任何 await，否则并发下会读到已被别人扣掉的库存。
   */
  function drawInner(userId, poolId) {
    const pool = stmt.poolActive.get(poolId);
    if (!pool) throw new DrawError(CODE.POOL_NOT_FOUND, '卡池不存在或未开放', 404);

    const items = stmt.candidates.all(poolId);
    if (items.length === 0) throw new DrawError(CODE.POOL_EMPTY, '卡池已抽空', 409);

    const snapshot = items.map((i) => ({
      item_id: i.id, hero_id: i.hero_id, rarity: i.rarity, weight: i.weight,
    }));
    const total = items.reduce((s, i) => s + i.weight, 0);

    const pityRow = stmt.pityGet.get(userId, poolId);
    const since = pityRow ? pityRow.since_sr : 0;
    const shouldForce = since + 1 >= pool.pity_limit;

    // 无论是否保底，都记录一次加权 roll：它代表"若未保底会抽到什么"，便于对账。
    const roll = randomInt(0, total);

    let picked = null;
    let pityRoll = null;
    let pityApplied = 0;

    if (shouldForce) {
      let forced = [];
      for (const rarity of FORCE_ORDER) {
        forced = items.filter((i) => i.rarity === rarity);
        if (forced.length > 0) break;
      }
      if (forced.length > 0) {
        pityRoll = randomInt(0, forced.length);
        picked = forced[pityRoll];
        pityApplied = 1;
      }
    }
    if (!picked) picked = pickByWeight(items, roll);

    const taken = stmt.take.run(picked.id);
    if (taken.changes !== 1) {
      // 库里已经没有余量（并发或库存被别处改过），整笔事务回滚，让调用方重试。
      throw new DrawError(CODE.STOCK_CONFLICT, '该卡已售罄，请重试', 409);
    }

    stmt.addCard.run(userId, picked.hero_id);

    const nextSince = SR_PLUS.has(picked.rarity) ? 0 : since + 1;
    stmt.pitySet.run(userId, poolId, nextSince);

    const logged = stmt.insertLog.run(
      userId, poolId, picked.id, picked.hero_id, picked.rarity,
      roll, pityRoll, total, JSON.stringify(snapshot), pityApplied, pool.price_cents,
    );

    return {
      logId: Number(logged.lastInsertRowid),
      hero: {
        id: picked.hero_id,
        name: picked.name,
        code: picked.hero_code,
        rarity: picked.rarity,
        imageUrl: picked.image_url,
      },
      rarity: picked.rarity,
      pityApplied,
      costCents: pool.price_cents,
      remaining: stmt.remaining.get(poolId).n,
    };
  }

  function withTx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch (_) { /* 回滚失败时保留原始错误 */ }
      throw err;
    }
  }

  /** 单抽。整个"选中 → 扣库存 → 记卡 → 记保底 → 写审计"在一个事务里。 */
  function draw(userId, poolId) {
    assertId(userId, 'userId');
    assertId(poolId, 'poolId');
    return withTx(() => drawInner(userId, poolId));
  }

  /** 连抽。一次事务，要么全成要么全不成；中途池空则整笔回滚，不扣钱。 */
  function drawMany(userId, poolId, times) {
    assertId(userId, 'userId');
    assertId(poolId, 'poolId');
    assertId(times, 'times');
    if (times > 10) throw new DrawError(CODE.INVALID_INPUT, '单次最多十连');
    return withTx(() => {
      const results = [];
      for (let i = 0; i < times; i += 1) results.push(drawInner(userId, poolId));
      return results;
    });
  }

  /** 概率公示数据：configured 是配置概率，live 是按剩余库存折算的实时概率。 */
  function describePool(poolId) {
    assertId(poolId, 'poolId');
    const pool = stmt.poolAny.get(poolId);
    if (!pool) throw new DrawError(CODE.POOL_NOT_FOUND, '卡池不存在', 404);

    const rows = stmt.disclosure.all(poolId);
    const totalConfigured = rows.reduce((s, r) => s + r.weight, 0);
    const liveRows = rows.filter((r) => r.stock > 0);
    const totalLive = liveRows.reduce((s, r) => s + r.weight, 0);

    return {
      pool: {
        id: pool.id,
        code: pool.code,
        priceCents: pool.price_cents,
        pityLimit: pool.pity_limit,
        status: pool.status,
      },
      totalStock: rows.reduce((s, r) => s + r.stock, 0),
      soldOut: liveRows.length === 0,
      items: rows.map((r) => ({
        heroId: r.hero_id,
        name: r.name,
        code: r.hero_code,
        rarity: r.rarity,
        stock: r.stock,
        pctConfigured: totalConfigured ? round4((r.weight / totalConfigured) * 100) : 0,
        pctLive: r.stock > 0 && totalLive ? round4((r.weight / totalLive) * 100) : 0,
      })),
    };
  }

  /**
   * 复算一条审计记录：给定快照与随机数，重算出同一张卡才算通过。
   * 这是"概率公示"能被外部质疑时拿得出手的东西。
   */
  function verifyLog(log) {
    let snapshot;
    try {
      snapshot = JSON.parse(log.weight_snapshot);
    } catch (_) {
      return false;
    }
    if (!Array.isArray(snapshot) || snapshot.length === 0) return false;

    if (log.pity_applied) {
      let forced = [];
      for (const rarity of FORCE_ORDER) {
        forced = snapshot.filter((s) => s.rarity === rarity);
        if (forced.length > 0) break;
      }
      if (forced.length === 0 || log.pity_roll == null) return false;
      return forced[log.pity_roll % forced.length].hero_id === log.hero_id;
    }

    let acc = 0;
    for (const s of snapshot) {
      acc += s.weight;
      if (log.roll < acc) return s.hero_id === log.hero_id;
    }
    return false;
  }

  return { draw, drawMany, describePool, verifyLog };
}

module.exports = { createDrawService, DrawError, CODE, pickByWeight };
