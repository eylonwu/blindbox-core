'use strict';
/**
 * 重建开发数据库并灌入开局内容。
 * 用法：node scripts/seed.js [--reset]
 */
const fs = require('node:fs');
const path = require('node:path');
const { openDb } = require('../src/db');
const { seed } = require('../src/seed');

const file = process.env.DB_FILE || path.join('data', 'blindbox.db');
const reset = process.argv.includes('--reset');

if (reset) {
  for (const suffix of ['', '-wal', '-shm']) {
    const target = path.resolve(file + suffix);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
      console.log(`removed ${target}`);
    }
  }
}

const db = openDb(file);
const info = seed(db);
db.close();

console.log(`seeded ${file}:`, info);
console.log('demo account: 13800000000 / blindbox2024');
