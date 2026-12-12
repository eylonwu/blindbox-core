'use strict';

const path = require('node:path');
const express = require('express');
const { openNodeSqlite } = require('./store/driver');
const { createDrawService, DrawError, CODE } = require('./draw');
const { createAuth } = require('./auth');
const { createCatalog } = require('./catalog');
const { seedIfEmpty } = require('./seed');
const bcrypt = require('bcryptjs');

const DEFAULT_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://eylonwu.github.io',
];

function cors(origins) {
  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin && origins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    return next();
  };
}

function buildApp(db, options) {
  const draws = createDrawService(db, options.drawOptions);
  const auth = createAuth(db, { secret: options.jwtSecret });
  const catalog = createCatalog(db);
  const origins = options.corsOrigins || DEFAULT_ORIGINS;

  // 内存库只用于测试：完全跳过种子，避免与测试夹具的自增主键冲突
  const isMemory = (options.dbFile || ':memory:') === ':memory:';
  if (options.seed === true || !isMemory) {
    seedIfEmpty(db, (password) => bcrypt.hashSync(password, 10), {
      demoUser: options.demoUser !== false,
    });
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(cors(origins));
  app.use(express.json({ limit: '32kb' }));
  app.use(auth.middleware);

  // 仅本地/测试可用：显式开启且非生产环境才信任 x-user-id，生产一律 fail closed。
  app.use((req, res, next) => {
    const devAuth = process.env.ALLOW_DEV_AUTH === '1' && process.env.NODE_ENV !== 'production';
    if (devAuth && !req.userId) {
      const uid = Number(req.get('x-user-id'));
      if (Number.isInteger(uid) && uid > 0) req.userId = uid;
    }
    next();
  });

  const requireUser = auth.requireUser;

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  auth.routes(app);
  catalog.routes(app, requireUser);

  app.post('/api/draw', requireUser, (req, res, next) => {
    try {
      const poolId = Number(req.body && req.body.poolId);
      const key = req.get('idempotency-key');
      if (!key) {
        return res.json({ code: 0, message: 'ok', data: draws.draw(req.userId, poolId) });
      }
      return respondWithIdempotency(res, next, req.userId, key, () => draws.draw(req.userId, poolId));
    } catch (err) { return next(err); }
  });

  app.post('/api/draw/batch', requireUser, (req, res, next) => {
    try {
      const poolId = Number(req.body && req.body.poolId);
      const times = Number((req.body && req.body.times) || 10);
      const key = req.get('idempotency-key');
      if (!key) {
        return res.json({ code: 0, message: 'ok', data: draws.drawMany(req.userId, poolId, times) });
      }
      return respondWithIdempotency(
        res, next, req.userId, key, () => draws.drawMany(req.userId, poolId, times),
      );
    } catch (err) { return next(err); }
  });

  /**
   * 幂等：先占位再抽卡。占位失败说明同 key 正在处理或已处理完，直接回报冲突，
   * 从而保证同一 key 最多扣一次库存。抽卡失败会释放占位，允许重试。
   */
  function respondWithIdempotency(res, next, userId, key, run) {
    const existing = db
      .prepare('SELECT response FROM idempotency_keys WHERE user_id = ? AND key = ?')
      .get(userId, key);
    if (existing) {
      if (!existing.response) {
        return res.status(409).json({ code: 40901, message: '同一请求正在处理，请勿重复提交' });
      }
      return res.json(JSON.parse(existing.response));
    }

    try {
      db.prepare('INSERT INTO idempotency_keys (user_id, key, response) VALUES (?, ?, ?)')
        .run(userId, key, '');
    } catch (_) {
      return res.status(409).json({ code: 40901, message: '同一请求正在处理，请勿重复提交' });
    }

    try {
      const payload = { code: 0, message: 'ok', data: run() };
      db.prepare('UPDATE idempotency_keys SET response = ? WHERE user_id = ? AND key = ?')
        .run(JSON.stringify(payload), userId, key);
      return res.json(payload);
    } catch (err) {
      try {
        db.prepare('DELETE FROM idempotency_keys WHERE user_id = ? AND key = ?').run(userId, key);
      } catch (_) { /* 释放失败时保留原始错误 */ }
      return next(err);
    }
  }

  // 静态站点：docs/ 就是 GitHub Pages 发布的根目录，本地以同构路径提供服务
  const docsDir = path.join(__dirname, '..', 'docs');
  app.use(express.static(docsDir, { extensions: ['html'], maxAge: 0 }));
  app.get('/', (req, res) => res.sendFile(path.join(docsDir, 'index.html')));

  // 兜底：任何未预期异常都不能带堆栈返回给客户端，也不能让进程退出
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof DrawError) {
      return res.status(err.status).json({ code: err.code, message: err.message });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ code: 40001, message: '请求体不是合法 JSON' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ code: 40001, message: '请求体过大' });
    }
    console.error('[unhandled]', err);
    return res.status(500).json({ code: 50000, message: '服务异常' });
  });

  return { app, db, draws };
}

/** 同步入口：node:sqlite（Node 22.13+）或内存库，测试与本地默认走这里 */
function createApp(options = {}) {
  const db = openNodeSqlite(options.dbFile || process.env.DB_FILE || ':memory:');
  return buildApp(db, options);
}

/** 异步入口：sql.js（Node 20 云端），draw.js 调用面保持一致 */
async function createAppAsync(options = {}) {
  const { openSqlJs } = require('./store/driver');
  const boot = openSqlJs(options.dbFile || process.env.DB_FILE || ':memory:');
  const db = await boot();
  const built = buildApp(db, options);
  if (typeof db.flush === 'function') {
    setInterval(() => db.flush(), 5000).unref();
    built.flush = () => db.flush();
  }
  return built;
}

module.exports = { createApp, createAppAsync, CODE };
