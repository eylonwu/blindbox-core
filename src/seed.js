'use strict';
const { hashPassword } = require('./auth');
const { SERIES, POOLS, DEMO_USER, buildHeroes } = require('./seedData');

/**
 * 写入开局内容（幂等：已存在则跳过）。
 * 卡面不进数据库存二进制，image_url 指向服务端实时生成的 SVG。
 */
function seed(db) {
  const heroes = buildHeroes();

  const insSeries = db.prepare(`
    INSERT OR IGNORE INTO series (id, code, title, theme, cover_url, status)
    VALUES (?, ?, ?, ?, ?, 'active')
  `);
  const insHero = db.prepare(`
    INSERT OR IGNORE INTO heroes (id, series_id, code, name, rarity, title, quote, image_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insPool = db.prepare(`
    INSERT OR IGNORE INTO pools (id, series_id, code, price_cents, pity_limit, status)
    VALUES (?, ?, ?, ?, ?, 'active')
  `);
  const insMeta = db.prepare(`
    INSERT OR IGNORE INTO pool_meta (pool_id, tier, tier_name, tagline, accent, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insItem = db.prepare(`
    INSERT OR IGNORE INTO pool_items (pool_id, hero_id, weight, stock)
    VALUES (?, ?, ?, ?)
  `);

  const accentByTheme = { anime: '#ff5ea8', guofeng: '#d9b26a', mecha: '#43e8ff' };

  db.exec('BEGIN');
  try {
    for (const s of SERIES) {
      insSeries.run(s.id, s.code, s.title, s.theme, `/art/series/${s.id}`);
    }

    for (const h of heroes) {
      insHero.run(h.id, h.seriesId, h.code, h.name, h.rarity, h.title, h.quote, `/art/heroes/${h.id}`);
    }

    POOLS.forEach((p, idx) => {
      insPool.run(p.id, p.seriesId, p.code, p.priceCents, p.pityLimit);
      const series = SERIES.find((s) => s.id === p.seriesId);
      insMeta.run(p.id, p.tier, p.tierName, p.tagline, accentByTheme[series.theme] || '#8f7bff', idx);
      const poolHeroes = heroes.filter((h) => h.seriesId === p.seriesId);
      for (const h of poolHeroes) {
        const weight = p.weights[h.rarity] || 1;
        insItem.run(p.id, h.id, weight, p.stock);
      }
    });

    // 演示账号：手机号 13800000000 / 密码 blindbox2024
    const exists = db.prepare('SELECT id FROM users WHERE phone = ?').get(DEMO_USER.phone);
    if (!exists) {
      db.prepare(`
        INSERT INTO users (id, phone, password_hash, nickname) VALUES (?, ?, ?, ?)
      `).run(DEMO_USER.id, DEMO_USER.phone, hashPassword(DEMO_USER.password), DEMO_USER.nickname);
    }
    const owner = db.prepare('SELECT id FROM users WHERE phone = ?').get(DEMO_USER.phone);
    if (owner) {
      const addCard = db.prepare(`
        INSERT OR IGNORE INTO user_cards (user_id, hero_id, count) VALUES (?, ?, 1)
      `);
      const findHero = db.prepare('SELECT id FROM heroes WHERE name = ? LIMIT 1');
      for (const name of DEMO_USER.owned) {
        const hero = findHero.get(name);
        if (hero) addCard.run(owner.id, hero.id);
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  }

  return {
    series: SERIES.length,
    heroes: heroes.length,
    pools: POOLS.length,
  };
}

/** 文件库首次启动时自动灌入内容；测试用的内存库不受影响。 */
function seedIfEmpty(db) {
  const row = db.prepare('SELECT COUNT(*) AS c FROM series').get();
  if (row && row.c > 0) return null;
  return seed(db);
}

module.exports = { seed, seedIfEmpty };
