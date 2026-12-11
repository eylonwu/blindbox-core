'use strict';
const test = require('node:test');
const assert = require('node:assert');

process.env.ALLOW_DEV_AUTH = '1';
const { createApp } = require('../src/app');
const { seed } = require('./helpers');

test('接口层：500 次并发请求不超卖，错误码稳定', async () => {
  const TOTAL = 500;
  // Windows 的 accept 队列扛不住 500 条同时建连（会 ECONNREFUSED），
  // 所以按 64 路窗口滚动发送。压的是数据库争用，不是 TCP 栈。
  const window = 64;

  const { app, db } = createApp({ dbFile: ':memory:' });
  seed(db, { stock: 25 }); // 4 张卡 × 25 = 总库存 100

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}/api/draw`;

  const call = async () => {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-user-id': '1' },
        body: JSON.stringify({ poolId: 1 }),
      });
      const body = await res.json();
      return { status: res.status, code: body.code };
    } catch (err) {
      return { status: -1, code: -1 };
    }
  };

  const results = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < TOTAL) {
      cursor += 1;
      results.push(await call());
    }
  };

  await Promise.all(Array.from({ length: window }, worker));

  server.close();
  if (server.closeAllConnections) server.closeAllConnections();

  const ok = results.filter((r) => r.status === 200).length;
  const conflict = results.filter((r) => r.status === 409);
  const network = results.filter((r) => r.status === -1).length;

  assert.strictEqual(network, 0, '不应出现网络层失败');
  assert.strictEqual(ok, 100, `成功数应为 100，实际 ${ok}`);
  assert.strictEqual(conflict.length, 400);
  assert.ok(
    conflict.every((r) => r.code === 40003 || r.code === 40902),
    '失败必须是池空或库存冲突',
  );

  assert.strictEqual(db.prepare('SELECT SUM(stock) AS s FROM pool_items').get().s, 0);
  assert.strictEqual(db.prepare('SELECT MIN(stock) AS m FROM pool_items').get().m, 0);
  assert.strictEqual(db.prepare('SELECT COUNT(*) AS c FROM draw_logs').get().c, 100);
  assert.strictEqual(db.prepare('SELECT SUM(count) AS c FROM user_cards').get().c, 100);
});

test('接口层：未登录一律 401，不能靠 header 绕过（未开 dev auth 时）', async () => {
  const { app } = createApp({ dbFile: ':memory:' });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();

  process.env.ALLOW_DEV_AUTH = '0';
  const res = await fetch(`http://127.0.0.1:${port}/api/draw`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': '1' },
    body: JSON.stringify({ poolId: 1 }),
  });
  process.env.ALLOW_DEV_AUTH = '1';

  server.close();
  if (server.closeAllConnections) server.closeAllConnections();

  assert.strictEqual(res.status, 401);
});
