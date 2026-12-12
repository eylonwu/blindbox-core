'use strict';
/**
 * 开局内容：3 大题材（动漫 / 国风 / 机甲）× 各 2 个系列，共 6 个系列、60 张卡面、6 个分级卡池。
 * 这里只描述"有什么"，不含抽样与扣库存逻辑（那部分在 src/draw.js，已定稿）。
 */

const SERIES = [
  {
    id: 1, code: 'anime-starlight', title: '星轨少女', theme: 'anime',
    tagline: '在霓虹与星尘之间，少女们追逐属于自己的轨道。',
    cover: { glow: '#ff5ea8', glyph: '星' },
  },
  {
    id: 2, code: 'anime-blade', title: '剑与羁绊', theme: 'anime',
    tagline: '以刃为誓，以心为鞘，斩开命运的缝隙。',
    cover: { glow: '#6ea8ff', glyph: '剑' },
  },
  {
    id: 3, code: 'guofeng-shanhai', title: '山海绘卷', theme: 'guofeng',
    tagline: '青绿千里，神兽游走于宣纸未干之处。',
    cover: { glow: '#d9b26a', glyph: '山' },
  },
  {
    id: 4, code: 'guofeng-linghui', title: '九州灵绘', theme: 'guofeng',
    tagline: '灯市如昼，画中仙人执笔点染人间。',
    cover: { glow: '#e0894f', glyph: '绘' },
  },
  {
    id: 5, code: 'mecha-dawn', title: '钢铁黎明', theme: 'mecha',
    tagline: '钢铁之上，是人类最后一道晨光。',
    cover: { glow: '#43e8ff', glyph: '钢' },
  },
  {
    id: 6, code: 'mecha-fortress', title: '苍穹堡垒', theme: 'mecha',
    tagline: '轨道尽头，堡垒的引擎再次轰鸣。',
    cover: { glow: '#8f7bff', glyph: '穹' },
  },
];

