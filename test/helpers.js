'use strict';
const { openDb } = require('../src/db');

/**
 * 造一个最小可抽的池子：weights 的 key 是稀有度、value 是权重，每个稀有度 1 张卡。
 */
function seed(db, opts = {}) {
  const stock = opts.stock ?? 100;
  const pityLimit = opts.pityLimit ?? 60;
  const weights = opts.weights ?? { N: 70, R: 20, SR: 8, SSR: 2 };

  db.exec(`
    INSERT INTO users (id, phone, password_hash, nickname)
      VALUES (1, '13800000000', 'x', 'tester');
    INSERT INTO series (id, code, title, status)
      VALUES (1, 'onepiece', '航海王', 'active');
  `);

  db.prepare(
    `INSERT INTO pools (id, series_id, code, price_cents, pity_limit, status)
     VALUES (1, 1, 'op-01', 990, ?, 'active')`,
  ).run(pityLimit);

  const insHero = db.prepare(
    'INSERT INTO heroes (series_id, code, name, rarity) VALUES (1, ?, ?, ?)',
  );
  const insItem = db.prepare(
    'INSERT INTO pool_items (pool_id, hero_id, weight, stock) VALUES (1, ?, ?, ?)',
  );

  let seq = 0;
  for (const [rarity, weight] of Object.entries(weights)) {
    seq += 1;
    const hero = insHero.run(`NO.${String(seq).padStart(3, '0')}`, `${rarity}角色`, rarity);
    insItem.run(Number(hero.lastInsertRowid), weight, stock);
  }

  return { userId: 1, poolId: 1 };
}

module.exports = { seed, openDb };
