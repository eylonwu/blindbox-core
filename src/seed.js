'use strict';

/**
 * 卡池种子数据：3 个系列 × 8 个角色 = 24。
 * 权重按稀有度分档，N 70% / R 20% / SR 8% / SSR 2%（与公示一致）。
 *
 * imageUrl 留空时，前端渲染设计卡面（编号 + 姓名 + 台词 + 稀有度箔片），
 * 不会出现破图；需要官方立绘时在 docs/data 或后台配置里填直链即可。
 */

const SERIES = [
  { code: 'onepiece', title: '航海王 · 启航', theme: '伟大航路的传说' },
  { code: 'xianxia', title: '修真界 · 剑来', theme: '天道崩塌，唯有一剑' },
  { code: 'journey', title: '西游 · 取经', theme: '踏实行路，护你周全' },
];

const HEROES = [
  // ---------- 航海王 · 启航 ----------
  { series: 'onepiece', code: 'OP-001', name: '路飞', rarity: 'SSR', title: '草帽海贼团船长', quote: '我是要成为海贼王的男人！' },
  { series: 'onepiece', code: 'OP-002', name: '索隆', rarity: 'SR', title: '草帽海贼团剑士', quote: '我要成为世界第一大剑豪！' },
  { series: 'onepiece', code: 'OP-003', name: '米霍克', rarity: 'SR', title: '世界第一大剑豪', quote: '我的剑，没有退路。' },
  { series: 'onepiece', code: 'OP-004', name: '山治', rarity: 'R', title: '草帽海贼团厨师', quote: '饿肚子的客人，一个都不能少。' },
  { series: 'onepiece', code: 'OP-005', name: '罗宾', rarity: 'R', title: '草帽海贼团考古学家', quote: '历史正文，终将揭开。' },
  { series: 'onepiece', code: 'OP-006', name: '娜美', rarity: 'N', title: '草帽海贼团航海士', quote: '前路的风向，由我掌控！' },
  { series: 'onepiece', code: 'OP-007', name: '乌索普', rarity: 'N', title: '草帽海贼团狙击手', quote: '我可有八千部下！' },
  { series: 'onepiece', code: 'OP-008', name: '乔巴', rarity: 'N', title: '草帽海贼团船医', quote: '朵丽儿医娘，我做到了！' },

  // ---------- 修真界 · 剑来 ----------
  { series: 'xianxia', code: 'XX-001', name: '陈平安', rarity: 'SSR', title: '剑气长城隐官', quote: '天道崩塌，唯有一剑。' },
  { series: 'xianxia', code: 'XX-002', name: '王林', rarity: 'SSR', title: '踏天九桥之主', quote: '我王林，一生不弱于人。' },
  { series: 'xianxia', code: 'XX-003', name: '宁姚', rarity: 'SR', title: '剑气长城剑仙', quote: '剑心通明，一往无前。' },
  { series: 'xianxia', code: 'XX-004', name: '齐静春', rarity: 'SR', title: '文圣一脉弟子', quote: '天行健，君子以自强不息。' },
  { series: 'xianxia', code: 'XX-005', name: '古月方源', rarity: 'R', title: '蛊道修士', quote: '我这一生，只求永生的真实。' },
  { series: 'xianxia', code: 'XX-006', name: '刘羡阳', rarity: 'R', title: '小镇少年', quote: '等我回来，请你喝酒。' },
  { series: 'xianxia', code: 'XX-007', name: '李宝瓶', rarity: 'N', title: '山崖书院学生', quote: '小师叔说，做人要讲道理。' },
  { series: 'xianxia', code: 'XX-008', name: '阮秀', rarity: 'N', title: '铁匠铺少女', quote: '火候到了，剑就成了。' },

  // ---------- 西游 · 取经 ----------
  { series: 'journey', code: 'JY-001', name: '孙悟空', rarity: 'SSR', title: '齐天大圣', quote: '俺老孙来也！' },
  { series: 'journey', code: 'JY-002', name: '二郎神', rarity: 'SSR', title: '灌江口显圣真君', quote: '天眼之下，无处可藏。' },
  { series: 'journey', code: 'JY-003', name: '哪吒', rarity: 'SR', title: '三坛海会大神', quote: '我命由我不由天。' },
  { series: 'journey', code: 'JY-004', name: '敖丙', rarity: 'SR', title: '东海龙族太子', quote: '一念沧海，一念星河。' },
  { series: 'journey', code: 'JY-005', name: '唐僧', rarity: 'R', title: '取经人', quote: '贫僧从东土大唐而来。' },
  { series: 'journey', code: 'JY-006', name: '沙僧', rarity: 'N', title: '卷帘大将转世', quote: '踏实行路，护你周全。' },
  { series: 'journey', code: 'JY-007', name: '猪八戒', rarity: 'N', title: '天蓬元帅转世', quote: '吃饱了，才有力气闯荡江湖！' },
  { series: 'journey', code: 'JY-008', name: '白龙马', rarity: 'N', title: '西海龙宫三太子', quote: '沉默的脚力，也有雷霆。' },
];

/**
 * 卡池：每个系列一个常驻池 + 一个限定池。
 * 常驻池权重合计 1000：N 700 / R 200 / SR 80 / SSR 20 → 70% / 20% / 8% / 2%。
 * 限定池提高 SR/SSR 占比：N 580 / R 240 / SR 120 / SSR 60 → 58% / 24% / 12% / 6%。
 */
