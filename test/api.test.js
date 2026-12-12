'use strict';
const test = require('node:test');
const assert = require('node:assert');

// 强制走 JWT 路径（不启用 dev auth），顺带覆盖限流中间件不误伤正常请求。
delete process.env.ALLOW_DEV_AUTH;
delete process.env.NODE_ENV;

const { createApp } = require('../src/app');
const { seed } = require('../src/seed');

async function boot() {
  const { app, db } = createApp({ dbFile: ':memory:', jwtSecret: 'test-secret' });
  seed(db);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    db,
    close() {
      server.close();
      if (server.closeAllConnections) server.closeAllConnections();
    },
  };
}

async function req(base, path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${base}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function register(base, phone = '13900000001', nickname = '测试收藏家') {
  const cap = await req(base, '/api/auth/captcha');
  const nums = cap.body.data.question.match(/\d+/g).map(Number);
  const res = await req(base, '/api/auth/register', {
    method: 'POST',
    body: {
      phone,
      password: 'secret123',
      nickname,
      captchaId: cap.body.data.captchaId,
      captchaAnswer: nums.reduce((a, b) => a + b, 0),
    },
  });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
}

test('认证：验证码注册 → 登录 → /api/me；错误密码被拒', async () => {
  const ctx = await boot();
  try {
    const data = await register(ctx.base);
    assert.ok(data.token, '注册应直接返回 token');
    assert.strictEqual(data.user.nickname, '测试收藏家');

    const me = await req(ctx.base, '/api/me', { token: data.token });
    assert.strictEqual(me.status, 200);
    assert.strictEqual(me.body.data.phone, '13900000001');
    assert.ok(me.body.data.progress.total > 0);

    const badLogin = await req(ctx.base, '/api/auth/login', {
      method: 'POST', body: { phone: '13900000001', password: 'wrong-pass' },
    });
    assert.strictEqual(badLogin.status, 400);
    assert.strictEqual(badLogin.body.code, 40001);

    const login = await req(ctx.base, '/api/auth/login', {
      method: 'POST', body: { phone: '13900000001', password: 'secret123' },
    });
    assert.strictEqual(login.status, 200);
    assert.ok(login.body.data.token);

    const anonymous = await req(ctx.base, '/api/me');
    assert.strictEqual(anonymous.status, 401);
    assert.strictEqual(anonymous.body.code, 40101);
  } finally {
    ctx.close();
  }
});

test('抽卡：单抽、幂等重放、十连、卡库与进度同步', async () => {
  const ctx = await boot();
  try {
    const { token } = await register(ctx.base);

    const stockBefore = ctx.db.prepare('SELECT SUM(stock) AS s FROM pool_items WHERE pool_id = 1').get().s;

    const first = await req(ctx.base, '/api/draw', {
      method: 'POST', token, body: { poolId: 1 }, headers: { 'Idempotency-Key': 'test-key-1' },
    });
    assert.strictEqual(first.status, 200, JSON.stringify(first.body));
    assert.ok(first.body.data.logId > 0);
    assert.strictEqual(first.body.data.remaining, stockBefore - 1);

    const replay = await req(ctx.base, '/api/draw', {
      method: 'POST', token, body: { poolId: 1 }, headers: { 'Idempotency-Key': 'test-key-1' },
    });
    assert.strictEqual(replay.status, 200);
    assert.strictEqual(replay.body.data.logId, first.body.data.logId, '幂等重放必须返回同一结果');
    const stockAfterReplay = ctx.db.prepare('SELECT SUM(stock) AS s FROM pool_items WHERE pool_id = 1').get().s;
    assert.strictEqual(stockAfterReplay, stockBefore - 1, '重放不能重复扣库存');

    const conflict = await req(ctx.base, '/api/draw', {
      method: 'POST', token, body: { poolId: 2 }, headers: { 'Idempotency-Key': 'test-key-1' },
    });
    assert.strictEqual(conflict.status, 409);
    assert.strictEqual(conflict.body.code, 40901);

    const batch = await req(ctx.base, '/api/draw/batch', {
      method: 'POST', token, body: { poolId: 1, times: 10 }, headers: { 'Idempotency-Key': 'test-batch-1' },
    });
    assert.strictEqual(batch.status, 200, JSON.stringify(batch.body));
    assert.strictEqual(batch.body.data.length, 10);
    assert.strictEqual(new Set(batch.body.data.map((d) => d.logId)).size, 10);

    const cards = await req(ctx.base, '/api/me/cards', { token });
    assert.strictEqual(cards.status, 200);
    assert.ok(cards.body.data.items.length >= 1 && cards.body.data.items.length <= 11);
    assert.ok(cards.body.data.summary.pct > 0);
    assert.strictEqual(
      cards.body.data.items.reduce((s, c) => s + c.count, 0),
      11,
      '重复卡应累加在同一张卡面上',
    );

    const progress = await req(ctx.base, '/api/me/progress', { token });
    assert.strictEqual(progress.body.data.owned, cards.body.data.items.length);

    const draws = await req(ctx.base, '/api/me/draws?limit=5', { token });
    assert.strictEqual(draws.status, 200);
    assert.strictEqual(draws.body.data.items.length, 5);
    assert.ok(draws.body.data.nextCursor);
    assert.ok(draws.body.data.items[0].imageUrl.startsWith('/art/heroes/'));

    const cursor = draws.body.data.nextCursor;
    const next = await req(ctx.base, `/api/me/draws?limit=5&cursor=${cursor}`, { token });
    assert.strictEqual(next.body.data.items.length, 5);
    assert.notStrictEqual(next.body.data.items[0].id, draws.body.data.items[0].id);
  } finally {
    ctx.close();
  }
});

test('卡池：概率公示完整、保底进度可读、推荐带理由', async () => {
  const ctx = await boot();
  try {
    const login = await req(ctx.base, '/api/auth/login', {
      method: 'POST', body: { phone: '13800000000', password: 'blindbox2024' },
    });
    assert.strictEqual(login.status, 200);
    const { token } = login.body.data;

    const pools = await req(ctx.base, '/api/pools');
    assert.strictEqual(pools.status, 200);
    assert.strictEqual(pools.body.data.length, 6);
    const tiers = new Set(pools.body.data.map((p) => p.tier));
    assert.deepStrictEqual([...tiers].sort(), ['legend', 'premium', 'standard', 'starter']);

    const detail = await req(ctx.base, '/api/pools/1', { token });
    assert.strictEqual(detail.status, 200);
    const data = detail.body.data;
    assert.strictEqual(data.items.length, 10);
    assert.ok(data.pity && data.pity.limit === 40);
    assert.strictEqual(data.meta.tier, 'starter');

    const configured = data.items.reduce((s, i) => s + i.pctConfigured, 0);
    assert.ok(configured > 99 && configured < 101, `综合概率应约等于 100%，实际 ${configured}`);
    const live = data.items.reduce((s, i) => s + i.pctLive, 0);
    assert.ok(live > 99 && live < 101, `实时概率应约等于 100%，实际 ${live}`);

    const rec = await req(ctx.base, '/api/pools/recommended', { token });
    assert.strictEqual(rec.status, 200);
    assert.strictEqual(rec.body.data.length, 4);
    for (const pool of rec.body.data) {
      assert.ok(pool.reason && pool.reason.length > 4);
      assert.ok(typeof pool.score === 'number');
      assert.ok(pool.progress && pool.progress.total > 0);
    }

    const heroes = await req(ctx.base, '/api/heroes');
    assert.strictEqual(heroes.body.data.length, 60);
    assert.ok(heroes.body.data.every((h) => h.imageUrl.startsWith('/art/heroes/')));

    const series = await req(ctx.base, '/api/series');
    assert.strictEqual(series.body.data.length, 6);
  } finally {
    ctx.close();
  }
});

test('资源与兜底：卡面成片/兜底 SVG、系列封面、404、未登录抽卡', async () => {
  const ctx = await boot();
  try {
    const heroArt = await fetch(`${ctx.base}/art/heroes/1`);
    assert.strictEqual(heroArt.status, 200);
    const heroType = heroArt.headers.get('content-type') || '';
    assert.match(heroType, /image\/(svg\+xml|webp)/);
    if (heroType.includes('svg')) {
      const heroSvg = await heroArt.text();
      assert.ok(heroSvg.startsWith('<svg'));
      assert.ok(heroSvg.includes('NO.001'));
    }

    const seriesArt = await fetch(`${ctx.base}/art/series/3`);
    assert.strictEqual(seriesArt.status, 200);
    const seriesType = seriesArt.headers.get('content-type') || '';
    assert.match(seriesType, /image\/(svg\+xml|webp)/);
    if (seriesType.includes('svg')) {
      const seriesSvg = await seriesArt.text();
      assert.ok(seriesSvg.includes('山海绘卷'));
    }

    const missing = await req(ctx.base, '/api/pools/9999');
    assert.strictEqual(missing.status, 404);
    assert.strictEqual(missing.body.code, 40401);

    const draw = await req(ctx.base, '/api/draw', { method: 'POST', body: { poolId: 1 } });
    assert.strictEqual(draw.status, 401);
    assert.strictEqual(draw.body.code, 40101);
  } finally {
    ctx.close();
  }
});
