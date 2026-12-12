# blindbox-core

盲盒抽卡系统：加权概率 / 保底 / 原子扣池 / 可复算审计，配一套可按系列浏览的抽卡站点与角色仓库。

- 线上站点：<https://eylonwu.github.io/blindbox-core/>
- 抽卡内核：`src/draw.js`（不许改逻辑，测试逐条守着三条不变量）
- 表结构：`db/schema.sql`
- 施工规格：`BUILD.md`

## 三条不变量

| 编号 | 内容 | 保证方式 |
|---|---|---|
| I1 | 库存永不为负 | 条件更新 + 检查影响行数；表上 `CHECK (stock >= 0)` |
| I2 | 概率与权重一致 | 只走累积权重抽样，不用 `ORDER BY RANDOM()` |
| I3 | 结果可复算 | `draw_logs` 保存 `roll` / `pity_roll` / `weight_snapshot` |

## 两种运行模式

站点 `docs/` 默认是**本地存档模式**：抽卡内核在浏览器里运行，余额、库存、卡库、记录写入 IndexedDB，断网也能玩，GitHub Pages 直接托管即可。

把 `docs/assets/config.js` 的 `apiBase` 改成已部署的后端地址、`mode` 改成 `online`，就切到**云端校验模式**，抽卡与卡库由服务端执行。

## 本地开发

```bash
npm install
npm test           # 14 条测试
npm run dev        # http://localhost:3000
```

首次启动会自动灌入 3 个系列、24 个角色、6 个卡池，并创建演示账号：

- 账号 `13800000000`
- 密码 `blindbox2026`

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `3000` | 监听端口 |
| `DB_FILE` | `$TMPDIR/blindbox/blindbox.db` | SQLite 文件路径 |
| `DB_DRIVER` | `sqlite` | `sqlite` 用 `node:sqlite`（Node 22.13+）；`sqljs` 用 WASM（Node 20 兼容） |
| `JWT_SECRET` | 开发默认值 | 生产必须设置，否则拒绝启动 |
| `ALLOW_DEV_AUTH` | 关闭 | 仅本地/测试可用；生产环境永远无效 |

## 接口

统一响应 `{ code, message, data }`，`code=0` 为成功。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/pools` | 卡池列表 |
| GET | `/api/pools/:id` | 卡池详情与概率公示 |
| POST | `/api/draw` | 单抽，支持 `Idempotency-Key` |
| POST | `/api/draw/batch` | 十连（一次事务，全成或全不成） |
| POST | `/api/auth/register` | 注册 |
| POST | `/api/auth/login` | 登录，返回 JWT |
| POST | `/api/auth/guest` | 游客账号 |
| GET | `/api/auth/me` | 当前账号 |
| GET | `/api/me/cards` | 我的卡库（按稀有度分组） |
| GET | `/api/me/progress` | 收集进度 |
| GET | `/api/me/draws` | 抽卡记录（游标分页） |
| GET | `/healthz` | 健康检查 |

错误码见 `docs/about.html`。

## 站点结构

```
docs/
├── index.html      抽卡
├── codex.html      图鉴
├── logs.html       记录 + 复算
├── vault.html      角色仓库（IndexedDB 存图，可单张删除）
├── about.html      规则 / 接口 / 图片说明
├── assets/
│   ├── app.css     设计系统（米白纸感 / 墨黑 / 朱红 / 黄铜）
│   ├── heroes.js   24 个角色与 6 个卡池（唯一数据源）
│   ├── kernel.js   浏览器端抽卡内核（与 src/draw.js 同构）
│   ├── store.js    IndexedDB：状态 / 仓库 / 图片直链
│   ├── ui.js       顶栏、导航、卡面渲染、仓库写入、引擎切换
│   └── config.js   apiBase 与 mode
```

## 角色图片

默认不内置任何受版权保护的立绘，卡面由排版生成（编号 + 姓名 + 台词 + 稀有度）。
需要真实立绘时，两种方式：

1. 在「角色仓库」里点某张卡的「换图」，粘贴图片直链，存在本地 IndexedDB；
2. 直接改 `docs/assets/heroes.js` 的 `imageUrl` 字段。

图片仅保存在浏览器本地，不会上传。角色形象版权归各自权利人所有，本项目仅用于个人学习演示，不涉及真实货币交易。

## 已知限制

- 本地模式的余额、库存、卡库只在这台设备上；清浏览器数据会重置。
- 云端免费实例会休眠，重启后服务端数据丢失；本地存档不受影响。
- 十连中途池空会整笔回滚，不会出现扣了钱只给几张卡。
