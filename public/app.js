'use strict';

/* =========================================================
   奇遇匣 · BOXVERSE 前端
   纯原生 JS，无构建步骤；所有数据来自 blindbox-core 接口。
   ========================================================= */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const view = $('#view');
const RARITIES = ['SSR', 'SR', 'R', 'N'];
const TIER_LABEL = { starter: '入门', standard: '进阶', premium: '典藏', legend: '限定' };
const TIER_ORDER = ['starter', 'standard', 'premium', 'legend'];
const THEME_ACCENT = { anime: '#b8412c', guofeng: '#9c7a34', mecha: '#54697a' };
const RARITY_COLOR = { N: '#8b8377', R: '#436f8c', SR: '#6d57a3', SSR: '#9c7a34' };
const TOKEN_KEY = 'boxverse_token';

const state = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  user: null,
  pools: [],
  recs: [],
  heroes: [],
  series: [],
  progress: null,
  galleryFilter: { series: 'all', rarity: 'all', lockedOnly: false },
  history: { items: [], cursor: null, loading: false, loaded: false },
  stageTimers: [],
};

/* ---------------- 工具 ---------------- */

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const yuan = (cents) => `¥${(Number(cents || 0) / 100).toFixed(0)}`;
const accentOf = (pool) => pool.accent || THEME_ACCENT[pool.theme] || '#b8412c';

function fmtTime(raw) {
  if (!raw) return '';
  const iso = String(raw).includes('T') ? raw : `${String(raw).replace(' ', 'T')}Z`;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return raw;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toast(message, type = '') {
  const wrap = $('#toast-wrap');
  const el = document.createElement('div');
  el.className = `toast ${type}`.trim();
  el.textContent = message;
  wrap.appendChild(el);
  setTimeout(() => {
    el.classList.add('hide');
    setTimeout(() => el.remove(), 320);
  }, 3200);
}

class ApiError extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function api(path, opts = {}) {
  const { method = 'GET', body, auth = true, headers = {} } = opts;
  const finalHeaders = { ...headers };
  if (body !== undefined) finalHeaders['content-type'] = 'application/json';
  if (auth && state.token) finalHeaders.authorization = `Bearer ${state.token}`;
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: finalHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (_) {
    throw new ApiError(50000, '网络连接失败，请稍后重试', 0);
  }
  let payload = null;
  try { payload = await res.json(); } catch (_) { /* 非 JSON */ }
  if (!res.ok || !payload || payload.code !== 0) {
    const code = payload && payload.code ? payload.code : 50000;
    const message = (payload && payload.message) || '请求失败，请稍后重试';
    if (res.status === 401) {
      clearAuth();
      if (currentRoute().name !== 'auth') location.hash = '#/auth';
    }
    throw new ApiError(code, message, res.status);
  }
  return payload.data;
}

function clearAuth() {
  state.token = '';
  state.user = null;
  localStorage.removeItem(TOKEN_KEY);
}

function currentRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [name, id] = raw.split('/');
  return { name: name || 'home', id: id || '' };
}

/* ---------------- 身份展示 ---------------- */

function renderUserArea() {
  const area = $('#user-area');
  if (state.user) {
    const nick = state.user.nickname || '收藏家';
    const pct = state.user.progress ? state.user.progress.pct : 0;
    area.innerHTML = `
      <a class="user-chip" href="#/gallery" title="查看我的图鉴">
        <span class="avatar">${esc(nick.slice(0, 1))}</span>
        <span class="user-meta">
          <b>${esc(nick)}</b>
          <small>图鉴 ${pct}%</small>
        </span>
      </a>
      <button class="icon-btn" id="logout-btn" title="退出登录" aria-label="退出登录">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
      </button>`;
    $('#logout-btn').addEventListener('click', () => {
      clearAuth();
      renderUserArea();
      toast('已退出登录');
      location.hash = '#/home';
    });
  } else {
    area.innerHTML = `<a class="btn sm primary" href="#/auth">登录 / 注册</a>`;
  }
}

async function refreshMe() {
  if (!state.token) return;
  try {
    state.user = await api('/api/me');
    renderUserArea();
  } catch (_) { /* 已由 api() 处理 */ }
}

/* ---------------- 首页 ---------------- */

function poolCard(pool) {
  const accent = accentOf(pool);
  const livePct = pool.itemCount ? Math.round((pool.liveCount / pool.itemCount) * 100) : 0;
  const soldOut = pool.remaining <= 0;
  return `
    <a class="pool-card" href="#/pool/${pool.id}" style="--accent:${accent}">
      <div class="pool-thumb">
        <img src="/art/series/${pool.seriesId}" alt="${esc(pool.seriesTitle)}" loading="lazy">
        <span class="pool-tier">${esc(pool.tierName)}池</span>
        <span class="pool-stock-flag">${soldOut
          ? '<span class="chip hot">已抽空</span>'
          : `<span class="chip live">余量 ${pool.remaining}</span>`}</span>
      </div>
      <div class="pool-body">
        <div class="pool-title-row">
          <h3>${esc(pool.seriesTitle)}</h3>
          <span class="price"><b>${yuan(pool.priceCents)}</b><small>/抽</small></span>
        </div>
        <div class="pool-series">${esc(pool.code.toUpperCase())}</div>
        <p class="pool-sub">${esc(pool.tagline || '概率全公示，库存真实扣减')}</p>
        <div class="pool-meta">
          <span class="chip">${pool.itemCount} 款卡面</span>
          <span class="chip">${pool.pityLimit} 抽保底</span>
          <span class="chip">${esc(pool.theme === 'anime' ? '动漫' : pool.theme === 'guofeng' ? '国风' : '机甲')}</span>
        </div>
        <div class="pool-stock">
          <div class="row"><span>在售卡款</span><span>${pool.liveCount}/${pool.itemCount}</span></div>
          <div class="bar"><i style="width:${livePct}%"></i></div>
        </div>
        <div class="pool-actions">
          <span class="chip">${soldOut ? '等待补货' : '库存实时同步'}</span>
          <span class="btn sm ghost">查看卡池 →</span>
        </div>
      </div>
    </a>`;
}

