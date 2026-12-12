/**
 * 角色与卡池数据（前端唯一数据源）。
 *
 * imageUrl 填官方立绘直链即可生效；留空则渲染设计卡面（编号 + 姓名 + 台词），
 * 不会出现破图。也可以在「角色仓库」里对单张卡粘贴图片链接，优先级更高。
 */
window.BLINDBOX_DATA = {
  series: [
    { code: 'onepiece', title: '航海王 · 启航', theme: '伟大航路的传说', motif: '⚓' },
    { code: 'xianxia', title: '修真界 · 剑来', theme: '天道崩塌，唯有一剑', motif: '⚔' },
    { code: 'journey', title: '西游 · 取经', theme: '踏实行路，护你周全', motif: '☁' },
  ],

  heroes: [
    { code: 'OP-001', series: 'onepiece', name: '路飞', rarity: 'SSR', title: '草帽海贼团船长', quote: '我是要成为海贼王的男人！', imageUrl: '' },
    { code: 'OP-002', series: 'onepiece', name: '索隆', rarity: 'SR', title: '草帽海贼团剑士', quote: '我要成为世界第一大剑豪！', imageUrl: '' },
    { code: 'OP-003', series: 'onepiece', name: '米霍克', rarity: 'SR', title: '世界第一大剑豪', quote: '我的剑，没有退路。', imageUrl: '' },
    { code: 'OP-004', series: 'onepiece', name: '山治', rarity: 'R', title: '草帽海贼团厨师', quote: '饿肚子的客人，一个都不能少。', imageUrl: '' },
    { code: 'OP-005', series: 'onepiece', name: '罗宾', rarity: 'R', title: '草帽海贼团考古学家', quote: '历史正文，终将揭开。', imageUrl: '' },
    { code: 'OP-006', series: 'onepiece', name: '娜美', rarity: 'N', title: '草帽海贼团航海士', quote: '前路的风向，由我掌控！', imageUrl: '' },
    { code: 'OP-007', series: 'onepiece', name: '乌索普', rarity: 'N', title: '草帽海贼团狙击手', quote: '我可有八千部下！', imageUrl: '' },
    { code: 'OP-008', series: 'onepiece', name: '乔巴', rarity: 'N', title: '草帽海贼团船医', quote: '朵丽儿医娘，我做到了！', imageUrl: '' },

    { code: 'XX-001', series: 'xianxia', name: '陈平安', rarity: 'SSR', title: '剑气长城隐官', quote: '天道崩塌，唯有一剑。', imageUrl: '' },
    { code: 'XX-002', series: 'xianxia', name: '王林', rarity: 'SSR', title: '踏天九桥之主', quote: '我王林，一生不弱于人。', imageUrl: '' },
    { code: 'XX-003', series: 'xianxia', name: '宁姚', rarity: 'SR', title: '剑气长城剑仙', quote: '剑心通明，一往无前。', imageUrl: '' },
    { code: 'XX-004', series: 'xianxia', name: '齐静春', rarity: 'SR', title: '文圣一脉弟子', quote: '天行健，君子以自强不息。', imageUrl: '' },
    { code: 'XX-005', series: 'xianxia', name: '古月方源', rarity: 'R', title: '蛊道修士', quote: '我这一生，只求永生的真实。', imageUrl: '' },
    { code: 'XX-006', series: 'xianxia', name: '刘羡阳', rarity: 'R', title: '小镇少年', quote: '等我回来，请你喝酒。', imageUrl: '' },
    { code: 'XX-007', series: 'xianxia', name: '李宝瓶', rarity: 'N', title: '山崖书院学生', quote: '小师叔说，做人要讲道理。', imageUrl: '' },
    { code: 'XX-008', series: 'xianxia', name: '阮秀', rarity: 'N', title: '铁匠铺少女', quote: '火候到了，剑就成了。', imageUrl: '' },

    { code: 'JY-001', series: 'journey', name: '孙悟空', rarity: 'SSR', title: '齐天大圣', quote: '俺老孙来也！', imageUrl: '' },
    { code: 'JY-002', series: 'journey', name: '二郎神', rarity: 'SSR', title: '灌江口显圣真君', quote: '天眼之下，无处可藏。', imageUrl: '' },
    { code: 'JY-003', series: 'journey', name: '哪吒', rarity: 'SR', title: '三坛海会大神', quote: '我命由我不由天。', imageUrl: '' },
    { code: 'JY-004', series: 'journey', name: '敖丙', rarity: 'SR', title: '东海龙族太子', quote: '一念沧海，一念星河。', imageUrl: '' },
    { code: 'JY-005', series: 'journey', name: '唐僧', rarity: 'R', title: '取经人', quote: '贫僧从东土大唐而来。', imageUrl: '' },
    { code: 'JY-006', series: 'journey', name: '沙僧', rarity: 'N', title: '卷帘大将转世', quote: '踏实行路，护你周全。', imageUrl: '' },
    { code: 'JY-007', series: 'journey', name: '猪八戒', rarity: 'N', title: '天蓬元帅转世', quote: '吃饱了，才有力气闯荡江湖！', imageUrl: '' },
    { code: 'JY-008', series: 'journey', name: '白龙马', rarity: 'N', title: '西海龙宫三太子', quote: '沉默的脚力，也有雷霆。', imageUrl: '' },
  ],

  // 权重按稀有度总量配置，同一稀有度均分到该系列的多张卡
  // 常驻池：N 700 / R 200 / SR 80 / SSR 20 → 70% / 20% / 8% / 2%
  // 限定池：N 580 / R 240 / SR 120 / SSR 60 → 58% / 24% / 12% / 6%
  pools: [
    { id: 1, code: 'OP-STD', series: 'onepiece', name: '常驻 · 启航', price: 990, pityLimit: 50, weights: { N: 700, R: 200, SR: 80, SSR: 20 }, stock: { N: 200, R: 80, SR: 20, SSR: 5 } },
    { id: 2, code: 'OP-EXT', series: 'onepiece', name: '限定 · 尼卡', price: 1500, pityLimit: 40, weights: { N: 580, R: 240, SR: 120, SSR: 60 }, stock: { N: 150, R: 60, SR: 15, SSR: 4 } },
    { id: 3, code: 'XX-STD', series: 'xianxia', name: '常驻 · 剑来', price: 990, pityLimit: 50, weights: { N: 700, R: 200, SR: 80, SSR: 20 }, stock: { N: 200, R: 80, SR: 20, SSR: 5 } },
    { id: 4, code: 'XX-EXT', series: 'xianxia', name: '限定 · 踏天', price: 1500, pityLimit: 40, weights: { N: 580, R: 240, SR: 120, SSR: 60 }, stock: { N: 150, R: 60, SR: 15, SSR: 4 } },
    { id: 5, code: 'JY-STD', series: 'journey', name: '常驻 · 取经', price: 990, pityLimit: 50, weights: { N: 700, R: 200, SR: 80, SSR: 20 }, stock: { N: 200, R: 80, SR: 20, SSR: 5 } },
    { id: 6, code: 'JY-EXT', series: 'journey', name: '限定 · 斗战', price: 1500, pityLimit: 40, weights: { N: 580, R: 240, SR: 120, SSR: 60 }, stock: { N: 150, R: 60, SR: 15, SSR: 4 } },
  ],
};
