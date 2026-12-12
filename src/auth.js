'use strict';

const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const TOKEN_TTL = '7d';
const ACCOUNT_RE = /^[\w\u4e00-\u9fa5@.]{3,32}$/u;

function createAuth(db, opts = {}) {
  const secret = opts.secret || process.env.JWT_SECRET || 'dev-only-secret-change-me';

  if (process.env.NODE_ENV === 'production' && !opts.secret && !process.env.JWT_SECRET) {
    console.error('[fatal] 生产环境必须配置 JWT_SECRET');
    process.exit(1);
  }

  // 简单的内存限流：登录 5 次/分钟，连续失败 5 次锁 15 分钟；注册 3 次/小时。
  const buckets = new Map();
  const failures = new Map();

  function hit(key, limit, windowMs) {
    const now = Date.now();
    const item = buckets.get(key);
    if (!item || item.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    item.count += 1;
    return item.count <= limit;
  }

  function locked(key) {
    const item = failures.get(key);
    if (!item) return false;
    if (item.until <= Date.now()) {
      failures.delete(key);
      return false;
    }
    return true;
  }

  function markFailure(key) {
    const now = Date.now();
    const item = failures.get(key) || { count: 0, until: 0 };
    item.count += 1;
    if (item.count >= 5) {
      item.until = now + 15 * 60 * 1000;
      item.count = 0;
    }
    failures.set(key, item);
  }

  function sign(user) {
    return jwt.sign({ sub: String(user.id), nickname: user.nickname }, secret, {
      expiresIn: TOKEN_TTL,
    });
  }

  function publicUser(row) {
    return { id: row.id, account: row.phone, nickname: row.nickname, createdAt: row.created_at };
  }

  /** Bearer Token → req.userId；解析失败一律按未登录处理 */
  function middleware(req, res, next) {
    const header = req.get('authorization') || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) return next();
    try {
      const payload = jwt.verify(token, secret);
      const id = Number(payload.sub);
      if (Number.isInteger(id) && id > 0) req.userId = id;
    } catch (_) {
      // 令牌过期或伪造：保持未登录
    }
    return next();
  }

  function requireUser(req, res, next) {
    if (!req.userId) return res.status(401).json({ code: 40101, message: '未登录' });
    return next();
  }

  function register(req, res) {
    const body = req.body || {};
    const account = String(body.account || body.phone || '').trim();
    const password = String(body.password || '');
    const nickname = String(body.nickname || '').trim() || account;

    const ip = req.ip || 'unknown';
    if (!hit(`reg:${ip}`, 3, 60 * 60 * 1000)) {
      return res.status(429).json({ code: 42901, message: '注册过于频繁，请稍后再试' });
    }
    if (!ACCOUNT_RE.test(account)) {
      return res.status(400).json({ code: 40001, message: '账号需为 3-32 位字母、数字、下划线或中文' });
    }
    if (password.length < 6 || password.length > 64) {
      return res.status(400).json({ code: 40001, message: '密码需 6-64 位' });
    }
    if (nickname.length > 24) {
      return res.status(400).json({ code: 40001, message: '昵称过长' });
    }

    const exists = db.prepare('SELECT id FROM users WHERE phone = ?').get(account);
    if (exists) return res.status(409).json({ code: 40903, message: '账号已存在' });

    const hash = bcrypt.hashSync(password, 10);
    const out = db.prepare(
      'INSERT INTO users (phone, password_hash, nickname) VALUES (?, ?, ?)',
    ).run(account, hash, nickname);
    const user = db
      .prepare('SELECT id, phone, nickname, created_at FROM users WHERE id = ?')
      .get(Number(out.lastInsertRowid));

    return res.status(201).json({
      code: 0, message: 'ok', data: { token: sign(user), user: publicUser(user) },
    });
  }

  function login(req, res) {
    const body = req.body || {};
    const account = String(body.account || body.phone || '').trim();
    const password = String(body.password || '');
    const ip = req.ip || 'unknown';

    if (locked(ip)) {
      return res.status(429).json({ code: 42901, message: '失败次数过多，请 15 分钟后再试' });
    }
    if (!hit(`login:${ip}`, 5, 60 * 1000)) {
      return res.status(429).json({ code: 42901, message: '登录过于频繁，请稍后再试' });
    }

    const user = db
      .prepare('SELECT id, phone, nickname, password_hash, created_at FROM users WHERE phone = ?')
      .get(account);

    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      markFailure(ip);
      return res.status(401).json({ code: 40102, message: '账号或密码不正确' });
    }

    return res.json({
      code: 0, message: 'ok', data: { token: sign(user), user: publicUser(user) },
    });
  }

  /** 游客账号：随机账号 + 随机密码，仅用于体验；可在个人页改密码前一直有效 */
  function guest(req, res) {
    const ip = req.ip || 'unknown';
    if (!hit(`guest:${ip}`, 10, 60 * 60 * 1000)) {
      return res.status(429).json({ code: 42901, message: '创建过于频繁，请稍后再试' });
    }
    const account = `guest_${crypto.randomBytes(4).toString('hex')}`;
    const password = crypto.randomBytes(9).toString('base64url');
    const hash = bcrypt.hashSync(password, 10);
    const out = db.prepare(
      'INSERT INTO users (phone, password_hash, nickname) VALUES (?, ?, ?)',
    ).run(account, hash, '游客');
    const user = db
      .prepare('SELECT id, phone, nickname, created_at FROM users WHERE id = ?')
      .get(Number(out.lastInsertRowid));

    return res.status(201).json({
      code: 0,
      message: 'ok',
      data: { token: sign(user), user: publicUser(user), guestPassword: password },
    });
  }

  function me(req, res) {
    const user = db
      .prepare('SELECT id, phone, nickname, created_at FROM users WHERE id = ?')
      .get(req.userId);
    if (!user) return res.status(401).json({ code: 40101, message: '未登录' });
    return res.json({ code: 0, message: 'ok', data: { user: publicUser(user) } });
  }

  function routes(app) {
    app.post('/api/auth/register', register);
    app.post('/api/auth/login', login);
    app.post('/api/auth/guest', guest);
    app.get('/api/auth/me', requireUser, me);
  }

  return { middleware, requireUser, routes, publicUser };
}

module.exports = { createAuth };
