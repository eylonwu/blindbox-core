'use strict';
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { openDb } = require('./db');
const { createDrawService, DrawError } = require('./draw');
const { signToken, verifyToken, hashPassword, verifyPassword, createCaptchaStore, createRateLimiter } = require('./auth');
const { listActivePools, getPoolMeta } = require('./pools');
const { recommendPools } = require('./recommend');
const { heroSvg, seriesSvg } = require('./art');

const RARITY_ORDER = { SSR: 4, SR: 3, R: 2, N: 1 };
const CODE = {
  INVALID_INPUT: 40001,
  POOL_EMPTY: 40003,
  UNAUTHORIZED: 40101,
  NOT_FOUND: 40401,
  IDEM_CONFLICT: 40901,
  STOCK_CONFLICT: 40902,
  RATE_LIMITED: 42901,
  SERVER: 50000,
};

const ok = (res, data, extra = {}) => res.json({ code: 0, message: 'ok', data, ...extra });
const fail = (res, status, code, message) => res.status(status).json({ code, message });

const phoneOk = (v) => /^1[3-9]\d{9}$/.test(String(v || ''));
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function createApp(options = {}) {
  const db = openDb(options.dbFile || process.env.DB_FILE || ':memory:');
  const draws = createDrawService(db, options.drawOptions);
  const jwtSecret = options.jwtSecret || process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
  const captcha = createCaptchaStore();
  const limiter = createRateLimiter();
  const loginFails = new Map(); // phone -> { count, lockedUntil }

  const isDevAuth = () => process.env.ALLOW_DEV_AUTH === '1' && process.env.NODE_ENV !== 'production';

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  /* ---------------- 身份解析（JWT / 开发期 header） ---------------- */
  app.use((req, res, next) => {
    const auth = req.get('authorization') || '';
    if (auth.startsWith('Bearer ')) {
      const payload = verifyToken(auth.slice(7), jwtSecret);
      if (payload && Number.isInteger(payload.uid) && payload.uid > 0) req.userId = payload.uid;
    }
    if (!req.userId && isDevAuth()) {
      const uid = Number(req.get('x-user-id'));
      if (Number.isInteger(uid) && uid > 0) req.userId = uid;
    }
    next();
  });

  const requireUser = (req, res, next) => {
    if (!req.userId) return fail(res, 401, CODE.UNAUTHORIZED, '未登录');
    return next();
  };

  function rateLimit(req, res, bucket, limit, windowMs) {
    if (isDevAuth()) return true; // 开发/测试模式（ALLOW_DEV_AUTH=1）不拦，生产必须关闭该开关
    const { allowed, retryAfter } = limiter.hit(`${bucket}:${req.ip}`, limit, windowMs);
    if (allowed) return true;
    res.set('Retry-After', String(retryAfter));
    fail(res, 429, CODE.RATE_LIMITED, `操作过于频繁，请 ${retryAfter} 秒后再试`);
    return false;
  }

  /* ---------------- 基础 ---------------- */

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  /* ---------------- 认证 ---------------- */

  app.get('/api/auth/captcha', (req, res) => {
    ok(res, captcha.issue());
  });

  app.post('/api/auth/register', (req, res) => {
    if (!rateLimit(req, res, 'register', 3, 60 * 60 * 1000)) return;
    const { phone, password, nickname, captchaId, captchaAnswer } = req.body || {};
    if (!phoneOk(phone)) return fail(res, 400, CODE.INVALID_INPUT, '请输入正确的 11 位手机号');
    if (typeof password !== 'string' || password.length < 6 || password.length > 32) {
      return fail(res, 400, CODE.INVALID_INPUT, '密码长度需为 6-32 位');
    }
    const name = String(nickname || '').trim();
    if (name.length < 2 || name.length > 12) return fail(res, 400, CODE.INVALID_INPUT, '昵称需为 2-12 个字符');
    if (!captcha.verify(captchaId, captchaAnswer)) {
      return fail(res, 400, CODE.INVALID_INPUT, '验证码错误或已过期');
    }

    const existing = db.prepare('SELECT id FROM users WHERE phone = ?').get(String(phone));
    if (existing) return fail(res, 400, CODE.INVALID_INPUT, '该手机号已注册');

    let info;
    try {
      info = db.prepare('INSERT INTO users (phone, password_hash, nickname) VALUES (?, ?, ?)')
        .run(String(phone), hashPassword(password), name);
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return fail(res, 400, CODE.INVALID_INPUT, '该手机号已注册');
      }
      throw err;
    }
    const userId = Number(info.lastInsertRowid);
    const token = signToken({ uid: userId }, jwtSecret);
    return ok(res, {
      userId,
      token,
      user: { id: userId, phone: String(phone), nickname: name },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    if (!rateLimit(req, res, 'login', 5, 60 * 1000)) return;
    const { phone, password } = req.body || {};
    const key = String(phone || '');
    const rec = loginFails.get(key);
    if (rec && rec.lockedUntil && rec.lockedUntil > Date.now()) {
      const mins = Math.ceil((rec.lockedUntil - Date.now()) / 60000);
      return fail(res, 429, CODE.RATE_LIMITED, `连续登录失败，账号已锁定 ${mins} 分钟`);
    }

    const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(key);
    if (!user || !verifyPassword(password, user.password_hash)) {
      const next = rec && rec.lockedUntil && rec.lockedUntil <= Date.now() ? { count: 0 } : (rec || { count: 0 });
      next.count += 1;
      if (next.count >= 5) {
        next.lockedUntil = Date.now() + 15 * 60 * 1000;
        next.count = 0;
      }
      loginFails.set(key, next);
      return fail(res, 400, CODE.INVALID_INPUT, '手机号或密码错误');
    }

    loginFails.delete(key);
    const token = signToken({ uid: user.id }, jwtSecret);
    return ok(res, {
      token,
      user: { id: user.id, phone: user.phone, nickname: user.nickname },
    });
  });

  /* ---------------- 内容：系列 / 卡池 ---------------- */

  app.get('/api/series', (req, res) => {
    const rows = db.prepare(`
      SELECT s.id, s.code, s.title, s.theme, s.cover_url AS coverUrl,
             (SELECT COUNT(*) FROM heroes h WHERE h.series_id = s.id) AS total
      FROM series s WHERE s.status = 'active' ORDER BY s.id
    `).all();

    let ownedMap = new Map();
    if (req.userId) {
      db.prepare(`
        SELECT h.series_id AS seriesId, COUNT(*) AS owned
        FROM user_cards uc JOIN heroes h ON h.id = uc.hero_id
        WHERE uc.user_id = ? GROUP BY h.series_id
      `).all(req.userId).forEach((r) => ownedMap.set(r.seriesId, r.owned));
    }

    ok(res, rows.map((r) => ({
      ...r,
      imageUrl: `/art/series/${r.id}`,
      owned: ownedMap.get(r.id) || 0,
      pct: r.total ? Math.round(((ownedMap.get(r.id) || 0) / r.total) * 1000) / 10 : 0,
    })));
  });

  app.get('/api/pools', (req, res) => {
    const tier = String(req.query.tier || '');
    let pools = listActivePools(db);
    if (tier) pools = pools.filter((p) => p.tier === tier);
    ok(res, pools);
  });

  app.get('/api/pools/recommended', (req, res) => {
    ok(res, recommendPools(db, req.userId, 4));
  });

  app.get('/api/pools/:id', (req, res, next) => {
    try {
      const poolId = Number(req.params.id);
      const meta = getPoolMeta(db, poolId);
      if (!meta) return fail(res, 404, CODE.NOT_FOUND, '卡池不存在');

      const data = draws.describePool(poolId);
      data.meta = meta;
      data.series = {
        id: meta.seriesId,
        title: meta.seriesTitle,
        code: meta.seriesCode,
        theme: meta.theme,
        imageUrl: `/art/series/${meta.seriesId}`,
      };

      if (req.userId) {
        const pity = db.prepare('SELECT since_sr FROM pity_counters WHERE user_id = ? AND pool_id = ?')
          .get(req.userId, poolId);
        const ownedRow = db.prepare(`
          SELECT COUNT(*) AS owned FROM user_cards uc
          JOIN heroes h ON h.id = uc.hero_id
          WHERE uc.user_id = ? AND h.series_id = ?
        `).get(req.userId, meta.seriesId);
        data.pity = {
          sinceSr: pity ? pity.since_sr : 0,
          limit: meta.pityLimit,
          remain: Math.max(0, meta.pityLimit - (pity ? pity.since_sr : 0)),
        };
        data.series.owned = ownedRow ? ownedRow.owned : 0;
      }

      ok(res, data);
    } catch (err) { next(err); }
  });

  /* ---------------- 图鉴数据（含未收集卡） ---------------- */

  app.get('/api/heroes', (req, res) => {
    const rows = db.prepare(`
      SELECT h.id, h.code, h.name, h.rarity, h.title, h.quote, h.image_url AS imageUrl,
             s.id AS seriesId, s.title AS seriesTitle, s.theme
      FROM heroes h JOIN series s ON s.id = h.series_id
      WHERE s.status = 'active'
      ORDER BY s.id, h.id
    `).all();

    let ownedMap = new Map();
    if (req.userId) {
      db.prepare('SELECT hero_id, count, first_at FROM user_cards WHERE user_id = ?')
        .all(req.userId)
        .forEach((r) => ownedMap.set(r.hero_id, { count: r.count, firstAt: r.first_at }));
    }

    ok(res, rows.map((r) => {
      const mine = ownedMap.get(r.id);
      return { ...r, owned: !!mine, count: mine ? mine.count : 0, firstAt: mine ? mine.firstAt : null };
    }));
  });

  /* ---------------- 我的 ---------------- */

  app.get('/api/me', requireUser, (req, res) => {
    const user = db.prepare('SELECT id, phone, nickname, created_at FROM users WHERE id = ?').get(req.userId);
    if (!user) return fail(res, 401, CODE.UNAUTHORIZED, '用户不存在');
    ok(res, {
      id: user.id,
      phone: user.phone,
      nickname: user.nickname,
      createdAt: user.created_at,
      progress: computeProgress(req.userId),
    });
  });

  function computeProgress(userId) {
    const totals = db.prepare(`
      SELECT COUNT(*) AS total FROM heroes h JOIN series s ON s.id = h.series_id WHERE s.status = 'active'
    `).get().total;

    const byRarity = db.prepare(`
      SELECT h.rarity, COUNT(*) AS total FROM heroes h
      JOIN series s ON s.id = h.series_id WHERE s.status = 'active' GROUP BY h.rarity
    `).all();
    const ownedByRarity = new Map();
    db.prepare(`
      SELECT h.rarity, COUNT(*) AS owned FROM user_cards uc
      JOIN heroes h ON h.id = uc.hero_id
      JOIN series s ON s.id = h.series_id
      WHERE uc.user_id = ? AND s.status = 'active' GROUP BY h.rarity
    `).all(userId).forEach((r) => ownedByRarity.set(r.rarity, r.owned));

    const owned = db.prepare(`
      SELECT COUNT(*) AS owned FROM user_cards uc
      JOIN heroes h ON h.id = uc.hero_id
      JOIN series s ON s.id = h.series_id
      WHERE uc.user_id = ? AND s.status = 'active'
    `).get(userId).owned;

    const bySeries = db.prepare(`
      SELECT s.id AS seriesId, s.title, s.theme,
             (SELECT COUNT(*) FROM heroes h WHERE h.series_id = s.id) AS total
      FROM series s WHERE s.status = 'active' ORDER BY s.id
    `).all().map((row) => {
      const o = db.prepare(`
        SELECT COUNT(*) AS owned FROM user_cards uc
        JOIN heroes h ON h.id = uc.hero_id
        WHERE uc.user_id = ? AND h.series_id = ?
      `).get(userId, row.seriesId).owned;
      return {
        ...row,
        owned: o,
        pct: row.total ? Math.round((o / row.total) * 1000) / 10 : 0,
      };
    });

    const dup = db.prepare('SELECT COALESCE(SUM(count - 1), 0) AS extra FROM user_cards WHERE user_id = ?')
      .get(userId).extra;

    return {
      owned,
      total: totals,
      pct: totals ? Math.round((owned / totals) * 1000) / 10 : 0,
      duplicates: dup,
      byRarity: Object.keys(RARITY_ORDER)
        .reverse()
        .map((rarity) => {
          const totalRow = byRarity.find((r) => r.rarity === rarity);
          return {
            rarity,
            owned: ownedByRarity.get(rarity) || 0,
            total: totalRow ? totalRow.total : 0,
          };
        }),
      bySeries,
    };
  }

  app.get('/api/me/progress', requireUser, (req, res) => {
    ok(res, computeProgress(req.userId));
  });

  app.get('/api/me/cards', requireUser, (req, res) => {
    const items = db.prepare(`
      SELECT uc.hero_id AS heroId, uc.count, uc.first_at AS firstAt,
             h.code, h.name, h.rarity, h.title, h.quote, h.image_url AS imageUrl,
             s.id AS seriesId, s.title AS seriesTitle, s.theme
      FROM user_cards uc
      JOIN heroes h ON h.id = uc.hero_id
      JOIN series s ON s.id = h.series_id
      WHERE uc.user_id = ?
    `).all(req.userId).sort((a, b) => {
      const r = (RARITY_ORDER[b.rarity] || 0) - (RARITY_ORDER[a.rarity] || 0);
      return r !== 0 ? r : b.count - a.count;
    });

    const progress = computeProgress(req.userId);
    ok(res, { summary: progress, items });
  });

  app.get('/api/me/draws', requireUser, (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
    const cursor = Number(req.query.cursor) || 0;
    const rows = db.prepare(`
      SELECT dl.id, dl.hero_id AS heroId, dl.rarity, dl.pity_applied AS pityApplied,
             dl.cost_cents AS costCents, dl.created_at AS createdAt,
             h.name, h.code, h.image_url AS imageUrl,
             p.id AS poolId, p.code AS poolCode,
             s.title AS seriesTitle, s.theme
      FROM draw_logs dl
      JOIN heroes h ON h.id = dl.hero_id
      JOIN pools p ON p.id = dl.pool_id
      JOIN series s ON s.id = p.series_id
      WHERE dl.user_id = ? ${cursor ? 'AND dl.id < ?' : ''}
      ORDER BY dl.id DESC
      LIMIT ?
    `).all(...(cursor ? [req.userId, cursor, limit + 1] : [req.userId, limit + 1]));

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    ok(res, { items, nextCursor: hasMore ? items[items.length - 1].id : null });
  });

  app.get('/api/me/pity/:poolId', requireUser, (req, res, next) => {
    try {
      const poolId = Number(req.params.poolId);
      const meta = getPoolMeta(db, poolId);
      if (!meta) return fail(res, 404, CODE.NOT_FOUND, '卡池不存在');
      const row = db.prepare('SELECT since_sr FROM pity_counters WHERE user_id = ? AND pool_id = ?')
        .get(req.userId, poolId);
      const since = row ? row.since_sr : 0;
      ok(res, {
        poolId,
        sinceSr: since,
        limit: meta.pityLimit,
        remain: Math.max(0, meta.pityLimit - since),
        pct: Math.min(100, Math.round((since / meta.pityLimit) * 1000) / 10),
      });
    } catch (err) { next(err); }
  });

  /* ---------------- 抽卡（幂等 + 限流） ---------------- */

  function idempotentDraw(req, res, endpoint, payload, action) {
    const key = req.get('idempotency-key');
    const requestHash = sha256(JSON.stringify(payload));
    let row = null;

    if (key) {
      row = db.prepare('SELECT * FROM idempotency_keys WHERE user_id = ? AND key = ?')
        .get(req.userId, String(key));
      if (row) {
        if (row.request_hash !== requestHash || row.endpoint !== endpoint) {
          return fail(res, 409, CODE.IDEM_CONFLICT, '幂等键与本次请求不一致');
        }
        // 同一请求重放：原样返回首次结果（不重复扣库存、不重复发卡）
        return res.json({ code: 0, message: '幂等重放', data: JSON.parse(row.response), replayed: true });
      }
    }

    const result = action();

    if (key) {
      db.prepare(`
        INSERT OR IGNORE INTO idempotency_keys (user_id, key, endpoint, request_hash, response)
        VALUES (?, ?, ?, ?, ?)
      `).run(req.userId, String(key), endpoint, requestHash, JSON.stringify(result));
    }
    return ok(res, result);
  }

  app.post('/api/draw', requireUser, (req, res, next) => {
    try {
      if (!rateLimit(req, res, 'draw', 30, 60 * 1000)) return;
      const poolId = Number(req.body && req.body.poolId);
      idempotentDraw(req, res, 'draw', { poolId, times: 1 }, () => draws.draw(req.userId, poolId));
    } catch (err) { next(err); }
  });

  app.post('/api/draw/batch', requireUser, (req, res, next) => {
    try {
      if (!rateLimit(req, res, 'draw', 30, 60 * 1000)) return;
      const poolId = Number(req.body && req.body.poolId);
      const times = Number((req.body && req.body.times) || 10);
      idempotentDraw(req, res, 'draw/batch', { poolId, times }, () => draws.drawMany(req.userId, poolId, times));
    } catch (err) { next(err); }
  });

  /* ---------------- 卡面资源（成片优先，缺图回落到程序化 SVG） ---------------- */

  const artDir = path.join(__dirname, '..', 'public', 'images');

  function sendArt(res, kind, id) {
    const file = path.join(artDir, kind, `${id}.webp`);
    if (!fs.existsSync(file)) return false;
    res.set('Cache-Control', 'public, max-age=604800');
    res.type('image/webp');
    res.sendFile(file);
    return true;
  }

  app.get('/art/heroes/:id', (req, res) => {
    const id = Number(req.params.id);
    const hero = db.prepare(`
      SELECT h.id, h.code, h.name, h.rarity, h.title, h.quote,
             s.title AS seriesTitle, s.theme
      FROM heroes h JOIN series s ON s.id = h.series_id WHERE h.id = ?
    `).get(id);
    if (!hero) return fail(res, 404, CODE.NOT_FOUND, '卡面不存在');
    if (sendArt(res, 'heroes', id)) return;
    const svg = heroSvg(
      { code: hero.code, name: hero.name, rarity: hero.rarity, title: hero.title, quote: hero.quote },
      { title: hero.seriesTitle, theme: hero.theme, cover: { glyph: hero.seriesTitle.charAt(0) } },
    );
    res.set('Cache-Control', 'public, max-age=86400');
    res.type('image/svg+xml').send(svg);
  });

  app.get('/art/series/:id', (req, res) => {
    const id = Number(req.params.id);
    const series = db.prepare(`
      SELECT s.id, s.code, s.title, s.theme, s.status, m.accent
      FROM series s LEFT JOIN pools p ON p.series_id = s.id
      LEFT JOIN pool_meta m ON m.pool_id = p.id
      WHERE s.id = ? LIMIT 1
    `).get(id);
    if (!series) return fail(res, 404, CODE.NOT_FOUND, '系列不存在');
    if (sendArt(res, 'series', id)) return;
    const cover = db.prepare(`
      SELECT id FROM heroes WHERE series_id = ?
      ORDER BY CASE rarity WHEN 'SSR' THEN 0 WHEN 'SR' THEN 1 WHEN 'R' THEN 2 ELSE 3 END, id
    `).all(id).map((h) => path.join(artDir, 'heroes', `${h.id}.webp`)).find((f) => fs.existsSync(f));
    if (cover) {
      res.set('Cache-Control', 'public, max-age=604800');
      res.type('image/webp');
      return res.sendFile(cover);
    }
    const svg = seriesSvg({
      title: series.title,
      theme: series.theme,
      code: series.code,
      tagline: '',
      cover: { glyph: series.title.charAt(0), glow: series.accent || '#9c7a34' },
    }, { kicker: series.theme });
    res.set('Cache-Control', 'public, max-age=86400');
    res.type('image/svg+xml').send(svg);
  });

  /* ---------------- 前端静态资源 ---------------- */

  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir, {
    extensions: ['html'],
    maxAge: '1h',
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    },
  }));

  app.get(/^\/(?!api\/).*/, (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  /* ---------------- 兜底错误处理 ---------------- */

  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof DrawError) {
      return fail(res, err.status, err.code, err.message);
    }
    if (err && err.type === 'entity.parse.failed') {
      return fail(res, 400, CODE.INVALID_INPUT, '请求体不是合法 JSON');
    }
    console.error('[unhandled]', err);
    return fail(res, 500, CODE.SERVER, '服务异常');
  });

  return { app, db, draws, jwtSecret };
}

module.exports = { createApp };
