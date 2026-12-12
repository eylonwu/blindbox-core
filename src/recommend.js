'use strict';
/** 个性化卡池推荐：基于收藏进度 + 抽取历史 + 卡池分级，给出带理由的排序。 */
const { listActivePools } = require('./pools');

const TIER_BASE = { starter: 20, standard: 16, premium: 12, legend: 9 };

const fmtYuan = (cents) => (cents / 100).toFixed(0);

function recommendPools(db, userId, limit = 4) {
  const pools = listActivePools(db);
  if (pools.length === 0) return [];

  const totals = new Map();
  db.prepare(`
    SELECT s.id, COUNT(h.id) AS total
    FROM series s LEFT JOIN heroes h ON h.series_id = s.id
    WHERE s.status = 'active'
    GROUP BY s.id
  `).all().forEach((r) => totals.set(r.id, r.total));

  if (!userId) {
    return pools
      .slice()
      .sort((a, b) => (TIER_BASE[b.tier] || 0) - (TIER_BASE[a.tier] || 0))
      .slice(0, limit)
      .map((p) => ({
        ...p,
        score: TIER_BASE[p.tier] || 0,
        reason: p.tier === 'starter'
          ? '新手上路 · 低门槛，先收藏第一张'
          : `《${p.seriesTitle}》· ${p.tagline || '概率全公示'}`,
        progress: null,
      }));
  }

  const ownedBySeries = new Map();
  db.prepare(`
    SELECT h.series_id AS seriesId, COUNT(*) AS owned
    FROM user_cards uc JOIN heroes h ON h.id = uc.hero_id
    WHERE uc.user_id = ?
    GROUP BY h.series_id
  `).all(userId).forEach((r) => ownedBySeries.set(r.seriesId, r.owned));

  const drawsBySeries = new Map();
  db.prepare(`
    SELECT p.series_id AS seriesId, COUNT(*) AS draws
    FROM draw_logs dl JOIN pools p ON p.id = dl.pool_id
    WHERE dl.user_id = ?
    GROUP BY p.series_id
  `).all(userId).forEach((r) => drawsBySeries.set(r.seriesId, r.draws));

  // 偏好系列：收藏占比 + 历史抽数
  let favorite = null;
  let favoriteScore = -1;
  for (const [sid, total] of totals) {
    const owned = ownedBySeries.get(sid) || 0;
    const draws = drawsBySeries.get(sid) || 0;
    const score = (total ? owned / total : 0) * 60 + Math.min(draws, 30) * 1.5;
    if (score > favoriteScore) {
      favoriteScore = score;
      favorite = sid;
    }
  }

  const scored = pools.map((pool) => {
    const total = totals.get(pool.seriesId) || 0;
    const owned = ownedBySeries.get(pool.seriesId) || 0;
    const completion = total ? owned / total : 0;
    let score = TIER_BASE[pool.tier] || 10;

    score += completion * 22;
    if (pool.seriesId === favorite) score += 42;
    if (owned === 0) score += 8; // 未开垦的系列也值得发现
    if (pool.remaining <= 0) score -= 100;
    if (pool.remaining > 0 && pool.remaining < 240) score += 5; // 余量告急
    if (pool.tier === 'legend') score += 3;

    let reason;
    if (owned > 0 && owned < total) {
      reason = `你已收集《${pool.seriesTitle}》${owned}/${total}，还差 ${total - owned} 张集齐`;
    } else if (owned > 0 && total > 0) {
      reason = `《${pool.seriesTitle}》已集齐，继续收集重复卡升星`;
    } else if (pool.tier === 'starter') {
      reason = `新系列《${pool.seriesTitle}》· ${fmtYuan(pool.priceCents)} 元起抽，轻松入门`;
    } else if (pool.tier === 'legend') {
      reason = `限定池 · SSR 基础权重最高，保底 ${pool.pityLimit} 抽`;
    } else {
      reason = `《${pool.seriesTitle}》全新系列 · ${pool.tagline || '概率全公示'}`;
    }
    if (pool.remaining > 0 && pool.remaining < 240) {
      reason += ` · 余量仅剩 ${pool.remaining} 抽`;
    }

    return {
      ...pool,
      score: Math.round(score * 10) / 10,
      reason,
      progress: { owned, total, pct: total ? Math.round((owned / total) * 1000) / 10 : 0 },
    };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

module.exports = { recommendPools };
