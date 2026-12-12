'use strict';

/**
 * 浏览器端抽卡内核 —— 与仓库 src/draw.js 同构的移植版。
 *
 * 保留的不变量：
 *   I1 库存永不为负：扣减前先判 > 0，且扣减后不会小于 0。
 *   I2 概率与权重一致：只走累积权重，不用 Math.random 直接选卡。
 *   I3 结果可复算：每抽记录 roll / pityRoll / weightSnapshot，可被 verifyLog 重算。
 *
 * 与后端的唯一区别是存储介质（IndexedDB 而非 SQLite），规则完全一致。
 */

(function () {
  const SR_PLUS = new Set(['SR', 'SSR']);
  const FORCE_ORDER = ['SSR', 'SR'];
  const RARITY_ORDER = ['SSR', 'SR', 'R', 'N'];

  function rarityWeight(pool) {
    return pool.weights;
  }

  /** 按稀有度总量均分到该稀有度的每张卡，余数从第一张补 */
  function splitWeight(total, count) {
    const base = Math.floor(total / count);
    const rest = total - base * count;
    return Array.from({ length: count }, (_, i) => base + (i < rest ? 1 : 0));
  }

  /** 构造卡池候选：只保留有库存的项，权重来自卡池配置 */
  function buildCandidates(pool, heroes, stock) {
    const roster = heroes.filter((hero) => hero.series === pool.series);
    const items = [];
    for (const rarity of Object.keys(pool.weights)) {
      const same = roster.filter((hero) => hero.rarity === rarity);
      if (!same.length) continue;
      const parts = splitWeight(pool.weights[rarity], same.length);
      same.forEach((hero, index) => {
        const key = `${pool.id}:${hero.code}`;
        const left = stock[key];
        items.push({
          key,
          hero,
          rarity,
          weight: parts[index],
          stock: typeof left === 'number' ? left : pool.stock[rarity],
        });
      });
    }
    return items;
  }

  function pickByWeight(items, roll) {
    let acc = 0;
    for (const item of items) {
      acc += item.weight;
      if (roll < acc) return item;
    }
    return items[items.length - 1];
  }

  /** 单抽：修改 state（库存、卡库、保底、余额、日志）并返回结果 */
  function drawOnce(state, pool, heroes, rng) {
    const random = rng || ((max) => Math.floor(Math.random() * max));
    const candidates = buildCandidates(pool, heroes, state.stock).filter((item) => item.stock > 0);
    if (!candidates.length) {
      const err = new Error('卡池已抽空');
      err.code = 40003;
      throw err;
    }

    const total = candidates.reduce((sum, item) => sum + item.weight, 0);
    const snapshot = candidates.map((item) => ({
      key: item.key,
      code: item.hero.code,
      name: item.hero.name,
      rarity: item.rarity,
      weight: item.weight,
    }));

    const since = state.pity[pool.id] || 0;
    const shouldForce = since + 1 >= pool.pityLimit;
    const roll = random(total);

    let picked = null;
    let pityRoll = null;
    let pityApplied = 0;

    if (shouldForce) {
      let forced = [];
      for (const rarity of FORCE_ORDER) {
        forced = candidates.filter((item) => item.rarity === rarity);
        if (forced.length) break;
      }
      if (forced.length) {
        pityRoll = random(forced.length);
        picked = forced[pityRoll];
        pityApplied = 1;
      }
    }
    if (!picked) picked = pickByWeight(candidates, roll);

    // I1：先确认余量再扣减
    const left = state.stock[picked.key];
    const current = typeof left === 'number' ? left : pool.stock[picked.rarity];
    if (current <= 0) {
      const err = new Error('该卡已售罄，请重试');
      err.code = 40902;
      throw err;
    }
    state.stock[picked.key] = current - 1;

    // 卡库
    const owned = state.cards[picked.hero.code];
    if (owned) {
      owned.count += 1;
    } else {
      state.cards[picked.hero.code] = { count: 1, firstAt: new Date().toISOString() };
    }

    // 保底计数
    state.pity[pool.id] = SR_PLUS.has(picked.rarity) ? 0 : since + 1;

    // 余额
    state.coins = Math.max(0, state.coins - pool.price);

    const log = {
      id: (state.seq || 0) + 1,
      poolId: pool.id,
      poolCode: pool.code,
      heroCode: picked.hero.code,
      name: picked.hero.name,
      rarity: picked.rarity,
      roll,
      pityRoll,
      weightTotal: total,
      weightSnapshot: JSON.stringify(snapshot),
      pityApplied,
      cost: pool.price,
      at: new Date().toISOString(),
    };
    state.seq = log.id;
    state.logs.unshift(log);
    if (state.logs.length > 300) state.logs.length = 300;

    return {
      log,
      hero: picked.hero,
      rarity: picked.rarity,
      pityApplied,
      remaining: buildCandidates(pool, heroes, state.stock)
        .reduce((sum, item) => sum + item.stock, 0),
      isNew: !owned,
    };
  }

  /** 十连：中途池空则整笔回滚（先在副本上跑，成功再落盘） */
  function drawMany(state, pool, heroes, times, rng) {
    if (times < 1 || times > 10) {
      const err = new Error('单次最多十连');
      err.code = 40001;
      throw err;
    }
    if (state.coins < pool.price * times) {
      const err = new Error('金币不足');
      err.code = 40002;
      throw err;
    }

    const copy = JSON.parse(JSON.stringify(state));
    const results = [];
    for (let i = 0; i < times; i += 1) {
      results.push(drawOnce(copy, pool, heroes, rng));
    }
    Object.assign(state, copy);
    return results;
  }

  /** 复算：给定日志里的快照与随机数，重算出同一张卡才算通过 */
  function verifyLog(log) {
    let snapshot;
    try {
      snapshot = JSON.parse(log.weightSnapshot);
    } catch (_) {
      return false;
    }
    if (!Array.isArray(snapshot) || !snapshot.length) return false;

    if (log.pityApplied) {
      let forced = [];
      for (const rarity of FORCE_ORDER) {
        forced = snapshot.filter((item) => item.rarity === rarity);
        if (forced.length) break;
      }
      if (!forced.length || log.pityRoll == null) return false;
      return forced[log.pityRoll % forced.length].code === log.heroCode;
    }

    let acc = 0;
    for (const item of snapshot) {
      acc += item.weight;
      if (log.roll < acc) return item.code === log.heroCode;
    }
    return false;
  }

  /** 概率公示：配置概率与实时概率两套口径 */
  function describePool(pool, heroes, stock) {
    const items = buildCandidates(pool, heroes, stock);
    const totalConfigured = items.reduce((sum, item) => sum + item.weight, 0);
    const live = items.filter((item) => item.stock > 0);
    const totalLive = live.reduce((sum, item) => sum + item.weight, 0);
    const round4 = (v) => Math.round(v * 10000) / 10000;

    return {
      items: items.map((item) => ({
        code: item.hero.code,
        name: item.hero.name,
        rarity: item.rarity,
        stock: item.stock,
        pctConfigured: totalConfigured ? round4((item.weight / totalConfigured) * 100) : 0,
        pctLive: item.stock > 0 && totalLive ? round4((item.weight / totalLive) * 100) : 0,
      })),
      totalStock: items.reduce((sum, item) => sum + item.stock, 0),
      soldOut: live.length === 0,
    };
  }

  window.BLINDBOX_KERNEL = {
    RARITY_ORDER,
    buildCandidates,
    drawOnce,
    drawMany,
    verifyLog,
    describePool,
    pickByWeight,
  };
})();