const POOLS = [
  {
    series: 'onepiece',
    code: 'OP-STD',
    priceCents: 990,
    pityLimit: 50,
    weights: { N: 700, R: 200, SR: 80, SSR: 20 },
    stock: { N: 200, R: 80, SR: 20, SSR: 5 },
  },
  {
    series: 'onepiece',
    code: 'OP-EXT',
    priceCents: 1500,
    pityLimit: 40,
    weights: { N: 580, R: 240, SR: 120, SSR: 60 },
    stock: { N: 150, R: 60, SR: 15, SSR: 4 },
  },
  {
    series: 'xianxia',
    code: 'XX-STD',
    priceCents: 990,
    pityLimit: 50,
    weights: { N: 700, R: 200, SR: 80, SSR: 20 },
    stock: { N: 200, R: 80, SR: 20, SSR: 5 },
  },
  {
    series: 'xianxia',
    code: 'XX-EXT',
    priceCents: 1500,
    pityLimit: 40,
    weights: { N: 580, R: 240, SR: 120, SSR: 60 },
    stock: { N: 150, R: 60, SR: 15, SSR: 4 },
  },
  {
    series: 'journey',
    code: 'JY-STD',
    priceCents: 990,
    pityLimit: 50,
    weights: { N: 700, R: 200, SR: 80, SSR: 20 },
    stock: { N: 200, R: 80, SR: 20, SSR: 5 },
  },
  {
    series: 'journey',
    code: 'JY-EXT',
    priceCents: 1500,
    pityLimit: 40,
    weights: { N: 580, R: 240, SR: 120, SSR: 60 },
    stock: { N: 150, R: 60, SR: 15, SSR: 4 },
  },
];

/** 演示账号：首次启动时写入，方便直接体验后台功能。 */
const DEMO_USER = {
  phone: '13800000000',
  nickname: '演示账号',
  password: 'blindbox2026',
};

/** 把同一稀有度的权重总量均分给该稀有度的多张卡，余数从第一张开始补 */
function splitWeight(total, count) {
  const base = Math.floor(total / count);
  const rest = total - base * count;
  return Array.from({ length: count }, (_, index) => base + (index < rest ? 1 : 0));
}

function seedIfEmpty(db, hashPassword, options = {}) {
  const existing = db.prepare('SELECT COUNT(*) AS n FROM heroes').get();
  if (existing && existing.n > 0) return { seeded: false };

  db.exec('BEGIN IMMEDIATE');
  try {
    const insSeries = db.prepare(
      "INSERT INTO series (code, title, theme, status) VALUES (?, ?, ?, 'active')",
    );
    const seriesIds = {};
    for (const item of SERIES) {
      const out = insSeries.run(item.code, item.title, item.theme);
      seriesIds[item.code] = Number(out.lastInsertRowid);
    }

    const insHero = db.prepare(`
      INSERT INTO heroes (series_id, code, name, rarity, title, quote, image_url)
      VALUES (?, ?, ?, ?, ?, ?, NULL)
    `);
    const heroIds = {};
    for (const hero of HEROES) {
      const out = insHero.run(
        seriesIds[hero.series], hero.code, hero.name, hero.rarity, hero.title, hero.quote,
      );
      heroIds[hero.code] = Number(out.lastInsertRowid);
    }

    const insPool = db.prepare(`
      INSERT INTO pools (series_id, code, price_cents, pity_limit, status)
      VALUES (?, ?, ?, ?, 'active')
    `);
    const insItem = db.prepare(
      'INSERT INTO pool_items (pool_id, hero_id, weight, stock) VALUES (?, ?, ?, ?)',
    );

    for (const pool of POOLS) {
      const poolOut = insPool.run(
        seriesIds[pool.series], pool.code, pool.priceCents, pool.pityLimit,
      );
      const poolId = Number(poolOut.lastInsertRowid);
      const roster = HEROES.filter((hero) => hero.series === pool.series);

      // 同一稀有度共用一份权重总量，均分到该稀有度的每张卡，
      // 这样无论某系列有 1 张还是 2 张 SSR，公示概率都稳定在 2%。
      for (const rarity of Object.keys(pool.weights)) {
        const sameRarity = roster.filter((hero) => hero.rarity === rarity);
        if (!sameRarity.length) continue;
        const parts = splitWeight(pool.weights[rarity], sameRarity.length);
        sameRarity.forEach((hero, index) => {
          insItem.run(poolId, heroIds[hero.code], parts[index], pool.stock[rarity]);
        });
      }
    }

    if (options.demoUser !== false) {
      const exists = db.prepare('SELECT id FROM users WHERE phone = ?').get(DEMO_USER.phone);
      if (!exists) {
        db.prepare(
          'INSERT INTO users (phone, password_hash, nickname) VALUES (?, ?, ?)',
        ).run(DEMO_USER.phone, hashPassword(DEMO_USER.password), DEMO_USER.nickname);
      }
    }

    db.exec('COMMIT');
    return { seeded: true, series: SERIES.length, heroes: HEROES.length, pools: POOLS.length };
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch (_) { /* 保留原始错误 */ }
    throw err;
  }
}

module.exports = { SERIES, HEROES, POOLS, DEMO_USER, seedIfEmpty };
