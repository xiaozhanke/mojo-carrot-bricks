/** 积木颜色键值 */
export type BrickColorId =
  | 'snow_white'       // 纯白雪球外壳与积雪地台
  | 'snow_shade'       // 淡冷冰白（底座雪丘边缘柔和阴影层次）
  | 'carrot_orange'    // 卜卜标志亮胡萝卜橘（机身、纽扣、橘帽主色）
  | 'hat_rib_orange'   // 略深暖橘（毛线帽罗纹纹理）
  | 'eye_white'        // 纯净亮白（大眼白框）
  | 'mayday_blue'      // 五月天应援宝蓝（卜卜标志蓝瞳）
  | 'mouth_black'      // 炭黑（经典波浪猫猫嘴）
  | 'leaf_green'       // 鲜嫩胡萝卜叶绿（头顶三片萝卜缨）
  | 'leaf_dark'        // 苍翠深绿（萝卜缨叶柄层次）
  | 'twig_brown'       // 暖栗树枝棕（左右分叉树枝小手）
  | 'stitch_yellow'    // 暖明黄（橘色纽扣中心十字绣线）
  | 'core_blue'        // 内构：五月天应援蓝海主骨架
  | 'core_cyan'        // 内构：星海荧光青蓝横梁
  | 'core_gold';       // 内构：舞台暖金星心彩蛋

/** 语义拼搭步骤编号（1~10：先拼出完整原版卜卜，再层层穿上纯白雪人外套） */
export type BuildStepId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

/** 单个网格体素定义 */
export interface VoxelCell {
  x: number;
  y: number;
  z: number;
  color: BrickColorId;
  stepId: BuildStepId;
  /** 是否使用顶部无凸点的光面平砖（Tile）表现平滑细节 */
  isTile?: boolean;
  /** 是否禁止与邻居合并（保留独立特征砖缝，例如纽扣中心黄线） */
  noMerge?: boolean;
}

/** 合并后的标准积木砖块 */
export interface Brick {
  id: string;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  color: BrickColorId;
  stepId: BuildStepId;
  isTile: boolean;
}

/** 拼搭步骤元信息 */
export interface BuildStepMeta {
  id: BuildStepId;
  title: string;
  subtitle: string;
  /** 里程碑短注脚（克制呈现冬日初雪与五月天/卜卜彩蛋情绪） */
  storyNote?: string;
  explodeDir: [number, number, number];
  /** 若配置偏移，则该步作为独立悬浮子装配体拼装，完工后自动滑入扣紧 */
  subAssemblyOffset?: [number, number, number];
  brickCount: number;
  voxelCount: number;
}

/** 蓝图结构校验报告 */
export interface BlueprintValidation {
  valid: boolean;
  overlapCount: number;
  disconnectedBrickIds: string[];
  totalVoxels: number;
  totalBricks: number;
  sizeHistogram: Record<string, number>;
  colorHistogram: Record<BrickColorId, number>;
}

/** 完整的卜卜雪人 3D 积木蓝图 */
export interface ModelBlueprint {
  name: string;
  studSize: number;
  brickHeight: number;
  center: [number, number, number];
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  };
  steps: BuildStepMeta[];
  bricks: Brick[];
  validation: BlueprintValidation;
}
