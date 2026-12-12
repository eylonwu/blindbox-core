'use strict';

const path = require('node:path');
const { createApp, createAppAsync } = require('./src/app');

const dbFile = process.env.DB_FILE || path.join(process.env.TMPDIR || '/tmp', 'blindbox', 'blindbox.db');
const useSqlJs = process.env.DB_DRIVER === 'sqljs';

// 进程级兜底：记录但不静默退出；随后由平台健康检查决定是否重启。
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
  process.exitCode = 1;
});

const port = Number(process.env.PORT) || 3000;

async function main() {
  const { app, db, flush } = useSqlJs
    ? await createAppAsync({ dbFile })
    : createApp({ dbFile });

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`blindbox-core listening on ${port} (driver=${useSqlJs ? 'sql.js' : 'node:sqlite'})`);
    console.log(`db file: ${dbFile}`);
  });

  function shutdown(signal) {
    console.log(`[${signal}] closing`);
    if (typeof flush === 'function') {
      try { flush(); } catch (_) { /* 落盘失败时不阻塞退出 */ }
    }
    server.close(() => {
      try { db.close(); } catch (_) { /* 已关闭 */ }
      process.exit(0);
    });
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('[startup] 启动失败', err);
  process.exit(1);
});