function poolGroups(pools) {
  return TIER_ORDER.map((tier) => {
    const list = pools.filter((p) => p.tier === tier);
    if (list.length === 0) return '';
    return `
      <div class="tier-group">
        <div class="tier-label">
          <h3>${TIER_LABEL[tier] || '进阶'}卡池</h3>
          <span class="line"></span>
          <span class="count">${list.length} 个</span>
        </div>
        <div class="pool-grid">${list.map(poolCard).join('')}</div>
      </div>`;
  }).join('');
}

async function renderHome() {
  view.innerHTML = `<div class="loading-row">
    <div class="skeleton" style="height:360px"></div>
    <div class="skeleton"></div>
    <div class="skeleton"></div>
  </div>`;

  try {
    const [pools, recs, heroes] = await Promise.all([
      api('/api/pools'),
      api('/api/pools/recommended'),
      api('/api/heroes'),
    ]);
    state.pools = pools;
    state.recs = recs;
    state.heroes = heroes;

    if (pools.length === 0) {
      view.innerHTML = `<div class="empty-state"><div class="glyph">匣</div><p>还没有开放的卡池，请稍后再来。</p></div>`;
      return;
    }

    const featured = recs[0] || pools[0];
    const poolDetail = pools.find((p) => p.id === featured.id) || featured;
    const featuredHeroes = heroes
      .filter((h) => h.seriesId === poolDetail.seriesId)
      .sort((a, b) => RARITIES.indexOf(a.rarity) - RARITIES.indexOf(b.rarity));
    const fan = (featuredHeroes.length ? featuredHeroes : heroes).slice(0, 3);
    const progress = featured.progress;

    const recHTML = recs.map((p, i) => `
      <a class="rec-card" href="#/pool/${p.id}" style="--accent:${accentOf(p)}">
        <div class="rec-top">
          <span class="rec-rank">REC ${String(i + 1).padStart(2, '0')}</span>
          <span class="chip">${esc(p.tierName)}池</span>
        </div>
        <span class="rec-series">${esc(p.seriesTitle)} · ${esc(p.code.toUpperCase())}</span>
        <h3>${esc(p.tagline || '概率全公示')}</h3>
        <p class="rec-reason">${esc(p.reason)}</p>
        <div class="rec-foot">
          <span class="price"><b>${yuan(p.priceCents)}</b><small>/抽</small></span>
          <span class="mini">${p.remaining > 0 ? `余量 ${p.remaining}` : '已抽空'}</span>
        </div>
      </a>`).join('');

    view.innerHTML = `
      <section class="hero">
        <div class="hero-copy">
          <div class="hero-kicker">
            <span class="chip live">正在热抽</span>
            <span class="chip">${esc(poolDetail.tierName)}池 · ${yuan(poolDetail.priceCents)}/抽</span>
            <span class="chip">${poolDetail.pityLimit} 抽保底 SR+</span>
          </div>
          <h1>拆开你的<br><em>${esc(poolDetail.seriesTitle)}</em></h1>
          <p>${esc(poolDetail.tagline || '概率全公示，库存真实扣减，每一抽结果可复算。')}</p>
          ${state.token && progress ? `
            <div class="hero-progress">
              <div class="row"><span>本系列已收集 ${progress.owned}/${progress.total}</span><span>${progress.pct}%</span></div>
              <div class="bar"><i style="width:${Math.max(progress.pct, 2)}%"></i></div>
            </div>` : `
            <div class="hero-progress">
              <div class="row"><span>在售卡款 ${poolDetail.liveCount}/${poolDetail.itemCount}</span><span>余量 ${poolDetail.remaining}</span></div>
              <div class="bar"><i style="width:${poolDetail.itemCount ? Math.round((poolDetail.liveCount / poolDetail.itemCount) * 100) : 0}%"></i></div>
            </div>`}
          <div class="hero-actions">
            <a class="btn primary lg" href="#/pool/${poolDetail.id}">进入卡池</a>
            <a class="btn ghost lg" href="#/gallery">我的图鉴</a>
          </div>
        </div>
        <div class="hero-showcase">
          <div class="showcase-plate">
            <img src="/art/series/${poolDetail.seriesId}" alt="${esc(poolDetail.seriesTitle)}系列封面">
            <div class="showcase-caption">
              <b>${esc(poolDetail.seriesTitle)}</b>
              <small>${esc(poolDetail.code.toUpperCase())}</small>
            </div>
          </div>
          <div class="hero-fan">
            ${fan.map((h) => `<img src="${h.imageUrl}" alt="${esc(h.name)}" draggable="false">`).join('')}
          </div>
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <div class="section-title">
            <h2>为你推荐</h2>
            <span>${state.token ? '根据你的收藏与抽取偏好计算' : '登录后解锁个性化推荐'}</span>
          </div>
          ${state.token ? '' : '<a class="btn sm ghost" href="#/auth">登录</a>'}
        </div>
        <div class="rec-rail">${recHTML}</div>
      </section>

      <section class="section">
        <div class="section-head">
          <div class="section-title">
            <h2>分级卡池</h2>
            <span>入门 / 进阶 / 典藏 / 限定 · 概率与余量实时公示</span>
          </div>
        </div>
        ${poolGroups(pools)}
      </section>`;
  } catch (err) {
    view.innerHTML = `<div class="empty-state"><div class="glyph">!</div><p>${esc(err.message)}</p><button class="btn ghost" onclick="location.reload()">重新加载</button></div>`;
  }
}

