'use strict';
/**
 * 兜底卡面美术：当 public/images 下没有对应实拍/插画资源时，
 * 服务端生成一张“纸张印刷感”的占位卡（暖白纸、细线框、朱砂印章），
 * 与前端暖白商业视觉保持一致，不依赖外网图片。
 */

const THEME = {
  anime: { accent: '#b8412c', soft: '#efe2d6', ink: '#2b2320', label: 'ANIME' },
  guofeng: { accent: '#9c7a34', soft: '#efe6d3', ink: '#2e2820', label: 'GUOFENG' },
  mecha: { accent: '#54697a', soft: '#e4e8ea', ink: '#22282c', label: 'MECHA' },
};

const RARITY = {
  N: { color: '#8b8377', label: 'N' },
  R: { color: '#436f8c', label: 'R' },
  SR: { color: '#6d57a3', label: 'SR' },
  SSR: { color: '#9c7a34', label: 'SSR' },
};

const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const THEME_OF = (t) => THEME[t] || THEME.anime;
const RARITY_OF = (r) => RARITY[r] || RARITY.N;

function paperDefs(seed) {
  return `
  <defs>
    <filter id="paper-${seed}" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" seed="${seed}" result="n"/>
      <feColorMatrix in="n" type="saturate" values="0"/>
      <feComponentTransfer><feFuncA type="linear" slope="0.055"/></feComponentTransfer>
    </filter>
    <linearGradient id="wash-${seed}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fbf6ec"/>
      <stop offset="1" stop-color="#f1e9dc"/>
    </linearGradient>
  </defs>`;
}

function motif(theme, t, cx, cy, r) {
  if (theme === 'guofeng') {
    const ridges = [0.92, 0.7, 0.5, 0.32].map((k, i) => {
      const y = cy + r * 0.42 - i * r * 0.16;
      const w = r * k * 1.9;
      return `<path d="M${(cx - w / 2).toFixed(1)} ${y.toFixed(1)} L${cx} ${(y - r * 0.34).toFixed(1)} L${(cx + w / 2).toFixed(1)} ${y.toFixed(1)}" fill="none" stroke="${t.ink}" stroke-opacity="0.13" stroke-width="1.2"/>`;
    }).join('');
    return `${ridges}
      <circle cx="${cx + r * 0.42}" cy="${cy - r * 0.46}" r="${(r * 0.17).toFixed(1)}" fill="${t.accent}" fill-opacity="0.16"/>
      <circle cx="${cx + r * 0.42}" cy="${cy - r * 0.46}" r="${(r * 0.17).toFixed(1)}" fill="none" stroke="${t.accent}" stroke-opacity="0.4" stroke-width="1"/>`;
  }
  if (theme === 'mecha') {
    const cells = [];
    for (let i = -2; i <= 2; i += 1) {
      const x = cx + i * r * 0.46;
      cells.push(`<path d="M${x.toFixed(1)} ${(cy - r * 1.1).toFixed(1)} V${(cy + r * 1.1).toFixed(1)}" stroke="${t.ink}" stroke-opacity="0.07" stroke-width="1"/>`);
    }
    for (let j = -3; j <= 3; j += 1) {
      const y = cy + j * r * 0.34;
      cells.push(`<path d="M${(cx - r * 1.2).toFixed(1)} ${y.toFixed(1)} H${(cx + r * 1.2).toFixed(1)}" stroke="${t.ink}" stroke-opacity="0.07" stroke-width="1"/>`);
    }
    return `${cells.join('')}
      <rect x="${(cx - r * 0.44).toFixed(1)}" y="${(cy - r * 0.44).toFixed(1)}" width="${(r * 0.88).toFixed(1)}" height="${(r * 0.88).toFixed(1)}" fill="none" stroke="${t.accent}" stroke-opacity="0.45" stroke-width="1.4" transform="rotate(45 ${cx} ${cy})"/>`;
  }
  const arcs = [1, 0.78, 0.56].map((k, i) => `<circle cx="${cx}" cy="${cy}" r="${(r * k).toFixed(1)}" fill="none" stroke="${t.ink}" stroke-opacity="${0.09 + i * 0.02}" stroke-width="1"/>`).join('');
  const dot = `<circle cx="${(cx + r * 0.86).toFixed(1)}" cy="${(cy - r * 0.72).toFixed(1)}" r="${(r * 0.06).toFixed(1)}" fill="${t.accent}" fill-opacity="0.5"/>`;
  return `${arcs}${dot}`;
}

