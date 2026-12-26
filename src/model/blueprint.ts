import { mergeVoxelsToBricks } from './brickMerger.ts';
import { BRICK_PALETTE, STEP_DEFINITIONS } from './palette.ts';
import {
  BRICK_HEIGHT,
  generateSnowmanVoxels,
  MODEL_CENTER_X,
  MODEL_CENTER_Z,
  STUD_SIZE,
} from './snowmanSculpture.ts';
import type {
  BlueprintValidation,
  Brick,
  BrickColorId,
  BuildStepMeta,
  ModelBlueprint,
} from './types.ts';

export function validateBlueprint(bricks: Brick[]): BlueprintValidation {
  const cellToBrickId = new Map<string, string>();
  let overlapCount = 0;
  let totalVoxels = 0;

  const sizeHistogram: Record<string, number> = {};
  const colorHistogram = Object.keys(BRICK_PALETTE).reduce(
    (acc, key) => {
      acc[key as BrickColorId] = 0;
      return acc;
    },
    {} as Record<BrickColorId, number>,
  );

  for (const b of bricks) {
    const minSide = Math.min(b.w, b.d);
    const maxSide = Math.max(b.w, b.d);
    const sizeKey = `${minSide}×${maxSide}${b.isTile ? ' 平砖' : ''}`;
    sizeHistogram[sizeKey] = (sizeHistogram[sizeKey] ?? 0) + 1;
    colorHistogram[b.color] = (colorHistogram[b.color] ?? 0) + 1;

    for (let dx = 0; dx < b.w; dx++) {
      for (let dz = 0; dz < b.d; dz++) {
        const key = `${b.x + dx},${b.y},${b.z + dz}`;
        if (cellToBrickId.has(key)) {
          overlapCount++;
        } else {
          cellToBrickId.set(key, b.id);
        }
        totalVoxels++;
      }
    }
  }

  const adjacency = new Map<string, Set<string>>();
  for (const b of bricks) {
    adjacency.set(b.id, new Set());
  }

  const dirs: Array<[number, number, number]> = [
    [1, 0, 0], [-1, 0, 0],
    [0, 1, 0], [0, -1, 0],
    [0, 0, 1], [0, 0, -1],
  ];

  for (const [key, id] of cellToBrickId.entries()) {
    const [x, y, z] = key.split(',').map(Number);
    for (const [dx, dy, dz] of dirs) {
      const nb = cellToBrickId.get(`${x + dx},${y + dy},${z + dz}`);
      if (nb && nb !== id) {
        adjacency.get(id)!.add(nb);
      }
    }
  }

  const visited = new Set<string>();
  const queue: string[] = [];
  for (const b of bricks) {
    if (b.y === 0) {
      visited.add(b.id);
      queue.push(b.id);
    }
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const nb of adjacency.get(curr) ?? []) {
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push(nb);
      }
    }
  }

  const disconnectedBrickIds = bricks
    .filter((b) => !visited.has(b.id))
    .map((b) => b.id);

  return {
    valid: overlapCount === 0 && disconnectedBrickIds.length === 0,
    overlapCount,
    disconnectedBrickIds,
    totalVoxels,
    totalBricks: bricks.length,
    sizeHistogram,
    colorHistogram,
  };
}

let cachedBlueprint: ModelBlueprint | null = null;

/** 获取缓存后的卜卜雪人 3D 积木场景蓝图 */
export function getSnowmanBlueprint(): ModelBlueprint {
  if (cachedBlueprint) return cachedBlueprint;

  const voxels = generateSnowmanVoxels();
  const bricks = mergeVoxelsToBricks(voxels);
  const validation = validateBlueprint(bricks);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const b of bricks) {
    minX = Math.min(minX, b.x);
    maxX = Math.max(maxX, b.x + b.w);
    minY = Math.min(minY, b.y);
    maxY = Math.max(maxY, b.y + 1);
    minZ = Math.min(minZ, b.z);
    maxZ = Math.max(maxZ, b.z + b.d);
  }

  const stepCounts = new Map<number, { bricks: number; voxels: number }>();
  for (const b of bricks) {
    const entry = stepCounts.get(b.stepId) ?? { bricks: 0, voxels: 0 };
    entry.bricks += 1;
    entry.voxels += b.w * b.d;
    stepCounts.set(b.stepId, entry);
  }

  const steps: BuildStepMeta[] = STEP_DEFINITIONS.map((def) => {
    const stats = stepCounts.get(def.id) ?? { bricks: 0, voxels: 0 };
    return {
      ...def,
      brickCount: stats.bricks,
      voxelCount: stats.voxels,
    };
  });

  const centerX = MODEL_CENTER_X * STUD_SIZE;
  const centerY = ((minY + maxY) * 0.46) * BRICK_HEIGHT;
  const centerZ = MODEL_CENTER_Z * STUD_SIZE;

  cachedBlueprint = {
    name: '卜卜雪人 · 初雪积木工坊',
    studSize: STUD_SIZE,
    brickHeight: BRICK_HEIGHT,
    center: [centerX, centerY, centerZ],
    bounds: { minX, maxX, minY, maxY, minZ, maxZ },
    steps,
    bricks,
    validation,
  };

  return cachedBlueprint;
}
