'use strict';
/**
 * 认证与风控小工具：密码散列（scrypt）、HS256 JWT、图形算式验证码、内存限流。
 * 不引入额外依赖，全部基于 node:crypto。
 */
const crypto = require('node:crypto');

/* ---------------- 密码 ---------------- */

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(password), salt, 32).toString('hex');
  return `s1$${salt}$${derived}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 's1') return false;
  const [, salt, expected] = parts;
  const actual = crypto.scryptSync(String(password), salt, 32);
  const exp = Buffer.from(expected, 'hex');
  return exp.length === actual.length && crypto.timingSafeEqual(exp, actual);
}

/* ---------------- JWT (HS256) ---------------- */

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signToken(payload, secret, ttlSec = 60 * 60 * 24 * 14) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ ...payload, iat: now, exp: now + ttlSec }));
  const data = `${header}.${body}`;
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token, secret) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch (_) {
    return null;
  }
  if (!payload || typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) return null;
  return payload;
}

/* ---------------- 验算码 ---------------- */

function createCaptchaStore(ttlMs = 5 * 60 * 1000) {
  const store = new Map();

  function sweep() {
    const now = Date.now();
    for (const [id, rec] of store) if (rec.expiresAt < now) store.delete(id);
  }

  return {
    issue() {
      sweep();
      const a = crypto.randomInt(2, 10);
      const b = crypto.randomInt(1, 10);
      const id = crypto.randomBytes(9).toString('hex');
      store.set(id, { answer: a + b, expiresAt: Date.now() + ttlMs });
      return { captchaId: id, question: `${a} + ${b} = ?`, ttl: Math.round(ttlMs / 1000) };
    },
    verify(id, answer) {
      sweep();
      const rec = store.get(String(id || ''));
      if (!rec) return false;
      store.delete(String(id));
      return Number(answer) === rec.answer;
    },
  };
}

/* ---------------- 限流 ---------------- */

/** 固定窗口计数；单进程内存实现，足够挡住脚本刷接口。 */
function createRateLimiter() {
  const buckets = new Map();

  return {
    hit(key, limit, windowMs) {
      const now = Date.now();
      let rec = buckets.get(key);
      if (!rec || rec.resetAt <= now) {
        rec = { count: 0, resetAt: now + windowMs };
        buckets.set(key, rec);
      }
      rec.count += 1;
      const allowed = rec.count <= limit;
      return { allowed, retryAfter: Math.max(1, Math.ceil((rec.resetAt - now) / 1000)) };
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  createCaptchaStore,
  createRateLimiter,
};
