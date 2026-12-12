'use strict';
/**
 * 程序化卡面美术：不依赖外网图片，服务端按 卡面/系列 实时生成 SVG。
 * 同一张卡每次生成结果一致（以卡面编号做随机种子），可直接被 <img> 引用。
 */

const THEME = {
  anime: {
    bg: ['#150c2e', '#301650', '#120a26'],
    ink: '#f6f2ff',
    sub: '#b9a6e6',
    accent: '#ff5ea8',
    accent2: '#59e6ff',
    silhouette: '#0b0618',
  },
  guofeng: {
    bg: ['#171208', '#2f2416', '#120e07'],
    ink: '#f7ecd6',
    sub: '#c8b08a',
    accent: '#d9b26a',
    accent2: '#a6423a',
    silhouette: '#0d0a06',
  },
  mecha: {
    bg: ['#040b12', '#0c2434', '#03080e'],
    ink: '#e9fbff',
    sub: '#8fb4c6',
    accent: '#43e8ff',
    accent2: '#8f7bff',
    silhouette: '#020609',
  },
};

const RARITY = {
  N: { color: '#9aa4b2', glow: '#6b7280', label: 'N' },
  R: { color: '#5aa9ff', glow: '#2f7dff', label: 'R' },
  SR: { color: '#b27bff', glow: '#8a3dff', label: 'SR' },
  SSR: { color: '#ffcf6b', glow: '#ff9f1a', label: 'SSR' },
};

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a) {
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const n = (v) => Math.round(v * 10) / 10;

/* ---------------- 背景纹样 ---------------- */

function animeBackdrop(t, rand) {
  const parts = [];
  // 速度线
  for (let i = 0; i < 18; i += 1) {
    const x = n(rand() * 420);
    const y = n(rand() * 588);
    const len = n(60 + rand() * 200);
    const angle = -0.9 + rand() * 0.5;
    const x2 = n(x + Math.cos(angle) * len);
    const y2 = n(y + Math.sin(angle) * len);
    parts.push(`<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${i % 3 === 0 ? t.accent2 : '#ffffff'}" stroke-opacity="${n(0.04 + rand() * 0.12)}" stroke-width="${n(1 + rand() * 2)}"/>`);
  }
  // 半调圆点
  for (let row = 0; row < 9; row += 1) {
    for (let col = 0; col < 7; col += 1) {
      const r = n(1.4 + ((row + col) % 4) * 0.8);
      parts.push(`<circle cx="${n(258 + col * 22)}" cy="${n(48 + row * 22)}" r="${r}" fill="${t.accent}" fill-opacity="${n(0.08 + rand() * 0.1)}"/>`);
    }
  }
  // 斜切色带
  parts.push(`<path d="M-40 470 L460 300 L460 360 L-40 530 Z" fill="${t.accent2}" fill-opacity="0.08"/>`);
  return parts.join('');
}

function guofengBackdrop(t, rand) {
  const parts = [];
  // 远山
  const layers = [
    { y: 470, color: t.accent2, op: 0.1, h: 90 },
    { y: 500, color: t.accent, op: 0.1, h: 70 },
    { y: 532, color: '#000000', op: 0.28, h: 56 },
  ];
  layers.forEach((layer, li) => {
    let d = `M-20 588 L-20 ${layer.y}`;
    const steps = 6;
    for (let i = 0; i <= steps; i += 1) {
      const x = -20 + ((440 + 20) / steps) * i;
      const peak = layer.y - layer.h * (0.4 + rand() * 0.6);
      d += ` Q ${n(x - 34)} ${n(peak)} ${n(x)} ${n(layer.y - rand() * 18)}`;
    }
    d += ` L440 588 Z`;
    parts.push(`<path d="${d}" fill="${layer.color}" fill-opacity="${layer.op + li * 0.03}"/>`);
  });
  // 金乌 / 圆日
  parts.push(`<circle cx="308" cy="150" r="74" fill="${t.accent}" fill-opacity="0.12"/>`);
  parts.push(`<circle cx="308" cy="150" r="74" fill="none" stroke="${t.accent}" stroke-opacity="0.28" stroke-width="1"/>`);
  // 云纹
  for (let i = 0; i < 5; i += 1) {
    const x = n(20 + rand() * 360);
    const y = n(90 + rand() * 280);
    const w = n(40 + rand() * 50);
    parts.push(`<path d="M${x} ${y} q ${n(w / 2)} -14 ${w} 0 q ${n(w / 2)} 14 ${w} 0" fill="none" stroke="${t.accent}" stroke-opacity="0.18" stroke-width="1.2"/>`);
  }
  // 宣纸颗粒
  for (let i = 0; i < 130; i += 1) {
    parts.push(`<circle cx="${n(rand() * 420)}" cy="${n(rand() * 588)}" r="${n(0.4 + rand() * 0.9)}" fill="#ffffff" fill-opacity="${n(0.02 + rand() * 0.05)}"/>`);
  }
  return parts.join('');
}

function mechaBackdrop(t, rand) {
  const parts = [];
  const horizon = 330;
  // 透视网格
  parts.push(`<line x1="0" y1="${horizon}" x2="420" y2="${horizon}" stroke="${t.accent2}" stroke-opacity="0.25" stroke-width="1"/>`);
  for (let i = 0; i <= 12; i += 1) {
    const x = (420 / 12) * i;
    parts.push(`<line x1="${n(x)}" y1="${horizon}" x2="${n(210 + (x - 210) * 2.6)}" y2="588" stroke="${t.accent2}" stroke-opacity="0.12"/>`);
  }
  for (let i = 1; i <= 8; i += 1) {
    const y = horizon + Math.pow(i / 8, 1.9) * 258;
    parts.push(`<line x1="0" y1="${n(y)}" x2="420" y2="${n(y)}" stroke="${t.accent2}" stroke-opacity="${n(0.05 + i * 0.015)}"/>`);
  }
  // 六边形
  for (let i = 0; i < 4; i += 1) {
    const x = n(40 + rand() * 340);
    const y = n(70 + rand() * 220);
    const r = n(16 + rand() * 26);
    const pts = Array.from({ length: 6 }, (_, k) => {
      const a = (Math.PI / 3) * k - Math.PI / 6;
      return `${n(x + r * Math.cos(a))},${n(y + r * Math.sin(a))}`;
    }).join(' ');
    parts.push(`<polygon points="${pts}" fill="none" stroke="${t.accent}" stroke-opacity="${n(0.12 + rand() * 0.12)}"/>`);
  }
  // 扫描线
  for (let y = 0; y < 588; y += 6) {
    parts.push(`<line x1="0" y1="${y}" x2="420" y2="${y}" stroke="#ffffff" stroke-opacity="0.015"/>`);
  }
  return parts.join('');
}

/* ---------------- 主体剪影 ---------------- */

function silhouette(theme, rand, t) {
  const scale = 0.94 + rand() * 0.1;
  const cx = 210;
  const headY = 262;
  const headR = 52 * scale;
  const parts = [];
  const paint = t.silhouette;
  const rim = t.accent;

  // 肩与胸
  parts.push(`<path d="M${cx - 152} 588 L${cx - 128} 424 Q ${cx - 112} 366 ${cx - 54} 344 L${cx + 54} 344 Q ${cx + 112} 366 ${cx + 128} 424 L${cx + 152} 588 Z" fill="${paint}"/>`);
  // 颈部
  parts.push(`<rect x="${cx - 24}" y="${headY + headR - 18}" width="48" height="52" rx="16" fill="${paint}"/>`);
  // 头部
  parts.push(`<circle cx="${cx}" cy="${headY}" r="${headR}" fill="${paint}"/>`);

  if (theme === 'anime') {
    // 发丝
    const hair = [];
    hair.push(`<path d="M${cx - headR - 6} ${headY - 10} Q ${cx - headR} ${headY - headR - 34} ${cx - 8} ${headY - headR - 14} Q ${cx + 30} ${headY - headR - 2} ${cx + headR + 4} ${headY - 12} Q ${cx + 30} ${headY - headR + 14} ${cx - 6} ${headY - headR + 6} Q ${cx - 44} ${headY - headR + 10} ${cx - headR - 6} ${headY - 10} Z" fill="${paint}"/>`);
    // 侧发
    hair.push(`<path d="M${cx - headR - 4} ${headY - 6} Q ${cx - headR - 26} ${headY + 66} ${cx - headR + 4} ${headY + 120} L${cx - headR + 26} ${headY + 104} Q ${cx - headR + 8} ${headY + 52} ${cx - headR + 14} ${headY + 4} Z" fill="${paint}"/>`);
    hair.push(`<path d="M${cx + headR + 4} ${headY - 6} Q ${cx + headR + 26} ${headY + 66} ${cx + headR - 4} ${headY + 120} L${cx + headR - 26} ${headY + 104} Q ${cx + headR - 8} ${headY + 52} ${cx + headR - 14} ${headY + 4} Z" fill="${paint}"/>`);
    parts.push(hair.join(''));
    // 眼睛光
    parts.push(`<rect x="${cx - 30}" y="${headY - 2}" width="18" height="5" rx="2.5" fill="${rim}" fill-opacity="0.9"/>`);
    parts.push(`<rect x="${cx + 12}" y="${headY - 2}" width="18" height="5" rx="2.5" fill="${rim}" fill-opacity="0.9"/>`);
    // 轮廓光
    parts.push(`<path d="M${cx - headR} ${headY - 22} A ${headR} ${headR} 0 0 0 ${cx - 24} ${headY + headR - 4}" fill="none" stroke="${rim}" stroke-opacity="0.75" stroke-width="2.4"/>`);
    parts.push(`<path d="M${cx - 132} 578 Q ${cx - 116} 402 ${cx - 46} 350" fill="none" stroke="${t.accent2}" stroke-opacity="0.6" stroke-width="2"/>`);
  } else if (theme === 'guofeng') {
    // 发髻
    parts.push(`<circle cx="${cx}" cy="${headY - headR - 16}" r="20" fill="${paint}"/>`);
    parts.push(`<rect x="${cx - 4}" y="${headY - headR - 34}" width="8" height="16" rx="4" fill="${t.accent}" fill-opacity="0.85"/>`);
    parts.push(`<circle cx="${cx}" cy="${headY - headR - 38}" r="5" fill="${t.accent}" fill-opacity="0.9"/>`);
    // 头发
    parts.push(`<path d="M${cx - headR - 4} ${headY - 4} Q ${cx - headR + 4} ${headY - headR - 20} ${cx} ${headY - headR - 12} Q ${cx + headR - 4} ${headY - headR - 20} ${cx + headR + 4} ${headY - 4} Q ${cx + 28} ${headY - headR + 12} ${cx} ${headY - headR + 10} Q ${cx - 28} ${headY - headR + 12} ${cx - headR - 4} ${headY - 4} Z" fill="${paint}"/>`);
    // 宽袖
    parts.push(`<path d="M${cx - 150} 588 Q ${cx - 168} 470 ${cx - 124} 420 Q ${cx - 148} 476 ${cx - 104} 512 L${cx - 92} 588 Z" fill="${paint}"/>`);
    parts.push(`<path d="M${cx + 150} 588 Q ${cx + 168} 470 ${cx + 124} 420 Q ${cx + 148} 476 ${cx + 104} 512 L${cx + 92} 588 Z" fill="${paint}"/>`);
    // 衣襟金线
    parts.push(`<path d="M${cx - 42} 356 L${cx} 452 L${cx + 42} 356" fill="none" stroke="${t.accent}" stroke-opacity="0.7" stroke-width="2"/>`);
    parts.push(`<path d="M${cx - headR} ${headY - 18} A ${headR} ${headR} 0 0 0 ${cx - 30} ${headY + headR - 2}" fill="none" stroke="${rim}" stroke-opacity="0.65" stroke-width="2"/>`);
  } else {
    // 头盔
    parts.push(`<path d="M${cx - headR - 8} ${headY - 4} Q ${cx - headR - 10} ${headY - headR - 30} ${cx} ${headY - headR - 34} Q ${cx + headR + 10} ${headY - headR - 30} ${cx + headR + 8} ${headY - 4} L${cx + headR + 8} ${headY + 26} L${cx - headR - 8} ${headY + 26} Z" fill="${paint}"/>`);
    // 面罩
    parts.push(`<path d="M${cx - 46} ${headY + 2} L${cx + 46} ${headY + 2} L${cx + 34} ${headY + 40} L${cx - 34} ${headY + 40} Z" fill="${t.accent}" fill-opacity="0.16"/>`);
    // 目镜光
    parts.push(`<rect x="${cx - 38}" y="${headY + 8}" width="76" height="7" rx="3.5" fill="${rim}" fill-opacity="0.95"/>`);
    // 天线
    parts.push(`<path d="M${cx + 34} ${headY - headR - 18} L${cx + 62} ${headY - headR - 54}" stroke="${t.accent2}" stroke-width="3" stroke-linecap="round"/>`);
    // 肩甲
    parts.push(`<path d="M${cx - 152} 470 L${cx - 96} 404 L${cx - 58} 430 L${cx - 66} 498 L${cx - 138} 526 Z" fill="${paint}" stroke="${t.accent}" stroke-opacity="0.5" stroke-width="1.4"/>`);
    parts.push(`<path d="M${cx + 152} 470 L${cx + 96} 404 L${cx + 58} 430 L${cx + 66} 498 L${cx + 138} 526 Z" fill="${paint}" stroke="${t.accent}" stroke-opacity="0.5" stroke-width="1.4"/>`);
    // 胸口核心
    parts.push(`<circle cx="${cx}" cy="430" r="17" fill="${rim}" fill-opacity="0.22"/>`);
    parts.push(`<circle cx="${cx}" cy="430" r="8" fill="${rim}" fill-opacity="0.85"/>`);
  }

  // 通用轮廓光
  parts.push(`<path d="M${cx + headR - 2} ${headY - 26} A ${headR} ${headR} 0 0 1 ${cx + 18} ${headY + headR - 6}" fill="none" stroke="${t.accent2}" stroke-opacity="0.45" stroke-width="1.6"/>`);
  return parts.join('');
}

/* ---------------- 卡面 ---------------- */

function heroSvg(hero, series) {
  const themeKey = THEME[series.theme] ? series.theme : 'anime';
  const t = THEME[themeKey];
  const rarity = RARITY[hero.rarity] || RARITY.N;
  const rand = mulberry32(hashSeed(`${hero.code}:${hero.name}`));
  const gid = `g${hashSeed(hero.code) % 100000}`;
  const glyph = (series.cover && series.cover.glyph) || '奇';

  // 同系列内按卡面变化主色，避免 10 张卡看起来一样
  const palette = themeKey === 'guofeng'
    ? ['#d9b26a', '#c9724a', '#8fae7a', '#b0748a', '#7f9fbf']
    : themeKey === 'mecha'
      ? ['#43e8ff', '#8f7bff', '#5affc1', '#ff9f5a', '#6ea8ff']
      : ['#ff5ea8', '#59e6ff', '#b27bff', '#ffd166', '#7dffcf'];
  const variant = hashSeed(hero.name) % palette.length;
  const cardAccent = palette[variant];
  const tt = { ...t, accent: cardAccent };

  const backdrop = themeKey === 'anime'
    ? animeBackdrop(tt, rand)
    : themeKey === 'guofeng'
      ? guofengBackdrop(tt, rand)
      : mechaBackdrop(tt, rand);

  // 稀有度光环
  const aura = hero.rarity === 'N'
    ? ''
    : `<circle cx="210" cy="300" r="${118 + (hero.rarity === 'SSR' ? 26 : 8)}" fill="url(#${gid}-aura)" opacity="0.85"/>
       <circle cx="210" cy="300" r="${104 + (hero.rarity === 'SSR' ? 20 : 6)}" fill="none" stroke="${rarity.color}" stroke-opacity="0.5" stroke-width="1.2"/>
       ${hero.rarity === 'SSR' ? `<circle cx="210" cy="300" r="150" fill="none" stroke="${rarity.color}" stroke-opacity="0.25" stroke-width="1" stroke-dasharray="4 9"/>` : ''}`;

  // 星星点缀
  let sparks = '';
  const sparkCount = hero.rarity === 'SSR' ? 16 : hero.rarity === 'SR' ? 9 : hero.rarity === 'R' ? 4 : 0;
  for (let i = 0; i < sparkCount; i += 1) {
    const x = n(40 + rand() * 340);
    const y = n(60 + rand() * 470);
    const r = n(0.8 + rand() * 1.8);
    sparks += `<circle cx="${x}" cy="${y}" r="${r}" fill="${rarity.color}" fill-opacity="${n(0.35 + rand() * 0.5)}"/>`;
  }

  const holo = hero.rarity === 'SSR'
    ? `<rect width="420" height="588" fill="url(#${gid}-holo)" opacity="0.5"/>
       <text x="286" y="300" font-size="250" font-family="'Songti SC','Noto Serif SC',serif" fill="#ffffff" fill-opacity="0.05" transform="rotate(-12 286 300)" font-weight="700">${esc(glyph)}</text>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="588" viewBox="0 0 420 588" role="img" aria-label="${esc(hero.name)}">
  <defs>
    <linearGradient id="${gid}-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${t.bg[0]}"/>
      <stop offset="55%" stop-color="${t.bg[1]}"/>
      <stop offset="100%" stop-color="${t.bg[2]}"/>
    </linearGradient>
    <radialGradient id="${gid}-aura" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="${rarity.glow}" stop-opacity="0.42"/>
      <stop offset="55%" stop-color="${rarity.glow}" stop-opacity="0.14"/>
      <stop offset="100%" stop-color="${rarity.glow}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${gid}-holo" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ff5ea8" stop-opacity="0.18"/>
      <stop offset="35%" stop-color="#59e6ff" stop-opacity="0.10"/>
      <stop offset="70%" stop-color="#ffcf6b" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#b27bff" stop-opacity="0.12"/>
    </linearGradient>
    <linearGradient id="${gid}-plate" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#05040a" stop-opacity="0"/>
      <stop offset="45%" stop-color="#05040a" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#05040a" stop-opacity="0.94"/>
    </linearGradient>
    <linearGradient id="${gid}-edge" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${rarity.color}"/>
      <stop offset="50%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="${rarity.color}"/>
    </linearGradient>
  </defs>

  <rect width="420" height="588" fill="url(#${gid}-bg)"/>
  ${backdrop}
  <ellipse cx="210" cy="306" rx="196" ry="238" fill="${cardAccent}" fill-opacity="0.1"/>
  <text x="210" y="352" text-anchor="middle" font-size="300" font-family="'Songti SC','Noto Serif SC',serif" font-weight="700" fill="${t.ink}" fill-opacity="0.05">${esc(glyph)}</text>
  ${aura}
  ${silhouette(themeKey, rand, tt)}
  ${holo}
  ${sparks}
  <rect y="352" width="420" height="236" fill="url(#${gid}-plate)"/>

  <!-- 顶部：系列 / 编号 -->
  <text x="26" y="44" font-size="12" letter-spacing="3" font-family="'PingFang SC','Noto Sans SC',sans-serif" fill="${t.sub}">${esc(series.title)}</text>
  <text x="26" y="62" font-size="10" letter-spacing="2" font-family="'SFMono-Regular',Menlo,monospace" fill="${t.sub}" fill-opacity="0.75">${esc(hero.code)}</text>

  <!-- 稀有度徽章 -->
  <g transform="translate(334,24)">
    <rect width="62" height="30" rx="15" fill="${rarity.color}" fill-opacity="0.14" stroke="${rarity.color}" stroke-opacity="0.8"/>
    <text x="31" y="20" text-anchor="middle" font-size="14" font-weight="700" letter-spacing="1" font-family="'SFMono-Regular',Menlo,monospace" fill="${rarity.color}">${rarity.label}</text>
  </g>

  <!-- 底部信息 -->
  <text x="26" y="470" font-size="36" font-weight="700" letter-spacing="2" font-family="'PingFang SC','Noto Sans SC',sans-serif" fill="${t.ink}">${esc(hero.name)}</text>
  <text x="28" y="498" font-size="12" letter-spacing="2" font-family="'PingFang SC','Noto Sans SC',sans-serif" fill="${t.sub}">${esc(hero.title || '')}</text>
  <line x1="26" y1="518" x2="118" y2="518" stroke="${rarity.color}" stroke-opacity="0.8" stroke-width="2"/>
  <text x="26" y="548" font-size="12" font-family="'PingFang SC','Noto Sans SC',sans-serif" fill="${t.sub}" fill-opacity="0.9">“${esc((hero.quote || '').slice(0, 20))}”</text>

  <!-- 边框 -->
  <rect x="7" y="7" width="406" height="574" rx="18" fill="none" stroke="url(#${gid}-edge)" stroke-opacity="0.5" stroke-width="1.6"/>
  <rect x="14" y="14" width="392" height="560" rx="13" fill="none" stroke="${rarity.color}" stroke-opacity="0.18"/>
  <path d="M7 44 L7 24 Q7 7 24 7 L44 7" fill="none" stroke="${rarity.color}" stroke-width="2.4" stroke-opacity="0.9"/>
  <path d="M376 7 L396 7 Q413 7 413 24 L413 44" fill="none" stroke="${rarity.color}" stroke-width="2.4" stroke-opacity="0.9"/>
  <path d="M413 544 L413 564 Q413 581 396 581 L376 581" fill="none" stroke="${rarity.color}" stroke-width="2.4" stroke-opacity="0.9"/>
  <path d="M44 581 L24 581 Q7 581 7 564 L7 544" fill="none" stroke="${rarity.color}" stroke-width="2.4" stroke-opacity="0.9"/>
</svg>`;
}

/** 系列横幅（首页轮播 / 卡池头图） */
function seriesSvg(series, opts = {}) {
  const themeKey = THEME[series.theme] ? series.theme : 'anime';
  const t = THEME[themeKey];
  const rand = mulberry32(hashSeed(series.code));
  const gid = `s${hashSeed(series.code) % 100000}`;
  const glyph = (series.cover && series.cover.glyph) || '奇';
  const glow = (series.cover && series.cover.glow) || t.accent;
  const w = 1200;
  const h = 520;

  let motif = '';
  if (themeKey === 'guofeng') {
    for (let layer = 0; layer < 3; layer += 1) {
      const base = 420 + layer * 40;
      let d = `M0 ${h} L0 ${base}`;
      for (let i = 0; i <= 8; i += 1) {
        const x = (w / 8) * i;
        d += ` Q ${n(x - 50)} ${n(base - 60 - rand() * 70)} ${n(x)} ${n(base - rand() * 30)}`;
      }
      d += ` L${w} ${h} Z`;
      motif += `<path d="${d}" fill="${glow}" fill-opacity="${0.06 + layer * 0.03}"/>`;
    }
  } else if (themeKey === 'mecha') {
    for (let i = 0; i <= 20; i += 1) {
      const x = (w / 20) * i;
      motif += `<line x1="${n(x)}" y1="0" x2="${n(x)}" y2="${h}" stroke="${t.accent2}" stroke-opacity="0.08"/>`;
    }
    for (let i = 0; i <= 10; i += 1) {
      const y = (h / 10) * i;
      motif += `<line x1="0" y1="${n(y)}" x2="${w}" y2="${n(y)}" stroke="${t.accent2}" stroke-opacity="0.06"/>`;
    }
    motif += `<polygon points="820,90 1010,90 1070,220 1010,350 820,350 760,220" fill="none" stroke="${t.accent}" stroke-opacity="0.3" stroke-width="2"/>`;
  } else {
    for (let i = 0; i < 24; i += 1) {
      const x = n(rand() * w);
      const y = n(rand() * h);
      const len = n(80 + rand() * 260);
      motif += `<line x1="${x}" y1="${y}" x2="${n(x - len)}" y2="${n(y + len * 0.4)}" stroke="${i % 3 ? '#ffffff' : t.accent}" stroke-opacity="0.05" stroke-width="2"/>`;
    }
    for (let row = 0; row < 10; row += 1) {
      for (let col = 0; col < 14; col += 1) {
        motif += `<circle cx="${n(660 + col * 38)}" cy="${n(40 + row * 38)}" r="${n(1.6 + ((row + col) % 3) * 1.1)}" fill="${t.accent}" fill-opacity="0.07"/>`;
      }
    }
  }

  const titleSize = series.title.length > 3 ? 92 : 116;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(series.title)}">
  <defs>
    <linearGradient id="${gid}-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${t.bg[0]}"/>
      <stop offset="55%" stop-color="${t.bg[1]}"/>
      <stop offset="100%" stop-color="${t.bg[2]}"/>
    </linearGradient>
    <radialGradient id="${gid}-glow" cx="72%" cy="36%" r="52%">
      <stop offset="0%" stop-color="${glow}" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="${glow}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#${gid}-bg)"/>
  <rect width="${w}" height="${h}" fill="url(#${gid}-glow)"/>
  ${motif}
  <text x="830" y="370" text-anchor="middle" font-size="330" font-family="'Songti SC','Noto Serif SC',serif" font-weight="700" fill="${glow}" fill-opacity="0.12">${esc(glyph)}</text>
  <text x="72" y="164" font-size="18" letter-spacing="8" font-family="'PingFang SC','Noto Sans SC',sans-serif" fill="${t.sub}">${esc((opts.kicker || series.theme || '').toUpperCase())}</text>
  <text x="68" y="286" font-size="${titleSize}" font-weight="700" letter-spacing="6" font-family="'PingFang SC','Noto Sans SC',sans-serif" fill="${t.ink}">${esc(series.title)}</text>
  <line x1="72" y1="318" x2="232" y2="318" stroke="${glow}" stroke-width="3"/>
  <text x="72" y="366" font-size="22" font-family="'PingFang SC','Noto Sans SC',sans-serif" fill="${t.sub}">${esc(series.tagline || '')}</text>
  <rect x="8" y="8" width="${w - 16}" height="${h - 16}" rx="22" fill="none" stroke="${glow}" stroke-opacity="0.28" stroke-width="1.5"/>
</svg>`;
}

module.exports = { heroSvg, seriesSvg, THEME, RARITY };
