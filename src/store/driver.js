'use strict';

/**
 * 驱动接口约定（两种实现必须一致）：
 *   db.exec(sql)                      执行任意 SQL（可多语句）
 *   db.prepare(sql) -> stmt
 *   stmt.run(...params) -> { changes, lastInsertRowid }
 *   stmt.get(...params) -> row | undefined
 *   stmt.all(...params)  -> row[]
 *   db.close()
 *
 * draw.js 只依赖这五个方法，因此换驱动不需要动抽样逻辑。
 */

const fs = require('node:fs');
const path = require('node:path');

const SCHEMA_PATH = path.join(__dirname, '..', '..', 'db', 'schema.sql');

function readSchema() {
  return fs.readFileSync(SCHEMA_PATH, 'utf8');
}

/** node:sqlite（Node 22.13+ 内置，本地与自托管首选） */
function openNodeSqlite(file) {
  const { DatabaseSync } = require('node:sqlite');

  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }

  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') {
    raw.exec('PRAGMA journal_mode = WAL;');
    raw.exec('PRAGMA busy_timeout = 5000;');
  }
  raw.exec(readSchema());

  return {
    driver: 'node:sqlite',
    exec: (sql) => raw.exec(sql),
    prepare: (sql) => {
      const stmt = raw.prepare(sql);
      return {
        run: (...params) => {
          const out = stmt.run(...params);
          return {
            changes: Number(out.changes),
            lastInsertRowid: Number(out.lastInsertRowid),
          };
        },
        get: (...params) => stmt.get(...params),
        all: (...params) => stmt.all(...params),
      };
    },
    close: () => raw.close(),
  };
}

/** 把参数规整成 sql.js 能接受的值（它只认 number/string/Uint8Array/null） */
function normalizeParams(params) {
  return params.map((value) => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'bigint') return Number(value);
    if (typeof value === 'number' || typeof value === 'string') return value;
    return String(value);
  });
}

/**
 * sql.js（WASM，Node 20 云端运行时唯一可行方案）。
 * 数据落盘到持久化路径；没有持久盘时每次启动都会重新建库（文档已注明）。
 */
function openSqlJs(file) {
  // eslint-disable-next-line global-require
  const initSqlJs = require('sql.js');

  let SQL = null;
  let raw = null;
  let dirty = false;

  // sql.js 的初始化是异步的，但 draw.js 要求同步接口。
  // 这里用一次同步等待把初始化提前完成：调用方必须使用 openSqlJsAsync。
  const api = {
    driver: 'sql.js',
    exec: (sql) => {
      raw.run(sql);
      dirty = true;
    },
    prepare: (sql) => {
      const stmt = raw.prepare(sql);
      return {
        run: (...params) => {
          const bound = normalizeParams(params);
          if (bound.length) stmt.bind(bound);
          try {
            stmt.step();
          } finally {
            stmt.reset();
          }
          const out = {
            changes: raw.getRowsModified(),
            lastInsertRowid: 0,
          };
          if (/^\s*insert/i.test(sql)) {
            const row = raw.exec('SELECT last_insert_rowid() AS id');
            out.lastInsertRowid = Number(row[0].values[0][0]);
          }
          dirty = true;
          return out;
        },
        get: (...params) => {
          const bound = normalizeParams(params);
          try {
            if (bound.length) stmt.bind(bound);
            if (!stmt.step()) return undefined;
            return stmt.getAsObject();
          } finally {
            // 只 reset 不 free：draw.js / catalog.js 会缓存 statement 并复用，
            // free 会让下一次调用抛 "Statement closed"。
            stmt.reset();
          }
        },
        all: (...params) => {
          const bound = normalizeParams(params);
          const rows = [];
          try {
            if (bound.length) stmt.bind(bound);
            while (stmt.step()) rows.push(stmt.getAsObject());
          } finally {
            stmt.reset();
          }
          return rows;
        },
      };
    },
    close: () => {
      if (file !== ':memory:') {
        try {
          fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
          fs.writeFileSync(file, Buffer.from(raw.export()));
        } catch (err) {
          console.error('[sql.js] 落盘失败', err.message);
        }
      }
      raw.close();
    },
    flush: () => {
      if (!dirty) return;
      if (file === ':memory:') {
        dirty = false;
        return;
      }
      try {
        fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
        fs.writeFileSync(file, Buffer.from(raw.export()));
        dirty = false;
      } catch (err) {
        console.error('[sql.js] 落盘失败', err.message);
      }
    },
  };

  async function boot() {
    SQL = await initSqlJs();
    if (file !== ':memory:' && fs.existsSync(file)) {
      raw = new SQL.Database(fs.readFileSync(file));
    } else {
      raw = new SQL.Database();
    }
    raw.run('PRAGMA foreign_keys = ON;');
    raw.run(readSchema());
    return api;
  }

  return boot;
}

module.exports = { openNodeSqlite, openSqlJs, SCHEMA_PATH, readSchema };