/** 单张卡面 */
function heroSvg(hero, series) {
  const t = THEME_OF(series && series.theme);
  const r = RARITY_OF(hero.rarity);
  const glyph = esc((series && series.cover && series.cover.glyph) || (series && series.title ? series.title.charAt(0) : '匣'));
  const seed = Math.abs(hash(hero.code || hero.name || 'x')) % 97;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 896" width="640" height="896" role="img" aria-label="${esc(hero.name)}">
  ${paperDefs(seed)}
  <rect width="640" height="896" fill="url(#wash-${seed})"/>
  <rect width="640" height="896" filter="url(#paper-${seed})" opacity="0.9"/>
  <g>
    <rect x="18" y="18" width="604" height="860" fill="none" stroke="${t.ink}" stroke-opacity="0.14"/>
    <rect x="26" y="26" width="588" height="844" fill="none" stroke="${t.ink}" stroke-opacity="0.06"/>
  </g>
  <text x="46" y="66" font-family="Menlo, monospace" font-size="11" letter-spacing="3" fill="${t.ink}" fill-opacity="0.5">${esc((series && series.title) || '')}</text>
  <text x="594" y="66" text-anchor="end" font-family="Menlo, monospace" font-size="11" letter-spacing="2" fill="${r.color}">${r.label}</text>
  ${motif(series && series.theme, t, 320, 330, 190)}
  <circle cx="320" cy="330" r="98" fill="#ffffff" fill-opacity="0.52" stroke="${t.accent}" stroke-opacity="0.28"/>
  <text x="320" y="374" text-anchor="middle" font-family="Songti SC, Noto Serif SC, serif" font-size="96" fill="${t.accent}" fill-opacity="0.82">${glyph}</text>
  <text x="320" y="612" text-anchor="middle" font-family="Songti SC, Noto Serif SC, serif" font-size="46" letter-spacing="4" fill="${t.ink}">${esc(hero.name)}</text>
  <text x="320" y="650" text-anchor="middle" font-family="PingFang SC, Noto Sans SC, sans-serif" font-size="14" letter-spacing="6" fill="${t.ink}" fill-opacity="0.45">${esc(hero.title || '')}</text>
  <line x1="262" y1="690" x2="378" y2="690" stroke="${t.ink}" stroke-opacity="0.16"/>
  <text x="320" y="722" text-anchor="middle" font-family="Menlo, monospace" font-size="12" letter-spacing="3" fill="${t.ink}" fill-opacity="0.42">${esc(hero.code || '')}</text>
  <text x="320" y="806" text-anchor="middle" font-family="Songti SC, Noto Serif SC, serif" font-size="15" fill="${t.ink}" fill-opacity="0.5">${esc(hero.quote || '')}</text>
  <rect x="18" y="856" width="604" height="4" fill="${r.color}" fill-opacity="0.85"/>
</svg>`;
}

/** 系列封面 */
function seriesSvg(series, opts = {}) {
  const t = THEME_OF(series && series.theme);
  const glyph = esc((series && series.cover && series.cover.glyph) || (series && series.title ? series.title.charAt(0) : '匣'));
  const seed = Math.abs(hash((series && series.code) || 'series')) % 97;
  const kicker = esc(opts.kicker || t.label);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 896" width="640" height="896" role="img" aria-label="${esc(series && series.title)}">
  ${paperDefs(seed)}
  <rect width="640" height="896" fill="url(#wash-${seed})"/>
  <rect width="640" height="896" filter="url(#paper-${seed})" opacity="0.9"/>
  <rect x="18" y="18" width="604" height="860" fill="none" stroke="${t.ink}" stroke-opacity="0.14"/>
  <rect x="26" y="26" width="588" height="844" fill="none" stroke="${t.ink}" stroke-opacity="0.06"/>
  <text x="46" y="70" font-family="Menlo, monospace" font-size="11" letter-spacing="4" fill="${t.ink}" fill-opacity="0.45">${kicker}</text>
  <text x="594" y="70" text-anchor="end" font-family="Menlo, monospace" font-size="11" letter-spacing="2" fill="${t.ink}" fill-opacity="0.35">${esc(series && series.code ? series.code.toUpperCase() : '')}</text>
  ${motif(series && series.theme, t, 320, 356, 210)}
  <circle cx="320" cy="356" r="110" fill="#ffffff" fill-opacity="0.55" stroke="${t.accent}" stroke-opacity="0.3"/>
  <text x="320" y="404" text-anchor="middle" font-family="Songti SC, Noto Serif SC, serif" font-size="110" fill="${t.accent}" fill-opacity="0.85">${glyph}</text>
  <text x="320" y="676" text-anchor="middle" font-family="Songti SC, Noto Serif SC, serif" font-size="52" letter-spacing="8" fill="${t.ink}">${esc(series && series.title)}</text>
  <line x1="270" y1="712" x2="370" y2="712" stroke="${t.accent}" stroke-opacity="0.4"/>
  <text x="320" y="752" text-anchor="middle" font-family="PingFang SC, Noto Sans SC, sans-serif" font-size="13" letter-spacing="4" fill="${t.ink}" fill-opacity="0.45">${esc((series && series.tagline) || '概率全公示 · 库存真实扣减')}</text>
  <rect x="18" y="856" width="604" height="4" fill="${t.accent}" fill-opacity="0.7"/>
</svg>`;
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

module.exports = { heroSvg, seriesSvg };