/* ---------------- 卡池详情 ---------------- */

function probRows(items) {
  const groups = RARITIES
    .map((rarity) => {
      const list = items.filter((i) => i.rarity === rarity);
      if (list.length === 0) return null;
      return {
        rarity,
        count: list.length,
        pctConfigured: list.reduce((s, i) => s + i.pctConfigured, 0),
        pctLive: list.reduce((s, i) => s + i.pctLive, 0),
        stock: list.reduce((s, i) => s + i.stock, 0),
      };
    })
    .filter(Boolean);
  return groups;
}

async function renderPool(poolId) {
  view.innerHTML = `<div class="loading-row"><div class="skeleton" style="height:240px"></div><div class="skeleton" style="height:320px"></div></div>`;
  try {
    const data = await api(`/api/pools/${poolId}`);
    const { pool, meta, items, totalStock } = data;
    const series = data.series || {};
    const accent = meta.accent || THEME_ACCENT[series.theme] || '#ff5ea8';
    const groups = probRows(items);
    const sortedItems = items.slice().sort((a, b) => RARITIES.indexOf(a.rarity) - RARITIES.indexOf(b.rarity));
    const soldOut = totalStock <= 0 || data.soldOut;
    const canTen = totalStock >= 10;
    const pity = data.pity;
    const owned = series.owned || 0;

    const pityHTML = pity ? `
      <div class="pity-block">
        <div class="pity-head">
          <b>保底进度</b>
          <span>${pity.sinceSr} / ${pity.limit}</span>
        </div>
        <div class="pity-bar" style="--p:${Math.min(100, (pity.sinceSr / pity.limit) * 100)}%"><i></i></div>
        <p class="pity-note">连续 ${pity.limit} 抽未出 SR+ 时，下一抽必出 SR+。当前还差 <b style="color:var(--gold)">${pity.remain}</b> 抽触发保底。</p>
      </div>` : '';

    const drawHTML = state.token ? `
      ${soldOut ? '<div class="sold-out">本卡池已抽空，等待补货</div>' : `
        <div class="draw-buttons">
          <button class="draw-btn main" data-times="1" ${soldOut ? 'disabled' : ''}>
            <span class="label">单抽<small>立即拆开 1 个盲盒</small></span>
            <span class="cost">${yuan(meta.priceCents)}</span>
          </button>
          <button class="draw-btn" data-times="10" ${canTen ? '' : 'disabled'}>
            <span class="label">十连<small>一次拆开 10 个 · 整笔原子扣减</small></span>
            <span class="cost">${yuan(meta.priceCents * 10)}</span>
          </button>
        </div>
        <p class="pity-note">十连为“全成或全不成”：若卡池余量不足，整笔回滚，不会出现扣了钱只给部分卡。</p>`}
    ` : `
      <div class="login-hint">
        <span>登录后即可抽取，并保存你的图鉴与保底进度</span>
        <a class="btn sm primary" href="#/auth">去登录</a>
      </div>`;

    view.innerHTML = `
      <div class="pool-detail">
        <a class="back-link" href="#/home">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          返回卡池大厅
        </a>

        <section class="pool-hero" style="--accent:${accent}">
          <div class="bg" style="background-image:url('/art/series/${series.id || meta.seriesId}')"></div>
          <div class="veil"></div>
          <div class="body">
            <div class="chips">
              <span class="chip" style="color:${accent};border-color:${accent}55">${esc(meta.tierName)}池</span>
              <span class="chip">${esc(meta.code.toUpperCase())}</span>
              <span class="chip">${yuan(meta.priceCents)} / 抽</span>
              <span class="chip">${meta.pityLimit} 抽保底 SR+</span>
            </div>
            <h1>${esc(series.title || meta.seriesTitle)}</h1>
            <p class="sub">${esc(meta.tagline || '概率全公示，库存真实扣减')}</p>
            ${state.token ? `<div class="chips"><span class="chip live">本系列已收集 ${owned} / ${items.length} 张</span><span class="chip">剩余可抽 ${totalStock}</span></div>` : `<div class="chips"><span class="chip live">剩余可抽 ${totalStock}</span></div>`}
          </div>
        </section>

        <div class="pool-layout">
          <aside class="panel draw-panel">
            ${pityHTML}
            ${drawHTML}
          </aside>

          <section class="panel disclosure">
            <div class="disclosure-head">
              <div>
                <h2>概率公示</h2>
                <p>“综合概率”为配置权重占比，“实时概率”按当前剩余库存折算。概率表常驻展示，不可折叠。</p>
              </div>
              <span class="seal">已公示</span>
            </div>

            <table class="prob-table">
              <thead>
                <tr><th>稀有度</th><th>卡款</th><th>综合概率</th><th>实时概率</th><th>在库</th></tr>
              </thead>
              <tbody>
                ${groups.map((g) => `
                  <tr class="r-${g.rarity}">
                    <td><span class="rarity-cell"><i class="dot"></i><span class="rarity-tag">${g.rarity}</span></span></td>
                    <td class="num">${g.count} 款</td>
                    <td class="num">${g.pctConfigured}%</td>
                    <td class="num live">${g.pctLive}%</td>
                    <td class="num ${g.stock === 0 ? 'stock-low' : ''}">${g.stock}</td>
                  </tr>`).join('')}
              </tbody>
            </table>

            <div class="panel-title" style="margin-top:8px">
              <h2>卡面清单</h2>
              <span class="hint">共 ${items.length} 款 · 余量实时同步</span>
            </div>
            <div class="item-list">
              ${sortedItems.map((it) => `
                <div class="item-row r-${it.rarity}">
                  <img src="/art/heroes/${it.heroId}" alt="${esc(it.name)}" loading="lazy">
                  <div class="name">${esc(it.name)}<small>${esc(it.code)}</small></div>
                  <span class="rarity-tag">${it.rarity}</span>
                  <span class="pct">${it.pctLive}%</span>
                  <span class="stock">余 ${it.stock}</span>
                </div>`).join('')}
            </div>
          </section>
        </div>
      </div>`;

    $$('.draw-btn', view).forEach((btn) => {
      btn.addEventListener('click', () => doDraw(Number(poolId), Number(btn.dataset.times), btn));
    });
  } catch (err) {
    view.innerHTML = `<div class="empty-state"><div class="glyph">!</div><p>${esc(err.message)}</p><a class="btn ghost" href="#/home">返回卡池大厅</a></div>`;
  }
}

