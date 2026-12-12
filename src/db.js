'use strict';

const { openNodeSqlite, openSqlJs, SCHEMA_PATH } = require('./store/driver');

/**
 * 打开数据库并建表。
 * :memory: 用于测试，文件库用于开发。
 * 需要 Node 20 兼容（sql.js）时用 openDbAsync。
 */
function openDb(file = ':memory:') {
  return openNodeSqlite(file);
}

async function openDbAsync(file = ':memory:') {
  const boot = openSqlJs(file);
  return boot();
}

module.exports = { openDb, openDbAsync, SCHEMA_PATH };
