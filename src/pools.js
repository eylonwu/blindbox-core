'use strict';
/** 卡池读取：展示层字段（分级、余量、所属系列）集中在这里，前端与推荐共用。 */

function listActivePools(db) {
  return db.prepare(`
    SELECT p.id,
           p.code,
           p.price_cents AS priceCents,
           p.pity_limit  AS pityLimit,
           p.status,
           s.id    AS seriesId,
           s.code  AS seriesCode,
           s.title AS seriesTitle,
           s.theme,
           COALESCE(m.tier, 'standard')      AS tier,
           COALESCE(m.tier_name, '进阶')      AS tierName,
           m.tagline,
           m.accent,
           COALESCE(m.sort_order, 999)       AS sortOrder,
           (SELECT COALESCE(SUM(stock), 0) FROM pool_items pi WHERE pi.pool_id = p.id) AS remaining,
           (SELECT COUNT(*) FROM pool_items pi WHERE pi.pool_id = p.id)                 AS itemCount,
           (SELECT COUNT(*) FROM pool_items pi WHERE pi.pool_id = p.id AND pi.stock > 0) AS liveCount
    FROM pools p
    JOIN series s ON s.id = p.series_id
    LEFT JOIN pool_meta m ON m.pool_id = p.id
    WHERE p.status = 'active' AND s.status = 'active'
    ORDER BY COALESCE(m.sort_order, 999), p.id
  `).all();
}

function getPoolMeta(db, poolId) {
  return db.prepare(`
    SELECT p.id, p.code, p.price_cents AS priceCents, p.pity_limit AS pityLimit, p.status,
           s.id AS seriesId, s.code AS seriesCode, s.title AS seriesTitle, s.theme,
           COALESCE(m.tier, 'standard') AS tier, COALESCE(m.tier_name, '进阶') AS tierName,
           m.tagline, m.accent
    FROM pools p
    JOIN series s ON s.id = p.series_id
    LEFT JOIN pool_meta m ON m.pool_id = p.id
    WHERE p.id = ?
  `).get(poolId);
}

module.exports = { listActivePools, getPoolMeta };