/* ---------------- 抽卡与开箱动画 ---------------- */

async function doDraw(poolId, times, trigger) {
  if (!state.token) { location.hash = '#/auth'; return; }
  const btns = $$('.draw-btn', view);
  btns.forEach((b) => { b.disabled = true; });
  const originalHTML = trigger ? trigger.innerHTML : '';
  if (trigger) trigger.innerHTML = '<span class="label">拆盒中…<small>正在扣减库存并写入审计</small></span>';

  try {
    const idem = (crypto.randomUUID && crypto.randomUUID()) || `${Date.now()}-${Math.random()}`;
    let cards;
    if (times === 1) {
      const one = await api('/api/draw', {
        method: 'POST',
        body: { poolId },
        headers: { 'Idempotency-Key': idem },
      });
      cards = [one];
    } else {
      cards = await api('/api/draw/batch', {
        method: 'POST',
        body: { poolId, times },
        headers: { 'Idempotency-Key': idem },
      });
    }
    playDraw(cards);
  } catch (err) {
    toast(err.message, 'error');
    btns.forEach((b) => { b.disabled = false; });
    if (trigger) trigger.innerHTML = originalHTML;
  }
}

function flipCardHTML(card, index) {
  const hero = card.hero;
  return `
    <div class="flip r-${card.rarity}" data-index="${index}">
      <div class="flip-inner">
        <div class="flip-face flip-back"><div class="emblem">匣</div></div>
        <div class="flip-face flip-front">
          <img src="${hero.imageUrl}" alt="${esc(hero.name)}" draggable="false">
          <div class="front-glow"></div>
          <div class="flip-caption">
            <b>${esc(hero.name)}</b>
            <span class="rarity-tag">${card.rarity}</span>
          </div>
        </div>
      </div>
    </div>`;
}

function spawnBurst(flipEl, rarity) {
  const count = rarity === 'SSR' ? 34 : rarity === 'SR' ? 20 : rarity === 'R' ? 12 : 7;
  const colors = rarity === 'SSR'
    ? ['#c9a253', '#f0dfae', '#b8412c', '#fffdf8']
    : rarity === 'SR'
      ? ['#8f7bc0', '#d8cdea', '#b8412c']
      : rarity === 'R'
        ? ['#7d9cb4', '#d5e3ec']
        : ['#fffdf8', '#b8afa2'];
  const burst = document.createElement('div');
  burst.className = 'burst';
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
    const dist = 70 + Math.random() * (rarity === 'SSR' ? 200 : 120);
    const dot = document.createElement('i');
    dot.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    dot.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
    dot.style.setProperty('--c', colors[i % colors.length]);
    dot.style.setProperty('--size', `${3 + Math.random() * 5}px`);
    dot.style.setProperty('--d', `${Math.random() * 0.15}s`);
    burst.appendChild(dot);
  }
  flipEl.appendChild(burst);
  setTimeout(() => burst.remove(), 1600);
}

function clearStageTimers() {
  state.stageTimers.forEach((t) => clearTimeout(t));
  state.stageTimers = [];
}

