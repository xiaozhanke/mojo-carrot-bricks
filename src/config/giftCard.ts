/**
 * 定制乐高礼盒铭牌与 2027 新年纪念卡配置（单处维护，随时可修改称呼、落款与祝福语）
 * - setCode: 20271（2027 新年典藏 01 号）
 */
export const GIFT_CARD_CONFIG = {
  setCode: '20271',
  editionBadge: '冬日典藏',
  title: '卜卜雪人 · 积木工坊',
  subtitle: '10 步立体还原 · 内藏完整卜卜与五月天蓝海星心',
  greeting: '2027 新年快乐',
  blessingLines: [
    '愿新的一年，心里永远有不灭的蓝海星光',
    '也有一颗圆滚滚的小卜卜',
  ],
  footnote: 'BUILT BRICK BY BRICK · WINTER 2027',
} as const;
