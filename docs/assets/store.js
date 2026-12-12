'use strict';

/**
 * 本地持久化：IndexedDB
 *   kv      —— 游戏状态（余额 / 库存 / 保底 / 卡库 / 日志）
 *   vault   —— 角色仓库里的图片（Blob + 元数据），支持单张删除
 *   images  —— 用户为某个角色指定的图片直链（覆盖内置 imageUrl）
 */

(function () {
  const DB_NAME = 'blindbox-core';
  const DB_VERSION = 1;
  const STATE_KEY = 'state-v1';
  const START_COINS = 12000;

  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('vault')) {
          db.createObjectStore('vault', { keyPath: 'id', autoIncrement: true });
        }
        if (!db.objectStoreNames.contains('images')) db.createObjectStore('images');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function tx(store, mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const os = t.objectStore(store);
      let out;
      try {
        out = fn(os);
      } catch (err) {
        reject(err);
        return;
      }
      t.oncomplete = () => {
        // os.get() 无记录时 result 为 undefined，必须按 IDBRequest 取 result，
        // 否则会把请求对象本身当成值返回。
        if (typeof IDBRequest !== 'undefined' && out instanceof IDBRequest) {
          resolve(out.result);
          return;
        }
        resolve(out && out.result !== undefined ? out.result : out);
      };
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  function freshState(pools) {
    const pity = {};
    const stock = {};
    for (const pool of pools) {
      pity[pool.id] = 0;
      const roster = pool.heroes || [];
      for (const hero of roster) {
        stock[`${pool.id}:${hero.code}`] = pool.stock[hero.rarity];
      }
    }
    return { v: 1, coins: START_COINS, stock, pity, cards: {}, logs: [], seq: 0 };
  }

  async function loadState(pools) {
    const raw = await tx('kv', 'readonly', (os) => os.get(STATE_KEY));
    if (!raw) return freshState(pools);
    const base = freshState(pools);
    return {
      ...base,
      ...raw,
      stock: { ...base.stock, ...(raw.stock || {}) },
      pity: { ...base.pity, ...(raw.pity || {}) },
      cards: raw.cards || {},
      logs: Array.isArray(raw.logs) ? raw.logs : [],
    };
  }

  function saveState(state) {
    return tx('kv', 'readwrite', (os) => os.put(JSON.parse(JSON.stringify(state)), STATE_KEY));
  }

  function resetState(pools) {
    return tx('kv', 'readwrite', (os) => os.put(freshState(pools), STATE_KEY));
  }

  /* ---------- 角色仓库 ---------- */

  function vaultAdd(record) {
    return tx('vault', 'readwrite', (os) => os.add(record));
  }

  function vaultAll() {
    return tx('vault', 'readonly', (os) => os.getAll());
  }

  function vaultDelete(id) {
    return tx('vault', 'readwrite', (os) => os.delete(id));
  }

  function vaultClear() {
    return tx('vault', 'readwrite', (os) => os.clear());
  }

  function vaultCount() {
    return tx('vault', 'readonly', (os) => os.count());
  }

  /* ---------- 角色图片直链 ---------- */

  function getImage(code) {
    return tx('images', 'readonly', (os) => os.get(code));
  }

  function setImage(code, url) {
    return tx('images', 'readwrite', (os) => (url ? os.put(url, code) : os.delete(code)));
  }

  function allImages() {
    return tx('images', 'readonly', (os) => os.getAllKeys().then(() => os.getAll()));
  }

  window.BLINDBOX_STORE = {
    START_COINS,
    loadState,
    saveState,
    resetState,
    freshState,
    vaultAdd,
    vaultAll,
    vaultDelete,
    vaultClear,
    vaultCount,
    getImage,
    setImage,
    allImages,
  };
})();