function playDraw(cards) {
  const stage = $('#draw-stage');
  const inner = $('#stage-inner');
  const skipBtn = $('#stage-skip');
  const closeBtn = $('#stage-close');
  const summary = $('#stage-summary');
  clearStageTimers();

  const hasSSR = cards.some((c) => c.rarity === 'SSR');
  const hasSR = cards.some((c) => c.rarity === 'SR');

  stage.classList.remove('hidden');
  stage.classList.toggle('legendary', hasSSR);
  document.body.classList.add('stage-open');
  skipBtn.classList.remove('hidden');
  skipBtn.disabled = false;
  closeBtn.classList.add('hidden');
  summary.classList.add('hidden');
  summary.innerHTML = '';

  const oldTitle = $('.stage-title', stage);
  if (oldTitle) oldTitle.remove();
  const title = document.createElement('p');
  title.className = 'stage-title';
  title.innerHTML = '拆盒中<em>…</em>';
  stage.insertBefore(title, inner);

  const isBatch = cards.length > 1;
  inner.innerHTML = isBatch
    ? `<div class="draw-grid">${cards.map(flipCardHTML).join('')}</div>`
    : `<div class="draw-stack">${flipCardHTML(cards[0], 0)}</div>`;

  const flips = $$('.flip', inner);
  let revealed = 0;
  const total = flips.length;

  const finish = () => {
    revealed = total;
    clearStageTimers();
    skipBtn.classList.add('hidden');
    closeBtn.classList.remove('hidden');
    const counts = cards.reduce((acc, c) => {
      acc[c.rarity] = (acc[c.rarity] || 0) + 1;
      return acc;
    }, {});
    summary.innerHTML = RARITIES.filter((r) => counts[r]).map((r) => `
      <span class="sum-chip r-${r}">${r}<b>×${counts[r]}</b></span>`).join('');
    summary.classList.remove('hidden');
    title.innerHTML = hasSSR
      ? 'SSR <em>降临</em>'
      : hasSR
        ? 'SR <em>出现了</em>'
        : '开箱<em>完成</em>';
  };

  const revealOne = (el, index) => {
    if (el.classList.contains('flipped')) return;
    const card = cards[index];
    el.classList.add('flipped');
    state.stageTimers.push(setTimeout(() => {
      el.classList.add('revealed');
      spawnBurst(el, card.rarity);
      if (card.rarity === 'SSR') {
        const flash = document.createElement('div');
        flash.className = 'ssr-flash';
        document.body.appendChild(flash);
        setTimeout(() => flash.remove(), 1200);
      }
      revealed += 1;
      if (revealed >= total) {
        state.stageTimers.push(setTimeout(finish, 700));
      }
    }, 640));
  };

  const startDelay = isBatch ? 420 : 520;
  flips.forEach((el, i) => {
    state.stageTimers.push(setTimeout(() => revealOne(el, i), startDelay + i * (isBatch ? 170 : 0)));
  });

  skipBtn.onclick = () => {
    clearStageTimers();
    flips.forEach((el) => { el.classList.add('flipped', 'revealed'); });
    revealed = total;
    finish();
  };

  closeBtn.onclick = () => {
    closeStage();
    const route = currentRoute();
    if (route.name === 'pool') renderPool(route.id);
    refreshMe();
  };

  function onKey(e) {
    if (e.key === 'Escape') {
      document.removeEventListener('keydown', onKey);
      if (!closeBtn.classList.contains('hidden')) closeBtn.click();
    }
  }
  document.addEventListener('keydown', onKey, { once: true });
}

function closeStage() {
  const stage = $('#draw-stage');
  stage.classList.add('hidden');
  stage.classList.remove('legendary');
  document.body.classList.remove('stage-open');
  $('#stage-inner').innerHTML = '';
  const title = $('.stage-title', stage);
  if (title) title.remove();
  clearStageTimers();
}

/* ---------------- 图鉴 ---------------- */

function progressRing(pct) {
  const deg = Math.min(100, pct) * 3.6;
  return `background:conic-gradient(var(--brand) ${deg}deg, rgba(28,25,23,0.08) 0)`;
}

function cardItem(hero) {
  return `
    <button class="card-item r-${hero.rarity} ${hero.owned ? '' : 'locked'}" data-hero="${hero.id}" type="button" aria-label="${esc(hero.name)}">
      <img src="${hero.imageUrl}" alt="${esc(hero.name)}" loading="lazy">
      ${hero.owned ? `<span class="owned-count">×${hero.count}</span>` : '<span class="locked-mark">?</span>'}
      ${hero.owned ? `<span class="card-caption"><b>${esc(hero.name)}</b><span class="rarity-tag">${hero.rarity}</span></span>` : ''}
    </button>`;
}

function filteredHeroes() {
  const f = state.galleryFilter;
  return state.heroes.filter((h) => {
    if (f.series !== 'all' && String(h.seriesId) !== String(f.series)) return false;
    if (f.rarity !== 'all' && h.rarity !== f.rarity) return false;
    if (f.lockedOnly && h.owned) return false;
    return true;
  });
}

