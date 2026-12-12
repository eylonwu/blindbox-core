'use strict';
const { createApp } = require('./src/app');
const { seedIfEmpty } = require('./src/seed');

const { app, db } = createApp({ dbFile: process.env.DB_FILE || 'data/blindbox.db' });

// 文件库首次启动自动写入开局内容；已有数据则跳过。
try {
  const seeded = seedIfEmpty(db);
  if (seeded) console.log('[seed] 已写入开局内容', seeded);
} catch (err) {
  console.error('[seed] 初始化失败', err);
}

// 进程级兜底：记录但不静默退出；随后由平台健康检查决定是否重启。
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
  process.exitCode = 1;
});

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, () => {
  console.log(`blindbox-core listening on ${port}`);
});

function shutdown(signal) {
  console.log(`[${signal}] closing`);
  server.close(() => {
    try { db.close(); } catch (_) { /* 已关闭 */ }
    process.exit(0);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
