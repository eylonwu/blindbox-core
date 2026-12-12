'use strict';

/**
 * 前端公共层：顶栏、底部导航、提示、卡面渲染、角色仓库写入、在线/本地引擎。
 */

(function () {
  const D = window.BLINDBOX_DATA;
  const K = window.BLINDBOX_KERNEL;
  const S = window.BLINDBOX_STORE;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const RARITY_CN = { N: '普通', R: '稀有', SR: '超稀有', SSR: '极稀有' };
  const RARITY_COLOR = { N: '#7d8794', R: '#3d7ea6', SR: '#8155a8', SSR: '#b8862c' };

  const seriesOf = (code) => D.series.find((s) => s.code === code) || { title: code, motif: '·' };
  const heroOf = (code) => D.heroes.find((h) => h.code === code);
  const poolOf = (id) => D.pools.find((p) => p.id === Number(id));

  /** 卡池补齐 heroes 字段，供内核计算库存键 */
  function poolWithRoster(pool) {
    return {
      ...pool,
      heroes: D.heroes.filter((hero) => hero.series === pool.series),
    };
  }

  function toast(message, kind) {
    let host = $('.toast-host');
    if (!host) {
      host = document.createElement('div');
      host.className = 'toast-host';
      document.body.appendChild(host);
    }
    const node = document.createElement('div');
    node.className = `toast ${kind === 'bad' ? 'bad' : ''}`.trim();
    node.textContent = message;
    host.appendChild(node);
    setTimeout(() => {
      node.style.opacity = '0';
      node.style.transition = 'opacity .2s ease';
      setTimeout(() => node.remove(), 220);
    }, 2600);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  function fmtTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('zh-CN', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  }

  /* ---------------- 顶栏与导航 ---------------- */

  function renderChrome(activeTab, summary) {
    const bar = $('.topbar');
    if (bar) {
      const coins = summary && typeof summary.coins === 'number' ? summary.coins : null;
      const owned = summary && typeof summary.owned === 'number' ? summary.owned : null;
      const total = summary && typeof summary.total === 'number' ? summary.total : null;
      const online = isOnline();

      bar.innerHTML = `
        <div class="brand">
          <div class="brand-seal">盒</div>
          <div class="brand-text">
            <b>盲盒抽卡</b>
            <span>blindbox core</span>
          </div>
        </div>
        <div class="meta">
          ${coins !== null && !online ? `
            <div class="meta-item"><em>金币</em><b class="coin">${coins.toLocaleString('zh-CN')}</b></div>` : ''}
          ${owned !== null ? `
            <div class="meta-item"><em>图鉴</em><b>${owned}${total ? ` / ${total}` : ''}</b></div>` : ''}
          <span class="mode-tag ${online ? 'online' : ''}"><i></i>${online ? '云端校验' : '本地存档'}</span>
          <button class="link-btn" data-open="settings">设置</button>
        </div>`;
    }

    const nav = $('.tabbar');
    if (nav) {
      const items = [
        { key: 'draw', label: '抽卡', href: './index.html' },
        { key: 'codex', label: '图鉴', href: './codex.html' },
        { key: 'logs', label: '记录', href: './logs.html' },
        { key: 'vault', label: '仓库', href: './vault.html' },
      ];
      nav.innerHTML = items.map((item) => (
        `<a href="${item.href}" ${item.key === activeTab ? 'aria-current="page"' : ''}>${item.label}</a>`
      )).join('');
    }
  }

  /* ---------------- 弹层 ---------------- */

  function openSheet(id) {
    const node = document.getElementById(id);
    if (node) node.hidden = false;
  }

  function closeSheet(id) {
    const node = document.getElementById(id);
    if (node) node.hidden = true;
  }

  function bindSheets() {
    document.addEventListener('click', (event) => {
      const closer = event.target.closest('[data-close]');
      if (closer) {
        const node = closer.closest('.sheet');
        if (node) node.hidden = true;
      }
      if (event.target.classList && event.target.classList.contains('sheet')) {
        event.target.hidden = true;
      }
    });
  }

  /* ---------------- 卡面 ---------------- */

  async function resolveImage(hero) {
    try {
      const override = await S.getImage(hero.code);
      if (override) return override;
    } catch (_) { /* IndexedDB 不可用时退回内置链接 */ }
    return hero.imageUrl || '';
  }

  /** 小卡面（抽卡结果 / 图鉴共用） */
  async function faceHtml(hero, opts = {}) {
    const url = await resolveImage(hero);
    if (url) {
      return `<img src="${escapeHtml(url)}" alt="${escapeHtml(hero.name)}" loading="lazy"
        onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'r-initial',textContent:'${escapeHtml(hero.name.slice(0, 1))}'}))">`;
    }
    if (opts.initialClass === 'c-initial') {
      return `<span class="c-initial">${escapeHtml(hero.name.slice(0, 1))}</span>`;
    }
    return `<span class="r-initial">${escapeHtml(hero.name.slice(0, 1))}</span>`;
  }

  /** 用 Canvas 把卡面画成图片，供角色仓库存档 */
  function renderCardBlob(hero) {
    const W = 600;
    const H = 840;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const color = RARITY_COLOR[hero.rarity] || '#7d8794';
    const series = seriesOf(hero.series);

    ctx.fillStyle = '#fffdf7';
    ctx.fillRect(0, 0, W, H);

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, 'rgba(243,238,226,.9)');
    grad.addColorStop(1, 'rgba(224,215,196,.9)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, 300);

    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, W - 6, H - 6);

    ctx.fillStyle = color;
    ctx.fillRect(3, 3, W - 6, 10);

    ctx.fillStyle = 'rgba(23,20,15,.35)';
    ctx.font = '600 20px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(hero.code, 40, 62);

    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.font = '700 20px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText(`${hero.rarity} · ${RARITY_CN[hero.rarity] || ''}`, W - 40, 62);

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(23,20,15,.12)';
    ctx.font = '700 240px "Songti SC", "Noto Serif SC", serif';
    ctx.fillText(hero.name.slice(0, 1), W / 2, 250);

    ctx.fillStyle = '#17140f';
    ctx.font = '700 84px "Songti SC", "Noto Serif SC", serif';
    ctx.fillText(hero.name, W / 2, 470);

    ctx.fillStyle = 'rgba(23,20,15,.5)';
    ctx.font = '400 26px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText(hero.title || '', W / 2, 516);

    ctx.strokeStyle = 'rgba(23,20,15,.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(80, 566);
    ctx.lineTo(W - 80, 566);
    ctx.stroke();

    ctx.fillStyle = 'rgba(23,20,15,.72)';
    ctx.font = '400 26px "Songti SC", "Noto Serif SC", serif';
    wrapText(ctx, `「${hero.quote || ''}」`, W / 2, 622, W - 120, 42);

    ctx.fillStyle = 'rgba(23,20,15,.38)';
    ctx.font = '400 20px -apple-system, "PingFang SC", sans-serif';
    ctx.fillText(`${series.title}  ·  ${series.motif}`, W / 2, H - 62);

    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png', 0.92));
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    const chars = Array.from(text);
    let line = '';
    let cursorY = y;
    for (const ch of chars) {
      const next = line + ch;
      if (ctx.measureText(next).width > maxWidth && line) {
        ctx.fillText(line, x, cursorY);
        line = ch;
        cursorY += lineHeight;
      } else {
        line = next;
      }
    }
    if (line) ctx.fillText(line, x, cursorY);
  }

  /** 抽到角色后写入仓库：优先抓取真实立绘，跨域失败则用 Canvas 卡面 */
  async function archiveToVault(hero, source) {
    try {
      const url = await resolveImage(hero);
      let blob = null;
      if (url) {
        try {
          const res = await fetch(url, { mode: 'cors', cache: 'force-cache' });
          if (res.ok) {
            const type = res.headers.get('content-type') || '';
            if (type.startsWith('image/')) blob = await res.blob();
          }
        } catch (_) {
          blob = null;
        }
      }
      if (!blob) blob = await renderCardBlob(hero);

      await S.vaultAdd({
        heroCode: hero.code,
        name: hero.name,
        rarity: hero.rarity,
        title: hero.title || '',
        series: hero.series,
        source: source || (url ? 'image' : 'card'),
        blob,
        at: new Date().toISOString(),
      });
      return true;
    } catch (err) {
      console.warn('[vault] 存档失败', err);
      return false;
    }
  }

  /* ---------------- 引擎：本地 / 在线 ---------------- */

  const API_BASE = (window.BLINDBOX_CONFIG && window.BLINDBOX_CONFIG.apiBase) || '';

  function currentMode() {
    const saved = localStorage.getItem('blindbox_mode');
    if (saved === 'online' || saved === 'local') return saved;
    return (window.BLINDBOX_CONFIG && window.BLINDBOX_CONFIG.mode) || 'local';
  }

  function isOnline() {
    return Boolean(API_BASE) && currentMode() === 'online';
  }

  const local = {
    kind: 'local',
    state: null,

    async init() {
      this.state = await S.loadState(D.pools.map(poolWithRoster));
      return this.state;
    },

    async persist() {
      await S.saveState(this.state);
    },

    pools() {
      return D.pools.map((pool) => {
        const roster = poolWithRoster(pool);
        const desc = K.describePool(pool, D.heroes, this.state.stock);
        return {
          ...pool,
          seriesTitle: seriesOf(pool.series).title,
          totalStock: desc.totalStock,
          soldOut: desc.soldOut,
          kinds: roster.heroes.length,
        };
      });
    },

    poolDetail(poolId) {
      const pool = poolWithRoster(poolOf(poolId));
      const desc = K.describePool(pool, D.heroes, this.state.stock);
      return {
        pool,
        seriesTitle: seriesOf(pool.series).title,
        theme: seriesOf(pool.series).theme,
        totalStock: desc.totalStock,
        soldOut: desc.soldOut,
        items: desc.items.map((item) => {
          const hero = heroOf(item.code);
          return { ...item, hero, title: hero.title, quote: hero.quote };
        }),
      };
    },

    draw(poolId, times) {
      const pool = poolWithRoster(poolOf(poolId));
      const results = times === 1
        ? [K.drawOnce(this.state, pool, D.heroes)]
        : K.drawMany(this.state, pool, D.heroes, times);
      return { results, wallet: { coins: this.state.coins } };
    },

    cards() {
      const counts = this.state.cards;
      return D.heroes
        .filter((hero) => counts[hero.code])
        .map((hero) => ({ hero, count: counts[hero.code].count, firstAt: counts[hero.code].firstAt }));
    },

    progress() {
      const owned = Object.keys(this.state.cards).length;
      return { owned, total: D.heroes.length, pct: Math.round((owned / D.heroes.length) * 10000) / 100 };
    },

    logs() {
      return this.state.logs;
    },

    pityFor(poolId) {
      return this.state.pity[poolId] || 0;
    },
  };

  const remote = {
    kind: 'remote',
    token: localStorage.getItem('blindbox_token') || '',
    user: null,

    async call(path, options = {}) {
      const headers = { ...(options.headers || {}) };
      if (options.body) headers['Content-Type'] = 'application/json';
      if (this.token) headers.Authorization = `Bearer ${this.token}`;
      const res = await fetch(`${API_BASE}${path}`, {
        method: options.method || (options.body ? 'POST' : 'GET'),
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.code !== 0) {
        const err = new Error((data && data.message) || `请求失败 ${res.status}`);
        err.code = data && data.code;
        throw err;
      }
      return data.data;
    },

    async ensureAuth() {
      if (this.token) {
        try {
          const data = await this.call('/api/auth/me');
          this.user = data.user;
          return;
        } catch (_) {
          this.token = '';
          localStorage.removeItem('blindbox_token');
        }
      }
      const guest = await this.call('/api/auth/guest', { body: {} });
      this.token = guest.token;
      this.user = guest.user;
      localStorage.setItem('blindbox_token', guest.token);
    },

    async init() {
      await this.ensureAuth();
      return this.user;
    },

    async persist() {},

    pools() {
      return this.cachedPools || [];
    },

    poolDetail(poolId) {
      return this.cachedDetail || null;
    },

    async loadPools() {
      const list = await this.call('/api/pools');
      this.cachedPools = list.map((item) => ({
        id: item.id,
        code: item.code,
        series: D.series.find((s) => s.title === item.seriesTitle)?.code || 'onepiece',
        name: item.code,
        price: item.priceCents,
        pityLimit: item.pityLimit,
        seriesTitle: item.seriesTitle,
        totalStock: item.totalStock,
        soldOut: item.totalStock === 0,
        kinds: item.kinds,
      }));
      return this.cachedPools;
    },

    async loadPoolDetail(poolId) {
      const data = await this.call(`/api/pools/${poolId}`);
      this.cachedDetail = {
        pool: {
          id: data.pool.id,
          code: data.pool.code,
          seriesTitle: data.pool.seriesTitle,
          theme: data.pool.theme,
          price: data.pool.priceCents,
          pityLimit: data.pool.pityLimit,
        },
        seriesTitle: data.pool.seriesTitle,
        theme: data.pool.theme,
        totalStock: data.totalStock,
        soldOut: data.soldOut,
        items: data.heroes.map((item) => ({
          code: item.code,
          name: item.name,
          rarity: item.rarity,
          stock: item.stock,
          pctConfigured: item.pctConfigured,
          pctLive: item.pctLive,
          hero: { code: item.code, name: item.name, rarity: item.rarity, title: item.title, quote: item.quote, series: 'onepiece' },
        })),
      };
      return this.cachedDetail;
    },

    async draw(poolId, times) {
      const data = times === 1
        ? await this.call('/api/draw', { body: { poolId } })
        : await this.call('/api/draw/batch', { body: { poolId, times } });
      const list = Array.isArray(data) ? data : [data];
      return {
        results: list.map((item) => ({
          hero: { code: item.hero.code, name: item.hero.name, rarity: item.rarity, title: '', quote: '', series: 'onepiece' },
          rarity: item.rarity,
          pityApplied: item.pityApplied,
          isNew: true,
        })),
        wallet: null,
      };
    },

    async cards() {
      const data = await this.call('/api/me/cards');
      const flat = [];
      for (const rarity of ['SSR', 'SR', 'R', 'N']) {
        for (const item of data.grouped[rarity] || []) {
          flat.push({ hero: { code: item.code, name: item.name, rarity: item.rarity, title: item.title, quote: item.quote, series: 'onepiece' }, count: item.count, firstAt: item.firstAt });
        }
      }
      return flat;
    },

    async progress() {
      return this.call('/api/me/progress');
    },

    async loadLogs() {
      const data = await this.call('/api/me/draws?limit=50');
      return data.items.map((item) => ({
        id: item.id,
        name: item.name,
        heroCode: item.code,
        rarity: item.rarity,
        roll: item.roll,
        pityRoll: item.pityRoll,
        pityApplied: item.pityApplied,
        weightSnapshot: item.weightSnapshot,
        cost: item.costCents,
        at: item.createdAt,
      }));
    },
  };

  function engine() {
    return isOnline() ? remote : local;
  }

  window.BLINDBOX_UI = {
    $, $$, toast, escapeHtml, fmtTime,
    renderChrome, bindSheets, openSheet, closeSheet,
    seriesOf, heroOf, poolOf, poolWithRoster,
    faceHtml, resolveImage, renderCardBlob, archiveToVault,
    RARITY_CN, RARITY_COLOR,
    engine, isOnline, local, remote, API_BASE, currentMode,
  };
})();
