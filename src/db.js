'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA_PATH = path.join(__dirname, '..', 'db', 'schema.sql');
const EXTRA_PATH = path.join(__dirname, '..', 'db', 'extra.sql');

/**
 * 打开数据库并建表。
 * :memory: 用于测试，文件库用于开发。
 * schema.sql 与 draw.js 是定稿文件，这里只追加 extra.sql 里的增量表（幂等键 / 卡池分级元数据）。
 */
function openDb(file = ':memory:') {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }
  db.exec(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  db.exec(fs.readFileSync(EXTRA_PATH, 'utf8'));
  return db;
}

module.exports = { openDb, SCHEMA_PATH };