function renderGalleryGrid() {
  const grid = $('#gallery-grid');
  if (!grid) return;
  const list = filteredHeroes();
  if (list.length === 0) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><div class="glyph">空</div><p>当前筛选条件下没有卡牌</p></div>`;
    return;
  }
  grid.innerHTML = list.map(cardItem).join('');
  $$('.card-item', grid).forEach((el) => {
    el.addEventListener('click', () => {
      const hero = state.heroes.find((h) => String(h.id) === el.dataset.hero);
      if (hero) openCardModal(hero);
    });
  });
}

function galleryFiltersHTML() {
  const f = state.galleryFilter;
  const seriesChips = [
    `<button class="filter-chip ${f.series === 'all' ? 'active' : ''}" data-series="all">全部系列</button>`,
    ...state.series.map((s) => `<button class="filter-chip ${String(f.series) === String(s.id) ? 'active' : ''}" data-series="${s.id}">${esc(s.title)} · ${s.pct}%</button>`),
  ].join('');
  const rarityChips = [
    `<button class="filter-chip ${f.rarity === 'all' ? 'active' : ''}" data-rarity="all">全部稀有度</button>`,
    ...RARITIES.map((r) => `<button class="filter-chip ${f.rarity === r ? 'active' : ''}" data-rarity="${r}">${r}</button>`),
  ].join('');

  return `
    <div class="filters">
      <div class="filter-row"><span class="label">系列</span>${seriesChips}</div>
      <div class="filter-row">
        <span class="label">稀有度</span>${rarityChips}
        <label class="toggle" style="margin-left:auto">
          <input type="checkbox" id="locked-only" ${f.lockedOnly ? 'checked' : ''}>
          <span class="track"></span>
          仅看未收集
        </label>
      </div>
    </div>`;
}

function bindGalleryFilters() {
  $$('.filter-chip[data-series]', view).forEach((btn) => {
    btn.addEventListener('click', () => {
      state.galleryFilter.series = btn.dataset.series;
      refreshGalleryFilters();
    });
  });
  $$('.filter-chip[data-rarity]', view).forEach((btn) => {
    btn.addEventListener('click', () => {
      state.galleryFilter.rarity = btn.dataset.rarity;
      refreshGalleryFilters();
    });
  });
  const locked = $('#locked-only');
  if (locked) {
    locked.addEventListener('change', () => {
      state.galleryFilter.lockedOnly = locked.checked;
      renderGalleryGrid();
    });
  }
}

function refreshGalleryFilters() {
  const holder = $('#gallery-filters');
  if (!holder) return;
  holder.innerHTML = galleryFiltersHTML();
  bindGalleryFilters();
  renderGalleryGrid();
}

async function renderGallery(presetSeries) {
  if (presetSeries) state.galleryFilter.series = String(presetSeries);
  view.innerHTML = `<div class="loading-row"><div class="skeleton" style="height:160px"></div><div class="skeleton"></div></div>`;
  try {
    const [heroes, progress, series, pools] = await Promise.all([
      api('/api/heroes'),
      api('/api/me/progress'),
      api('/api/series'),
      api('/api/pools'),
    ]);
    state.heroes = heroes;
    state.progress = progress;
    state.series = series;
    state.pools = pools;

    const rarityBars = progress.byRarity.map((r) => `
      <div class="rarity-bar r-${r.rarity}">
        <div class="top"><span><b>${r.rarity}</b></span><span>${r.owned}/${r.total}</span></div>
        <div class="track"><i style="width:${r.total ? (r.owned / r.total) * 100 : 0}%"></i></div>
      </div>`).join('');

    view.innerHTML = `
      <section class="gallery-head">
        <div class="ring" style="${progressRing(progress.pct)}">
          <div class="inner"><b>${progress.pct}%</b><small>已收集</small></div>
        </div>
        <div class="gallery-stats">
          <h1>我的图鉴</h1>
          <p>已收集 <b style="color:var(--text)">${progress.owned}</b> / ${progress.total} 款卡面 · 重复卡 ${progress.duplicates} 张</p>
          <div class="rarity-bars">${rarityBars}</div>
        </div>
      </section>
      <div id="gallery-filters"></div>
      <div class="card-grid" id="gallery-grid"></div>`;

    refreshGalleryFilters();
  } catch (err) {
    view.innerHTML = `<div class="empty-state"><div class="glyph">!</div><p>${esc(err.message)}</p></div>`;
  }
}

function openCardModal(hero) {
  const modal = $('#modal');
  const card = $('#modal-card');
  const series = state.series.find((s) => String(s.id) === String(hero.seriesId));
  const pool = state.pools.find((p) => String(p.seriesId) === String(hero.seriesId));
  card.className = `modal-card r-${hero.rarity}`;
  card.innerHTML = `
    <button class="modal-close" type="button" aria-label="关闭">×</button>
    <img src="${hero.imageUrl}" alt="${esc(hero.name)}">
    <div class="modal-info">
      <span class="series">${esc(series ? series.title : hero.seriesTitle)} · ${esc(hero.code)}</span>
      <h2>${esc(hero.name)}</h2>
      <div style="display:flex;gap:8px;align-items:center">
        <span class="rarity-tag">${hero.rarity}</span>
        <span class="chip">${esc(hero.title || '')}</span>
      </div>
      <div class="quote">${hero.owned ? `“${esc(hero.quote || '')}”` : '尚未收集 · 抽取对应卡池即可解锁完整卡面与台词。'}</div>
      <div class="modal-facts">
        <div class="fact"><small>持有数量</small><b>${hero.owned ? `×${hero.count}` : '—'}</b></div>
        <div class="fact"><small>首次获得</small><b style="font-size:12px">${hero.firstAt ? fmtTime(hero.firstAt) : '—'}</b></div>
        <div class="fact"><small>所属系列</small><b style="font-size:12px">${esc(hero.seriesTitle)}</b></div>
        <div class="fact"><small>卡面编号</small><b style="font-size:12px">${esc(hero.code)}</b></div>
      </div>
      ${hero.owned ? '' : `<a class="btn primary block" href="#/pool/${pool ? pool.id : 1}" data-close-modal style="margin-top:auto">去抽「${esc(hero.seriesTitle)}」卡池</a>`}
    </div>`;
  modal.classList.remove('hidden');
  document.body.classList.add('stage-open');
  $('.modal-close', card).addEventListener('click', closeModal);
  $('.modal-backdrop', modal).onclick = closeModal;
  const cta = $('[data-close-modal]', card);
  if (cta) cta.addEventListener('click', closeModal);
}

function closeModal() {
  $('#modal').classList.add('hidden');
  if ($('#draw-stage').classList.contains('hidden')) document.body.classList.remove('stage-open');
}

/* ---------------- 抽卡记录 ---------------- */

function historyRow(item) {
  return `
    <div class="history-row">
      <img src="${item.imageUrl}" alt="${esc(item.name)}" loading="lazy">
      <div class="history-main">
        <div class="title">${esc(item.name)}<span class="rarity-tag r-${item.rarity}">${item.rarity}</span>${item.pityApplied ? '<span class="chip hot">保底</span>' : ''}</div>
        <div class="meta">${esc(item.seriesTitle)} · ${esc(item.poolCode.toUpperCase())} · ${esc(item.code)}</div>
      </div>
      <div class="history-side"><span class="chip">${yuan(item.costCents)}</span></div>
      <div class="history-time">${fmtTime(item.createdAt)}</div>
    </div>`;
}

async function renderHistory() {
  view.innerHTML = `<div class="loading-row"><div class="skeleton"></div><div class="skeleton"></div></div>`;
  try {
    const data = await api('/api/me/draws?limit=20');
    state.history = { items: data.items, cursor: data.nextCursor, loading: false, loaded: true };
    view.innerHTML = `
      <section class="section" style="margin-top:22px">
        <div class="section-head">
          <div class="section-title"><h2>抽卡记录</h2><span>每一抽都有审计记录，可在后台复算</span></div>
          <span class="chip">${data.items.length} 条</span>
        </div>
        <div class="history-list" id="history-list">
          ${data.items.length ? data.items.map(historyRow).join('') : emptyHistoryHTML()}
        </div>
        ${data.nextCursor ? '<div style="text-align:center;margin-top:22px"><button class="btn ghost" id="load-more">加载更多</button></div>' : ''}
      </section>`;
    const more = $('#load-more');
    if (more) more.addEventListener('click', loadMoreHistory);
  } catch (err) {
    view.innerHTML = `<div class="empty-state"><div class="glyph">!</div><p>${esc(err.message)}</p></div>`;
  }
}

function emptyHistoryHTML() {
  return `<div class="history-empty"><div class="glyph">匣</div><p>还没有抽卡记录，去卡池大厅拆一盒吧。</p><a class="btn primary sm" href="#/home">去抽卡</a></div>`;
}

async function loadMoreHistory() {
  const h = state.history;
  if (h.loading || !h.cursor) return;
  h.loading = true;
  const btn = $('#load-more');
  if (btn) { btn.disabled = true; btn.textContent = '加载中…'; }
  try {
    const data = await api(`/api/me/draws?limit=20&cursor=${h.cursor}`);
    h.items = h.items.concat(data.items);
    h.cursor = data.nextCursor;
    $('#history-list').insertAdjacentHTML('beforeend', data.items.map(historyRow).join(''));
    if (!h.cursor && btn) btn.parentElement.remove();
    if (btn) { btn.disabled = false; btn.textContent = '加载更多'; }
  } catch (err) {
    toast(err.message, 'error');
    if (btn) { btn.disabled = false; btn.textContent = '加载更多'; }
  } finally {
    h.loading = false;
  }
}

/* ---------------- 登录 / 注册 ---------------- */

let authMode = 'login';
let captchaInfo = null;

async function fetchCaptcha() {
  try {
    captchaInfo = await api('/api/auth/captcha', { auth: false });
    const q = $('#captcha-q');
    if (q) q.textContent = captchaInfo.question;
  } catch (err) {
    toast(err.message, 'error');
  }
}

function authFormHTML() {
  if (authMode === 'login') {
    return `
      <form class="auth-form" id="auth-form">
        <div class="field">
          <label for="login-phone">手机号</label>
          <input id="login-phone" name="phone" inputmode="numeric" autocomplete="username" placeholder="请输入 11 位手机号" maxlength="11">
        </div>
        <div class="field">
          <label for="login-password">密码</label>
          <input id="login-password" name="password" type="password" autocomplete="current-password" placeholder="请输入密码">
        </div>
        <div class="auth-error" id="auth-error"></div>
        <button class="btn primary block lg" type="submit" id="auth-submit">登录</button>
        <p class="auth-note">演示账号：<code>13800000000</code> / <code>blindbox2024</code></p>
      </form>`;
  }
  return `
    <form class="auth-form" id="auth-form">
      <div class="field">
        <label for="reg-phone">手机号</label>
        <input id="reg-phone" name="phone" inputmode="numeric" autocomplete="username" placeholder="用于登录，11 位手机号" maxlength="11">
      </div>
      <div class="field">
        <label for="reg-nickname">昵称</label>
        <input id="reg-nickname" name="nickname" autocomplete="nickname" placeholder="2-12 个字符" maxlength="12">
      </div>
      <div class="field">
        <label for="reg-password">密码</label>
        <input id="reg-password" name="password" type="password" autocomplete="new-password" placeholder="6-32 位">
      </div>
      <div class="field">
        <label for="reg-captcha">验证码</label>
        <div class="captcha-box">
          <span class="captcha-q" id="captcha-q">加载中…</span>
          <input id="reg-captcha" name="captchaAnswer" inputmode="numeric" placeholder="答案">
          <button class="captcha-refresh" type="button" id="captcha-refresh">换一题</button>
        </div>
      </div>
      <div class="auth-error" id="auth-error"></div>
      <button class="btn primary block lg" type="submit" id="auth-submit">注册并登录</button>
      <p class="auth-note">注册即表示同意概率公示与抽卡规则；未满 18 岁请在监护人陪同下使用。</p>
    </form>`;
}

function renderAuth() {
  if (state.token) { location.hash = '#/home'; return; }
  view.innerHTML = `
    <div class="auth-wrap">
      <section class="auth-art">
        <div>
          <div class="hero-kicker" style="margin-bottom:18px">
            <span class="chip live">多系列收集</span>
            <span class="chip">动漫 · 国风 · 机甲</span>
          </div>
          <h1>把喜欢的世界<br>装进<em>同一只匣子</em></h1>
          <p>分级卡池、保底机制、实时概率公示与可复算审计。每一次拆盒，都值得被认真对待。</p>
        </div>
        <div class="auth-features">
          <div class="auth-feature"><span class="dot"></span><span>单抽 / 十连 / 保底触发，全部走同一套加权抽样内核</span></div>
          <div class="auth-feature"><span class="dot"></span><span>图鉴进度按系列与稀有度实时追踪，重复卡自动累计</span></div>
          <div class="auth-feature"><span class="dot"></span><span>根据你的收藏与抽取偏好，个性化推荐下一只卡池</span></div>
        </div>
        <div class="auth-deck">
          <img src="/art/heroes/10" alt="" draggable="false">
          <img src="/art/heroes/30" alt="" draggable="false">
          <img src="/art/heroes/50" alt="" draggable="false">
          <img src="/art/heroes/20" alt="" draggable="false">
        </div>
      </section>
      <section class="auth-panel">
        <div class="auth-tabs">
          <button type="button" data-mode="login" class="${authMode === 'login' ? 'active' : ''}">登录</button>
          <button type="button" data-mode="register" class="${authMode === 'register' ? 'active' : ''}">注册</button>
        </div>
        <div id="auth-form-holder">${authFormHTML()}</div>
      </section>
    </div>`;

  $$('.auth-tabs button', view).forEach((btn) => {
    btn.addEventListener('click', () => {
      authMode = btn.dataset.mode;
      $$('.auth-tabs button', view).forEach((b) => b.classList.toggle('active', b === btn));
      $('#auth-form-holder').innerHTML = authFormHTML();
      bindAuthForm();
      if (authMode === 'register') fetchCaptcha();
    });
  });

  bindAuthForm();
  if (authMode === 'register') fetchCaptcha();
}

function bindAuthForm() {
  const form = $('#auth-form');
  if (!form) return;
  const refresh = $('#captcha-refresh');
  if (refresh) refresh.addEventListener('click', fetchCaptcha);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('#auth-error');
    const submit = $('#auth-submit');
    errBox.textContent = '';
    const data = Object.fromEntries(new FormData(form).entries());
    submit.disabled = true;
    const label = submit.textContent;
    submit.textContent = '处理中…';

    try {
      if (authMode === 'login') {
        const res = await api('/api/auth/login', {
          method: 'POST', auth: false,
          body: { phone: data.phone, password: data.password },
        });
        state.token = res.token;
        localStorage.setItem(TOKEN_KEY, res.token);
        await refreshMe();
        toast(`欢迎回来，${res.user.nickname}`, 'success');
        location.hash = '#/home';
      } else {
        const res = await api('/api/auth/register', {
          method: 'POST', auth: false,
          body: {
            phone: data.phone,
            password: data.password,
            nickname: data.nickname,
            captchaId: captchaInfo ? captchaInfo.captchaId : '',
            captchaAnswer: data.captchaAnswer,
          },
        });
        state.token = res.token;
        localStorage.setItem(TOKEN_KEY, res.token);
        await refreshMe();
        toast(`注册成功，欢迎 ${res.user.nickname}`, 'success');
        location.hash = '#/home';
      }
    } catch (err) {
      errBox.textContent = err.message;
      if (authMode === 'register') fetchCaptcha();
      submit.disabled = false;
      submit.textContent = label;
    }
  });
}

/* ---------------- 路由 ---------------- */

function setActiveNav(name) {
  $$('.nav a').forEach((a) => {
    a.classList.toggle('active', a.dataset.nav === name || (name === 'pool' && a.dataset.nav === 'home'));
  });
}

function route() {
  if (!$('#draw-stage').classList.contains('hidden')) closeStage();
  closeModal();
  const r = currentRoute();
  setActiveNav(r.name);

  if ((r.name === 'gallery' || r.name === 'history') && !state.token) {
    authMode = 'login';
    location.hash = '#/auth';
    return;
  }
  if (r.name === 'auth') return renderAuth();
  if (r.name === 'gallery') {
    state.galleryFilter = { series: r.id || 'all', rarity: 'all', lockedOnly: false };
    return renderGallery(r.id);
  }
  if (r.name === 'history') return renderHistory();
  if (r.name === 'pool' && r.id) return renderPool(r.id);
  return renderHome();
}

/* ---------------- 启动 ---------------- */

function buildParticles() {
  const wrap = $('#particles');
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 46; i += 1) {
    const s = document.createElement('span');
    s.style.left = `${Math.random() * 100}%`;
    s.style.top = `${10 + Math.random() * 90}%`;
    s.style.setProperty('--dur', `${5 + Math.random() * 9}s`);
    s.style.setProperty('--delay', `${Math.random() * 9}s`);
    s.style.opacity = '0';
    frag.appendChild(s);
  }
  wrap.appendChild(frag);
}

async function init() {
  buildParticles();
  if (state.token) {
    try {
      state.user = await api('/api/me');
    } catch (_) {
      clearAuth();
    }
  }
  renderUserArea();
  window.addEventListener('hashchange', route);
  if (!location.hash) location.hash = '#/home';
  route();
}

init();
