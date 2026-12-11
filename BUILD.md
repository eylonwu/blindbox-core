# BUILD.md — 盲盒抽卡系统 · 施工规格

给 Trae Work：照着做。`db/schema.sql` 和 `src/draw.js` 已经定稿，**不要重写**。

## 0. 已经做完的（先读，再动手）

| 文件 | 职责 | 能不能改 |
|---|---|---|
| `db/schema.sql` | 8 张表 + 索引 + CHECK 约束 | 改表前先提 issue |
| `src/draw.js` | 加权抽样 / 保底 / 原子扣池 / 审计 / 复算 | **不许改逻辑** |
| `src/db.js` | 建库、WAL、busy_timeout | 可以加连接池 |
| `src/app.js` | 4 个路由 + 兜底中间件 | 可以扩 |
| `test/` | 10 条验收测试 | 只许加，不许删 |

跑一遍确认基线：

```bash
npm install
npm test        # 必须 10 pass / 0 fail
npm run dev     # http://localhost:3000 ，需 ALLOW_DEV_AUTH=1
```

## 1. 你的任务边界

**要做**：JWT 注册登录、限流、幂等键、卡库与图鉴接口、后台卡池管理、五个前端页面。
**不做**：抽样算法、扣减语句、表结构、审计字段。

判断标准：如果你正在写 `weight`、`stock`、`pity`、`roll` 相关的逻辑，说明越界了。

## 2. 接口契约

统一响应 `{ code, message, data }`，`code = 0` 表示成功。

| 方法 | 路径 | 入参 | 返回 | 状态 |
|---|---|---|---|---|
| GET | `/api/pools/:id` | — | `{ pool, totalStock, items[] }`，items 内含 `pctConfigured` 与 `pctLive` | ✅ 已实现 |
| POST | `/api/draw` | `{ poolId }` | `{ logId, hero, rarity, pityApplied, costCents, remaining }` | ✅ 已实现 |
| POST | `/api/draw/batch` | `{ poolId, times }` (times ≤ 10) | 上面结构的数组 | ✅ 已实现 |
| GET | `/healthz` | — | `{ ok: true }` | ✅ 已实现 |
| POST | `/api/auth/register` | `{ phone, password, nickname, captcha }` | `{ userId }` | ⬜ 待做 |
| POST | `/api/auth/login` | `{ phone, password }` | `{ token }` | ⬜ 待做 |
| GET | `/api/me/cards` | — | 卡库，按稀有度分组 | ⬜ 待做 |
| GET | `/api/me/progress` | — | `{ owned, total, pct }` | ⬜ 待做 |
| GET | `/api/me/draws` | `?cursor&limit` | 分页日志 | ⬜ 待做 |
| POST | `/api/admin/pools` | 卡池配置 | `{ ok }`，需二次确认 | ⬜ 待做 |
| GET | `/api/admin/audit` | `?userId&from&to` | 审计列表 | ⬜ 待做 |

错误码：

| code | HTTP | 含义 |
|---|---|---|
| 0 | 200 | 成功 |
| 40001 | 400 | 参数非法 |
| 40003 | 409 | 卡池已抽空 |
| 40101 | 401 | 未登录 |
| 40401 | 404 | 卡池不存在或未开放 |
| 40901 | 409 | 幂等冲突 |
| 40902 | 409 | 库存冲突，可重试 |
| 42901 | 429 | 触发限流 |
| 50000 | 500 | 服务异常（不返回堆栈） |

## 3. 三条不变量（改代码时不许破坏）

- **I1 库存永不为负**：扣减必须是 `UPDATE pool_items SET stock = stock - 1 WHERE id = ? AND stock > 0`，并检查 `changes === 1`；表上还有 `CHECK (stock >= 0)` 兜底。
- **I2 概率与权重一致**：只走累积权重，**禁止 `ORDER BY RANDOM()`**。它会直接让公示概率失真。
- **I3 结果可复算**：`draw_logs` 的 `roll` / `pity_roll` / `weight_snapshot` 三件套不能省，`verifyLog()` 依赖它们。

## 4. 待补的三件事（按顺序）

### 4.1 幂等键（防重复扣库存）

```sql
CREATE TABLE idempotency_keys (
  user_id    INTEGER NOT NULL,
  key        TEXT    NOT NULL,
  response   TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, key)
);
```

流程：请求带 `Idempotency-Key` 头 → 事务内先查，命中直接回放 `response`（40901）；未命中则抽卡、写 key、返回。**查 key 必须在同一个事务里**，否则挡不住并发重放。

### 4.2 JWT

`login` 签发，`Authorization: Bearer <token>`，中间件写 `req.userId`。
**上线前必须删掉 `ALLOW_DEV_AUTH` 分支**，它现在靠 `x-user-id` 头直接信任调用方。

### 4.3 限流

抽卡 30 次/分钟/IP；登录 5 次/分钟、连续失败 5 次锁 15 分钟；注册 3 次/小时 + 验证码。

## 5. 验收（不通过不算完成）

```bash
npm test
```

`test/concurrent.test.js` 里这条必须过：

> 总库存 100，发 500 次抽卡请求 → 成功恰好 100 次，其余 400 次返回 40003/40902，`SUM(stock)=0`，`draw_logs` 恰好 100 条。

前端再加一条人工验收：抽卡前必须能看到概率入口，且概率表不可折叠。

## 6. 换 PostgreSQL（上生产）

改三处，其余不动：

1. `withTx()`：`BEGIN IMMEDIATE` → `BEGIN`；异常 `ROLLBACK`。
2. 驱动：`node:sqlite` → `pg`，`db.prepare().run()` → `client.query()`，因此 `drawInner` 要改成 `async`。**注意：`await` 只能出现在事务开始和提交处，绝不能在"选卡"与"扣库存"之间插入。**
3. 建表：`AUTOINCREMENT` → `GENERATED ALWAYS AS IDENTITY`，`datetime('now')` → `now()`；`CHECK (stock >= 0)` 原样保留。

如果要换真并发，同一份 `test/` 指向 PG 再跑一遍 —— 那才是竞态验证。

## 7. 上 Cloudflare Workers + D1（可选）

能用，但要改两处认知：

- D1 **没有交互式事务**。`BEGIN IMMEDIATE` 不可用，多语句原子性只能靠 `db.batch([...])`。
- 好消息：单条 `UPDATE pool_items SET stock = stock - 1 WHERE id = ? AND stock > 0` 本身就是原子的，扣减这条不用改；把"扣库存 + 写日志 + 写卡库 + 更新保底"四句放进一个 `batch()` 即可。
- 代价：`drawInner` 的"先读候选、再扣减"跨了两条语句，D1 下需要改成"扣减成功后再读"，或者用 `batch` 把读也包进去。**这是一次真正的逻辑改动，别当成移植。**

如果只是想让作品能公网访问，优先选 Render / Railway 跑 Node 版，D1 方案留到有明确需求再动。

## 8. 已知限制（别当成 bug 修）

- 保底触发时在 SSR 集合内**等概率**选取，不按 `weight`。这是刻意设计（保底要保证"必出"，不是"再抽一次"）。
- SQLite 同步驱动下，并发测试实际是串行的。它验证**不变量**，不验证真实竞态。真实竞态要在 PG 上跑。
- 十连是"全成或全不成"：中途池空整笔回滚，不会出现"扣了 6 次钱只给 3 张卡"。
