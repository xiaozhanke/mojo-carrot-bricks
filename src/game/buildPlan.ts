import type { Brick, BrickColorId, BuildStepId, ModelBlueprint } from '../model/types.ts';

/** 托盘内聚合的一组同色同规格零件 */
export interface TrayPartGroup {
  key: string;
  color: BrickColorId;
  w: number;
  d: number;
  isTile: boolean;
  /** 本小节内属于该规格的全部砖块 ID（按放置顺序排列） */
  brickIds: string[];
}

/** 单个可交互施工小节 */
export interface BuildSubStep {
  /** 全局小节索引（0-based） */
  index: number;
  stepId: BuildStepId;
  stepTitle: string;
  stepSubtitle: string;
  /** 所在大步内的第几小节（1-based） */
  partIndexInStep: number;
  /** 所在大步共有多少小节 */
  partTotalInStep: number;
  /** 本小节涵盖的网格层高范围 */
  minY: number;
  maxY: number;
  /** 本小节包含的所有砖块（已按从底层到高层排序） */
  bricks: Brick[];
  /** 本小节托盘零件分组 */
  trayGroups: TrayPartGroup[];
  /** 推荐相机视角，便于切换施工区域时柔顺引导 */
  recommendedCamera: 'hero' | 'front' | 'side' | 'back';
}

export interface BuildPlan {
  totalBricks: number;
  subSteps: BuildSubStep[];
  brickToSubStep: Map<string, number>;
}

/** 托盘零件规格唯一键（忽略 90° 旋转差异，例如 2×4 与 4×2 归为同一零件规格） */
export function getPartGroupKey(brick: Pick<Brick, 'color' | 'w' | 'd' | 'isTile'>): string {
  const minS = Math.min(brick.w, brick.d);
  const maxS = Math.max(brick.w, brick.d);
  return `${brick.color}|${minS}x${maxS}|${brick.isTile ? 'T' : 'B'}`;
}

function getRecommendedCameraForStep(stepId: BuildStepId): BuildSubStep['recommendedCamera'] {
  switch (stepId) {
    case 4: // 卜卜蓝瞳与猫猫嘴
    case 7: // 胸前橘色双纽扣
    case 8: // 左右分叉树枝手
      return 'front';
    case 10: // 歪戴橘色毛线帽
      return 'back';
    default:
      return 'hero';
  }
}

/**
 * 将 10 个语义大步（2,122 块砖）按网格高度层 y 划分为视野干净、零悬空的施工小节：
 * - 严格保持从底层到高层的物理顺序，大层自动按空间顺序平分为紧凑批（约 18~36 块/节），避免满屏虚影重叠；
 * - 100% 覆盖蓝图中的每一块砖，零遗漏、零重复。
 */
export function createBuildPlan(blueprint: ModelBlueprint): BuildPlan {
  const MAX_BRICKS_PER_SUBSTEP = 36;
  const TARGET_MERGE_LIMIT = 28;

  const subSteps: BuildSubStep[] = [];
  const brickToSubStep = new Map<string, number>();

  for (const stepMeta of blueprint.steps) {
    const stepBricks = blueprint.bricks
      .filter((b) => b.stepId === stepMeta.id)
      .sort((a, b) => {
        if (a.y !== b.y) return a.y - b.y;
        if (a.z !== b.z) return a.z - b.z;
        return a.x - b.x;
      });

    if (stepBricks.length === 0) continue;

    const byLayer = new Map<number, Brick[]>();
    for (const b of stepBricks) {
      let arr = byLayer.get(b.y);
      if (!arr) {
        arr = [];
        byLayer.set(b.y, arr);
      }
      arr.push(b);
    }

    const sortedLayers = Array.from(byLayer.keys()).sort((a, b) => a - b);
    const chunks: Brick[][] = [];
    let currentChunk: Brick[] = [];

    for (const y of sortedLayers) {
      const layerBricks = byLayer.get(y)!;

      if (layerBricks.length > MAX_BRICKS_PER_SUBSTEP) {
        if (currentChunk.length > 0) {
          chunks.push(currentChunk);
          currentChunk = [];
        }
        const batchCount = Math.ceil(layerBricks.length / MAX_BRICKS_PER_SUBSTEP);
        const batchSize = Math.ceil(layerBricks.length / batchCount);
        for (let i = 0; i < layerBricks.length; i += batchSize) {
          chunks.push(layerBricks.slice(i, i + batchSize));
        }
        continue;
      }

      if (
        currentChunk.length > 0 &&
        currentChunk.length + layerBricks.length > TARGET_MERGE_LIMIT
      ) {
        chunks.push(currentChunk);
        currentChunk = [];
      }
      currentChunk.push(...layerBricks);
    }

    if (currentChunk.length > 0) {
      if (
        chunks.length > 0 &&
        currentChunk.length <= 6 &&
        chunks[chunks.length - 1].length + currentChunk.length <= 38
      ) {
        chunks[chunks.length - 1].push(...currentChunk);
      } else {
        chunks.push(currentChunk);
      }
    }

    const partTotalInStep = chunks.length;
    const recommendedCamera = getRecommendedCameraForStep(stepMeta.id);

    chunks.forEach((chunkBricks, idxInStep) => {
      const globalIndex = subSteps.length;
      let minY = Infinity;
      let maxY = -Infinity;

      const groupMap = new Map<string, TrayPartGroup>();

      for (const b of chunkBricks) {
        brickToSubStep.set(b.id, globalIndex);
        if (b.y < minY) minY = b.y;
        if (b.y > maxY) maxY = b.y;

        const key = getPartGroupKey(b);
        let group = groupMap.get(key);
        if (!group) {
          group = {
            key,
            color: b.color,
            w: Math.min(b.w, b.d),
            d: Math.max(b.w, b.d),
            isTile: b.isTile,
            brickIds: [],
          };
          groupMap.set(key, group);
        }
        group.brickIds.push(b.id);
      }

      const trayGroups = Array.from(groupMap.values()).sort((a, b) => {
        if (b.brickIds.length !== a.brickIds.length) {
          return b.brickIds.length - a.brickIds.length;
        }
        return b.w * b.d - a.w * a.d;
      });

      subSteps.push({
        index: globalIndex,
        stepId: stepMeta.id,
        stepTitle: stepMeta.title,
        stepSubtitle: stepMeta.subtitle,
        partIndexInStep: idxInStep + 1,
        partTotalInStep,
        minY,
        maxY,
        bricks: chunkBricks,
        trayGroups,
        recommendedCamera,
      });
    });
  }

  return {
    totalBricks: blueprint.bricks.length,
    subSteps,
    brickToSubStep,
  };
}
