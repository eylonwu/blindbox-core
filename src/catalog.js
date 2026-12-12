'use strict';

/**
 * 卡池目录与个人卡库接口。
 * 只读查询，不改动抽卡内核。
 */

const RARITY_ORDER = ['SSR', 'SR', 'R', 'N'];

function createCatalog(db) {
  const stmt = {
    pools: db.prepare(`
      SELECT p.id, p.code, p.price_cents, p.pity_limit, p.status,
             s.id AS series_id, s.code AS series_code, s.title AS series_title, s.theme
      FROM pools p
      JOIN series s ON s.id = p.series_id
      ORDER BY p.id
    `),
    poolById: db.prepare(`
      SELECT p.id, p.code, p.price_cents, p.pity_limit, p.status,
             s.code AS series_code, s.title AS series_title, s.theme
      FROM pools p
      JOIN series s ON s.id = p.series_id
      WHERE p.id = ?
    `),
    poolStats: db.prepare(`
      SELECT COUNT(*) AS kinds, COALESCE(SUM(stock), 0) AS total_stock
      FROM pool_items WHERE pool_id = ?
    `),
    heroesInPool: db.prepare(`
      SELECT h.id, h.code, h.name, h.rarity, h.title, h.quote, h.image_url,
             pi.weight, pi.stock
      FROM pool_items pi
      JOIN heroes h ON h.id = pi.hero_id
      WHERE pi.pool_id = ?
      ORDER BY pi.id
    `),
    allHeroes: db.prepare(`
      SELECT h.id, h.code, h.name, h.rarity, h.title, h.quote, h.image_url,
             s.code AS series_code, s.title AS series_title
      FROM heroes h
      JOIN series s ON s.id = h.series_id
      ORDER BY h.id
    `),
    userCards: db.prepare(`
      SELECT uc.hero_id, uc.count, uc.first_at,
             h.code, h.name, h.rarity, h.title, h.quote, h.image_url,
             s.code AS series_code, s.title AS series_title
      FROM user_cards uc
      JOIN heroes h ON h.id = uc.hero_id
      JOIN series s ON s.id = h.series_id
      WHERE uc.user_id = ?
      ORDER BY h.id
    `),
    totalHeroes: db.prepare('SELECT COUNT(*) AS n FROM heroes'),
    draws: db.prepare(`
      SELECT d.id, d.hero_id, d.rarity, d.roll, d.pity_roll, d.pity_applied,
             d.weight_total, d.weight_snapshot, d.cost_cents, d.created_at,
             h.name, h.code
      FROM draw_logs d
      JOIN heroes h ON h.id = d.hero_id
      WHERE d.user_id = ? AND d.id < ?
      ORDER BY d.id DESC
      LIMIT ?
    `),
    latestLogId: db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM draw_logs'),
  };

  function pools(req, res) {
    const rows = stmt.pools.all();
    const data = rows.map((row) => {
      const stats = stmt.poolStats.get(row.id);
      return {
        id: row.id,
        code: row.code,
        priceCents: row.price_cents,
        pityLimit: row.pity_limit,
        status: row.status,
        seriesCode: row.series_code,
        seriesTitle: row.series_title,
        theme: row.theme,
        kinds: stats.kinds,
        totalStock: stats.total_stock,
      };
    });
    res.json({ code: 0, message: 'ok', data });
  }

  function poolDetail(req, res) {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ code: 40001, message: 'poolId 非法' });
    }
    const pool = stmt.poolById.get(id);
    if (!pool) return res.status(404).json({ code: 40401, message: '卡池不存在' });

    const rows = stmt.heroesInPool.all(id);
    const totalWeight = rows.reduce((sum, row) => sum + row.weight, 0);
    const liveRows = rows.filter((row) => row.stock > 0);
    const liveWeight = liveRows.reduce((sum, row) => sum + row.weight, 0);
    const round4 = (v) => Math.round(v * 10000) / 10000;

    return res.json({
      code: 0,
      message: 'ok',
      data: {
        pool: {
          id: pool.id,
          code: pool.code,
          priceCents: pool.price_cents,
          pityLimit: pool.pity_limit,
          status: pool.status,
          seriesCode: pool.series_code,
          seriesTitle: pool.series_title,
          theme: pool.theme,
        },
        totalStock: rows.reduce((sum, row) => sum + row.stock, 0),
        soldOut: liveRows.length === 0,
        heroes: rows.map((row) => ({
          heroId: row.id,
          code: row.code,
          name: row.name,
          rarity: row.rarity,
          title: row.title,
          quote: row.quote,
          imageUrl: row.image_url,
          stock: row.stock,
          pctConfigured: totalWeight ? round4((row.weight / totalWeight) * 100) : 0,
          pctLive: row.stock > 0 && liveWeight ? round4((row.weight / liveWeight) * 100) : 0,
        })),
      },
    });
  }

  function allHeroes(req, res) {
    res.json({ code: 0, message: 'ok', data: stmt.allHeroes.all() });
  }

  function myCards(req, res) {
    const rows = stmt.userCards.all(req.userId);
    const grouped = { SSR: [], SR: [], R: [], N: [] };
    for (const row of rows) {
      const bucket = grouped[row.rarity] || grouped.N;
      bucket.push({
        heroId: row.hero_id,
        code: row.code,
        name: row.name,
        rarity: row.rarity,
        title: row.title,
        quote: row.quote,
        imageUrl: row.image_url,
        count: row.count,
        firstAt: row.first_at,
        seriesCode: row.series_code,
        seriesTitle: row.series_title,
      });
    }
    res.json({
      code: 0,
      message: 'ok',
      data: { total: rows.reduce((sum, row) => sum + row.count, 0), grouped },
    });
  }

  function myProgress(req, res) {
    const total = stmt.totalHeroes.get().n;
    const owned = stmt.userCards.all(req.userId).length;
    const pct = total ? Math.round((owned / total) * 10000) / 100 : 0;
    res.json({ code: 0, message: 'ok', data: { owned, total, pct } });
  }

  function myDraws(req, res) {
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
    const cursor = Number(req.query.cursor) || Number.MAX_SAFE_INTEGER;
    const rows = stmt.draws.all(req.userId, cursor, limit + 1);
    const page = rows.slice(0, limit);
    const nextCursor = rows.length > limit ? page[page.length - 1].id : null;

    res.json({
      code: 0,
      message: 'ok',
      data: {
        items: page.map((row) => ({
          id: row.id,
          heroId: row.hero_id,
          code: row.code,
          name: row.name,
          rarity: row.rarity,
          roll: row.roll,
          pityRoll: row.pity_roll,
          pityApplied: row.pity_applied,
          weightTotal: row.weight_total,
          weightSnapshot: row.weight_snapshot,
          costCents: row.cost_cents,
          createdAt: row.created_at,
        })),
        nextCursor,
      },
    });
  }

  function routes(app, requireUser) {
    app.get('/api/pools', pools);
    app.get('/api/pools/:id', poolDetail);
    app.get('/api/heroes', allHeroes);
    app.get('/api/me/cards', requireUser, myCards);
    app.get('/api/me/progress', requireUser, myProgress);
    app.get('/api/me/draws', requireUser, myDraws);
  }

  return { routes, RARITY_ORDER };
}

module.exports = { createCatalog, RARITY_ORDER };
