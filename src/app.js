'use strict';
const express = require('express');
const { openDb } = require('./db');
const { createDrawService, DrawError } = require('./draw');

function createApp(options = {}) {
  const db = openDb(options.dbFile || process.env.DB_FILE || ':memory:');
  const draws = createDrawService(db, options.drawOptions);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  // 开发期身份注入：只有显式开启且非生产环境才生效，否则一律视为未登录（fail closed）。
  // 生产由 JWT 中间件写 req.userId，这里不做任何兜底放行。
  app.use((req, res, next) => {
    const devAuth = process.env.ALLOW_DEV_AUTH === '1' && process.env.NODE_ENV !== 'production';
    if (devAuth) {
      const uid = Number(req.get('x-user-id'));
      if (Number.isInteger(uid) && uid > 0) req.userId = uid;
    }
    next();
  });

  const requireUser = (req, res, next) => {
    if (!req.userId) return res.status(401).json({ code: 40101, message: '未登录' });
    return next();
  };

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  // 概率公示：configured 与 live 两个口径都返回，前端必须展示，不允许折叠。
  app.get('/api/pools/:id', (req, res, next) => {
    try {
      const data = draws.describePool(Number(req.params.id));
      res.json({ code: 0, message: 'ok', data });
    } catch (err) { next(err); }
  });

  app.post('/api/draw', requireUser, (req, res, next) => {
    try {
      const poolId = Number(req.body && req.body.poolId);
      res.json({ code: 0, message: 'ok', data: draws.draw(req.userId, poolId) });
    } catch (err) { next(err); }
  });

  app.post('/api/draw/batch', requireUser, (req, res, next) => {
    try {
      const poolId = Number(req.body && req.body.poolId);
      const times = Number((req.body && req.body.times) || 10);
      res.json({ code: 0, message: 'ok', data: draws.drawMany(req.userId, poolId, times) });
    } catch (err) { next(err); }
  });

  // 兜底：任何未预期异常都不能带堆栈返回给客户端，也不能让进程退出。
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err instanceof DrawError) {
      return res.status(err.status).json({ code: err.code, message: err.message });
    }
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ code: 40001, message: '请求体不是合法 JSON' });
    }
    console.error('[unhandled]', err);
    return res.status(500).json({ code: 50000, message: '服务异常' });
  });

  return { app, db, draws };
}

module.exports = { createApp };