/** 每个系列的 10 张卡：5N / 3R / 1SR / 1SSR */
const HERO_BLUEPRINTS = {
  'anime-starlight': [
    { name: '晨光风纪', rarity: 'N', title: '准点主义者', quote: '迟到一分钟，罚抄校规一百遍。' },
    { name: '星野助手', rarity: 'N', title: '天文社新人', quote: '今晚的星图，我背下来啦。' },
    { name: '甜品部员', rarity: 'N', title: '奶油魔法', quote: '甜的东西，能把坏心情修好。' },
    { name: '换装少女', rarity: 'N', title: '衣柜深似海', quote: '这套……只穿一次也算值。' },
    { name: '天文社社员', rarity: 'N', title: '追光者', quote: '流星划过时，记得许愿。' },
    { name: '月面偶像', rarity: 'R', title: '零重力舞台', quote: '把心跳调成这首歌的节拍。' },
    { name: '流星学妹', rarity: 'R', title: '冲刺三秒', quote: '学园祭的终点线，我先到了。' },
    { name: '夜航领队', rarity: 'R', title: '星图解读', quote: '跟紧我，别在星海里走散。' },
    { name: '极光歌姬', rarity: 'SR', title: '极昼之声', quote: '这一首歌，写给还没放弃的你。' },
    { name: '星轨女王', rarity: 'SSR', title: '轨道主宰', quote: '所有星辰，都该有自己的轨道。' },
  ],
  'anime-blade': [
    { name: '见习剑士', rarity: 'N', title: '木刀初心', quote: '今天也要挥满一千次。' },
    { name: '道场学徒', rarity: 'N', title: '晨练打卡', quote: '师父说，基础最要命。' },
    { name: '驿站车夫', rarity: 'N', title: '山路熟客', quote: '这条道，闭眼都能走。' },
    { name: '山道守卫', rarity: 'N', title: '一夫当关', quote: '通行证呢？没有就请回。' },
    { name: '弓道部员', rarity: 'N', title: '静心一击', quote: '呼吸慢一点，靶心就大一点。' },
    { name: '疾风剑客', rarity: 'R', title: '拔刀三寸', quote: '风停的时候，胜负已分。' },
    { name: '影缝忍者', rarity: 'R', title: '无声之刃', quote: '你听见的，只是影子。' },
    { name: '双刀浪人', rarity: 'R', title: '雨夜行进', quote: '刀鞘空着，心就轻了。' },
    { name: '白刃剑姬', rarity: 'SR', title: '霜刃无痕', quote: '我的剑，只为守护而鸣。' },
    { name: '无冕剑圣', rarity: 'SSR', title: '剑道尽头', quote: '天下第一，不过是个称呼。' },
  ],
  'guofeng-shanhai': [
    { name: '青丘小狐', rarity: 'N', title: '尾巴藏不住', quote: '才不是偷吃，是替你尝咸淡。' },
    { name: '山间药童', rarity: 'N', title: '识草百种', quote: '这味药性温，莫加太多。' },
    { name: '云游客', rarity: 'N', title: '一囊清风', quote: '山高路远，正好慢慢走。' },
    { name: '溪畔渔翁', rarity: 'N', title: '钓的是闲', quote: '鱼上不上钩，看它心情。' },
    { name: '竹林琴生', rarity: 'N', title: '七弦清越', quote: '风过竹林，便是最好的谱。' },
    { name: '九尾灵狐', rarity: 'R', title: '月下化形', quote: '九条尾巴，九种心事。' },
    { name: '踏浪鲛人', rarity: 'R', title: '泪落成珠', quote: '海面之下，藏着另一个天空。' },
    { name: '御风白鹤', rarity: 'R', title: '云上信使', quote: '此去蓬莱，三日便回。' },
    { name: '山海司命', rarity: 'SR', title: '执卷定序', quote: '山海有灵，皆入我卷。' },
    { name: '烛龙神君', rarity: 'SSR', title: '睁眼为昼', quote: '我睁眼，便是人间白昼。' },
  ],
  'guofeng-linghui': [
    { name: '纸伞行人', rarity: 'N', title: '烟雨过客', quote: '伞下三尺，便是晴天。' },
    { name: '灯市少年', rarity: 'N', title: '猜谜高手', quote: '这盏灯，我赢定了。' },
    { name: '茶肆小二', rarity: 'N', title: '一壶春色', quote: '客官，楼上雅座请。' },
    { name: '渡口船娘', rarity: 'N', title: '一橹烟波', quote: '坐稳了，水急。' },
    { name: '书阁抄经生', rarity: 'N', title: '小楷千行', quote: '字要落得稳，心才静得下。' },
    { name: '画中仙', rarity: 'R', title: '入画三分', quote: '你看画，画也在看你。' },
    { name: '铜雀伎', rarity: 'R', title: '一舞倾城', quote: '鼓声起时，众生皆客。' },
    { name: '江南剑舞', rarity: 'R', title: '剑随袖转', quote: '舞到好处，剑即是笔。' },
    { name: '墨海画魂', rarity: 'SR', title: '落笔成真', quote: '墨未干时，万物可生。' },
    { name: '九州笔主', rarity: 'SSR', title: '一笔九州', quote: '我落笔处，便是江山。' },
  ],
  'mecha-dawn': [
    { name: '侦察机兵', rarity: 'N', title: '视野共享', quote: '前方三公里，一切正常。' },
    { name: '维修技师', rarity: 'N', title: '扳手信仰', quote: '没有修不好的机甲，只有不肯加班的技师。' },
    { name: '训练学员', rarity: 'N', title: '模拟舱常客', quote: '再来一次，这次我一定过。' },
    { name: '补给驾驶员', rarity: 'N', title: '线后英雄', quote: '弹药到了，撑住。' },
    { name: '警戒哨兵', rarity: 'N', title: '长夜不眠', quote: '雷达有回波，我去看看。' },
    { name: '突击游骑兵', rarity: 'R', title: '第一突入', quote: '门开了，我先走。' },
    { name: '电磁炮手', rarity: 'R', title: '充能七秒', quote: '别站在我的射线上。' },
    { name: '重装护卫', rarity: 'R', title: '移动壁垒', quote: '我身后，就是家。' },
    { name: '苍穹猎手', rarity: 'SR', title: '高空猎杀', quote: '天空，是我的猎场。' },
    { name: '黎明核心', rarity: 'SSR', title: '第一缕光', quote: '只要核心还在，黎明就不会结束。' },
  ],
  'mecha-fortress': [
    { name: '堡垒哨兵', rarity: 'N', title: '舱门守卫', quote: '身份码，请出示。' },
    { name: '甲板机械师', rarity: 'N', title: '液压老手', quote: '这声音不对，得换轴承了。' },
    { name: '通讯兵', rarity: 'N', title: '频道守夜', quote: '总部，收到请回答。' },
    { name: '引擎技工', rarity: 'N', title: '推力调校', quote: '再加百分之三，稳得住。' },
    { name: '舱门卫兵', rarity: 'N', title: '最后一道门', quote: '退后，这里由我守住。' },
    { name: '轨道拦截者', rarity: 'R', title: '零秒拦截', quote: '目标越界之前，我会到。' },
    { name: '等离子剑士', rarity: 'R', title: '近身格斗', quote: '近距离，才听得见钢铁的心跳。' },
    { name: '蜂群指挥官', rarity: 'R', title: '万机归一', quote: '它们每一个，都是我。' },
    { name: '天穹守望者', rarity: 'SR', title: '轨道哨戒', quote: '只要我在，苍穹就不会坠落。' },
    { name: '苍穹霸主', rarity: 'SSR', title: '堡垒意志', quote: '这座堡垒，从不向宇宙低头。' },
  ],
};

