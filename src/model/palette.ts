import type { BrickColorId, BuildStepId } from './types.ts';

export interface BrickMaterialSpec {
  id: BrickColorId;
  label: string;
  hex: string;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  metalness?: number;
}

/**
 * 精准取色自卜卜雪人与原版卜卜的纯净冬日 ABS 积木色板
 */
export const BRICK_PALETTE: Record<BrickColorId, BrickMaterialSpec> = {
  snow_white: {
    id: 'snow_white',
    label: '初雪纯白',
    hex: '#F6F8FC',
    roughness: 0.28,
    clearcoat: 0.28,
    clearcoatRoughness: 0.26,
  },
  snow_shade: {
    id: 'snow_shade',
    label: '微霜浅蓝白',
    hex: '#DDE7F2',
    roughness: 0.3,
    clearcoat: 0.25,
    clearcoatRoughness: 0.28,
  },
  carrot_orange: {
    id: 'carrot_orange',
    label: '卜卜亮橘',
    hex: '#EA580C',
    roughness: 0.21,
    clearcoat: 0.46,
    clearcoatRoughness: 0.17,
  },
  hat_rib_orange: {
    id: 'hat_rib_orange',
    label: '暖橘罗纹',
    hex: '#C44509',
    roughness: 0.32,
    clearcoat: 0.24,
    clearcoatRoughness: 0.28,
  },
  eye_white: {
    id: 'eye_white',
    label: '高光瓷白',
    hex: '#FFFFFF',
    roughness: 0.16,
    clearcoat: 0.5,
    clearcoatRoughness: 0.14,
  },
  mayday_blue: {
    id: 'mayday_blue',
    label: '五月天宝蓝',
    hex: '#0E5FE0',
    roughness: 0.15,
    clearcoat: 0.68,
    clearcoatRoughness: 0.11,
  },
  mouth_black: {
    id: 'mouth_black',
    label: '炭黑积木',
    hex: '#1D2028',
    roughness: 0.32,
    clearcoat: 0.26,
    clearcoatRoughness: 0.24,
  },
  leaf_green: {
    id: 'leaf_green',
    label: '嫩叶草绿',
    hex: '#58B922',
    roughness: 0.24,
    clearcoat: 0.36,
    clearcoatRoughness: 0.22,
  },
  leaf_dark: {
    id: 'leaf_dark',
    label: '苍翠叶绿',
    hex: '#3A8D18',
    roughness: 0.26,
    clearcoat: 0.34,
    clearcoatRoughness: 0.24,
  },
  twig_brown: {
    id: 'twig_brown',
    label: '栗木树枝棕',
    hex: '#9C541E',
    roughness: 0.36,
    clearcoat: 0.18,
    clearcoatRoughness: 0.32,
  },
  stitch_yellow: {
    id: 'stitch_yellow',
    label: '针脚明黄',
    hex: '#F6CA38',
    roughness: 0.2,
    clearcoat: 0.45,
    clearcoatRoughness: 0.18,
  },
  core_blue: {
    id: 'core_blue',
    label: '内构应援蓝',
    hex: '#1971E5',
    roughness: 0.24,
    clearcoat: 0.52,
    clearcoatRoughness: 0.18,
  },
  core_cyan: {
    id: 'core_cyan',
    label: '内构荧光青',
    hex: '#38B6FF',
    roughness: 0.24,
    clearcoat: 0.48,
    clearcoatRoughness: 0.2,
  },
  core_gold: {
    id: 'core_gold',
    label: '内构星海金',
    hex: '#F4C144',
    roughness: 0.22,
    clearcoat: 0.55,
    clearcoatRoughness: 0.16,
  },
};

export interface StepDefinition {
  id: BuildStepId;
  title: string;
  subtitle: string;
  storyNote?: string;
  explodeDir: [number, number, number];
  subAssemblyOffset?: [number, number, number];
}

/** 10 步纯净语义组装顺序（先亲手拼出 100% 完整原版卜卜，再层层穿上纯白雪人外套） */
export const STEP_DEFINITIONS: StepDefinition[] = [
  {
    id: 1,
    title: '纯白初雪底座',
    subtitle: '圆润对称的纯白积雪展台与微霜边沿',
    storyNote: '在 2027 的第一场雪里，搭起一方安静的白',
    explodeDir: [0, -2.2, 0],
  },
  {
    id: 2,
    title: '五月天蓝海星心',
    subtitle: '阶梯星海应援舞台与胸腹立体金色星心',
    storyNote: '藏进雪人心底的，是永不熄灭的蓝海与星光',
    explodeDir: [0, 0, -0.5],
  },
  {
    id: 3,
    title: '完整卜卜机身',
    subtitle: '圆滚滚胖团子形亮橘色胡萝卜全身外壳',
    storyNote: '原来雪人心里，藏着一整颗圆滚滚的胖卜卜',
    explodeDir: [0, 0.2, 0.2],
  },
  {
    id: 4,
    title: '卜卜蓝瞳与猫猫嘴',
    subtitle: '白框五月天蓝大眼与经典黑色波浪猫猫嘴',
    storyNote: '眼睛里盛着一片宝蓝，嘴角弯成最乖的弧度',
    explodeDir: [0, 0.2, 3.6],
  },
  {
    id: 5,
    title: '三片饱满鲜绿萝卜缨',
    subtitle: '细叶柄收腰的三片立体舒展嫩绿胡萝卜叶',
    storyNote: '第一幕达成！完整卜卜登场，接下来为它披上初雪外套',
    explodeDir: [0, 3.6, 0.2],
  },
  {
    id: 6,
    title: '滚圆下雪球外套',
    subtitle: '为胖卜卜穿上半身软糯纯白下雪球外壳',
    storyNote: '把软绵绵的初雪团在身上，暖呼呼过冬天',
    explodeDir: [0, -0.8, -1.6],
  },
  {
    id: 7,
    title: '胸前橘色双纽扣',
    subtitle: '带明黄十字针脚的两颗亮橘小圆扣',
    storyNote: '扣上两颗暖橘小扣，把冬日冷风挡在门外',
    explodeDir: [0, -0.2, 4.2],
  },
  {
    id: 8,
    title: '左右分叉树枝手',
    subtitle: '对称上扬的栗木色纤细 Y 型分叉小手',
    storyNote: '举起两只小树枝，向 2027 挥手打招呼',
    explodeDir: [0, 0.3, 0.2],
    subAssemblyOffset: [0, 3.8, 3.6],
  },
  {
    id: 9,
    title: '纯白雪帽头罩',
    subtitle: '严丝合缝包裹圆头并留出橘脸窗口的蓬松雪帽',
    storyNote: '戴上蓬松白雪帽兜，只露出一张元气橘子脸',
    explodeDir: [0, 1.8, -1.4],
  },
  {
    id: 10,
    title: '歪戴橘色毛线帽',
    subtitle: '右后斜戴的罗纹灯芯绒质感小橘帽（可摘）',
    storyNote: '歪戴上小橘帽——2027，也要和五月天与卜卜好好过冬天',
    explodeDir: [2.4, 3.2, -1.2],
    subAssemblyOffset: [3.6, 4.8, -3.2],
  },
];