/** 稀有度基础权重（按卡计算；同稀有度每张卡权重相同） */
const WEIGHT_PRESETS = {
  starter: { N: 900, R: 420, SR: 110, SSR: 18 },
  standard: { N: 760, R: 460, SR: 150, SSR: 26 },
  premium: { N: 620, R: 430, SR: 210, SSR: 42 },
  legend: { N: 500, R: 400, SR: 260, SSR: 66 },
};

const POOLS = [
  {
    id: 1, seriesId: 1, code: 'starlight-starter', tier: 'starter', tierName: '入门',
    priceCents: 600, pityLimit: 40, stock: 500, weights: WEIGHT_PRESETS.starter,
    tagline: '新手第一抽 · 概率全公示',
  },
  {
    id: 2, seriesId: 2, code: 'blade-standard', tier: 'standard', tierName: '进阶',
    priceCents: 1200, pityLimit: 60, stock: 360, weights: WEIGHT_PRESETS.standard,
    tagline: '剑客集结 · SR 概率提升',
  },
  {
    id: 3, seriesId: 3, code: 'shanhai-premium', tier: 'premium', tierName: '典藏',
    priceCents: 1800, pityLimit: 70, stock: 220, weights: WEIGHT_PRESETS.premium,
    tagline: '国风典藏 · 高保值卡面',
  },
  {
    id: 4, seriesId: 5, code: 'mecha-standard', tier: 'standard', tierName: '进阶',
    priceCents: 1200, pityLimit: 60, stock: 360, weights: WEIGHT_PRESETS.standard,
    tagline: '机甲出击 · 稳定产出',
  },
  {
    id: 5, seriesId: 6, code: 'fortress-legend', tier: 'legend', tierName: '限定',
    priceCents: 2800, pityLimit: 80, stock: 120, weights: WEIGHT_PRESETS.legend,
    tagline: '限定复刻 · SSR 权重最高',
  },
  {
    id: 6, seriesId: 4, code: 'linghui-starter', tier: 'starter', tierName: '入门',
    priceCents: 600, pityLimit: 40, stock: 500, weights: WEIGHT_PRESETS.starter,
    tagline: '灯市初遇 · 低门槛收藏',
  },
];

const DEMO_USER = {
  id: 1,
  phone: '13800000000',
  password: 'blindbox2024',
  nickname: '收藏家小奇',
  // 预置少量收藏（按卡名匹配），让图鉴与进度条一进来就有内容
  owned: ['晨光风纪', '星野助手', '甜品部员', '月面偶像', '流星学妹', '山海司命', '侦察机兵'],
};

/** 展开成带 id 的 heroes 列表：每个系列按顺序编号，id 连续且可预测（卡面 URL 依赖 id）。 */
function buildHeroes() {
  const heroes = [];
  let id = 1;
  for (const series of SERIES) {
    const list = HERO_BLUEPRINTS[series.code];
    list.forEach((h, i) => {
      heroes.push({
        id: id++,
        seriesId: series.id,
        seriesCode: series.code,
        code: `NO.${String(i + 1).padStart(3, '0')}`,
        name: h.name,
        rarity: h.rarity,
        title: h.title,
        quote: h.quote,
      });
    });
  }
  return heroes;
}

module.exports = { SERIES, HERO_BLUEPRINTS, POOLS, DEMO_USER, buildHeroes };
