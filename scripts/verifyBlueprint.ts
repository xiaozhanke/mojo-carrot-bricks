import { getSnowmanBlueprint } from '../src/model/blueprint.ts';
import { BRICK_PALETTE } from '../src/model/palette.ts';
import { CARROT_BOTTOM_Y, SNOWMAN_CX } from '../src/model/snowmanSculpture.ts';
import type { Brick, BrickColorId } from '../src/model/types.ts';

const bp = getSnowmanBlueprint();
const { validation, steps, bricks } = bp;

const dirs6: Array<[number, number, number]> = [
  [1, 0, 0], [-1, 0, 0],
  [0, 1, 0], [0, -1, 0],
  [0, 0, 1], [0, 0, -1],
];

/** 1. 逐步骤单调可构建性校验（1~11 每步拼完累计悬空必须为 0） */
const stepFloatingCounts: Array<{ stepId: number; title: string; floating: number }> = [];
let maxStepFloating = 0;

for (let maxStep = 1; maxStep <= steps.length; maxStep++) {
  const sub = bricks.filter((b) => b.stepId <= maxStep);
  const cellToId = new Map<string, string>();
  for (const b of sub) {
    for (let dx = 0; dx < b.w; dx++) {
      for (let dz = 0; dz < b.d; dz++) {
        cellToId.set(`${b.x + dx},${b.y},${b.z + dz}`, b.id);
      }
    }
  }
  const adj = new Map<string, Set<string>>(sub.map((b) => [b.id, new Set()]));
  for (const [k, id] of cellToId) {
    const [x, y, z] = k.split(',').map(Number);
    for (const [dx, dy, dz] of dirs6) {
      const nb = cellToId.get(`${x + dx},${y + dy},${z + dz}`);
      if (nb && nb !== id) adj.get(id)!.add(nb);
    }
  }
  const vis = new Set<string>();
  const q: string[] = [];
  for (const b of sub) {
    if (b.y === 0) {
      vis.add(b.id);
      q.push(b.id);
    }
  }
  while (q.length > 0) {
    const c = q.shift()!;
    for (const n of adj.get(c) ?? []) {
      if (!vis.has(n)) {
        vis.add(n);
        q.push(n);
      }
    }
  }
  const floating = sub.filter((b) => !vis.has(b.id)).length;
  maxStepFloating = Math.max(maxStepFloating, floating);
  stepFloatingCounts.push({
    stepId: maxStep,
    title: steps[maxStep - 1].title,
    floating,
  });
}

/** 2. 实体级乐高垂直颗粒咬合校验 + 光面平砖叠压校验 */
const allCells = new Map<string, Brick>();
for (const b of bricks) {
  for (let dx = 0; dx < b.w; dx++) {
    for (let dz = 0; dz < b.d; dz++) {
      allCells.set(`${b.x + dx},${b.y},${b.z + dz}`, b);
    }
  }
}

const sideOnlyBricks: Brick[] = [];
let tileCoveredAbove = 0;
const verticalAdj = new Map<string, Set<string>>(bricks.map((b) => [b.id, new Set()]));

for (const b of bricks) {
  let hasBelow = false;
  let hasAbove = false;
  for (let dx = 0; dx < b.w; dx++) {
    for (let dz = 0; dz < b.d; dz++) {
      const below = allCells.get(`${b.x + dx},${b.y - 1},${b.z + dz}`);
      const above = allCells.get(`${b.x + dx},${b.y + 1},${b.z + dz}`);
      if (below) {
        hasBelow = true;
        if (below.id !== b.id) verticalAdj.get(b.id)!.add(below.id);
      }
      if (above) {
        hasAbove = true;
        if (above.id !== b.id) verticalAdj.get(b.id)!.add(above.id);
        if (b.isTile) tileCoveredAbove++;
      }
    }
  }
  if (b.y > 0 && !hasBelow && !hasAbove) {
    sideOnlyBricks.push(b);
  }
}

const vVis = new Set<string>();
const vQueue: string[] = [];
for (const b of bricks) {
  if (b.y === 0) {
    vVis.add(b.id);
    vQueue.push(b.id);
  }
}
while (vQueue.length > 0) {
  const curr = vQueue.shift()!;
  for (const nb of verticalAdj.get(curr) ?? []) {
    if (!vVis.has(nb)) {
      vVis.add(nb);
      vQueue.push(nb);
    }
  }
}

/** 3. 对称步骤校验（步骤 1~9 全部 100% 镜像对称，仅步骤 10 歪戴小橘帽非对称） */
const symBricks = bricks.filter((b) => b.stepId >= 1 && b.stepId <= 9);
const brickKeySet = new Set(
  symBricks.map((b) => [b.x, b.y, b.z, b.w, b.d, b.color, b.stepId, b.isTile].join('|')),
);
const asymBricks = symBricks.filter((b) => {
  const mx = SNOWMAN_CX * 2 - (b.x + b.w - 1);
  const key = [mx, b.y, b.z, b.w, b.d, b.color, b.stepId, b.isTile].join('|');
  return !brickKeySet.has(key);
});

/** 4. 穿雪人装外表面密封性校验：0 内构砖外露 & 0 内部卜卜机身砖从雪人背面/侧面漏出 */
const minX = bp.bounds.minX - 1;
const maxX = bp.bounds.maxX + 1;
const minY = -1;
const maxY = bp.bounds.maxY + 1;
const minZ = bp.bounds.minZ - 1;
const maxZ = bp.bounds.maxZ + 1;
const outsideAir = new Set<string>();
const airQueue: Array<[number, number, number]> = [[minX, maxY, minZ]];
outsideAir.add(`${minX},${maxY},${minZ}`);
while (airQueue.length > 0) {
  const [cx, cy, cz] = airQueue.shift()!;
  for (const [dx, dy, dz] of dirs6) {
    const nx = cx + dx;
    const ny = cy + dy;
    const nz = cz + dz;
    if (nx < minX || nx > maxX || ny < minY || ny > maxY || nz < minZ || nz > maxZ) continue;
    const nk = `${nx},${ny},${nz}`;
    if (outsideAir.has(nk) || allCells.has(nk)) continue;
    outsideAir.add(nk);
    airQueue.push([nx, ny, nz]);
  }
}

const exposedCoreBricks = bricks.filter((b) => {
  if (!b.color.startsWith('core_')) return false;
  for (let dx = 0; dx < b.w; dx++) {
    for (let dz = 0; dz < b.d; dz++) {
      for (const [ox, oy, oz] of dirs6) {
        if (outsideAir.has(`${b.x + dx + ox},${b.y + oy},${b.z + dz + oz}`)) {
          return true;
        }
      }
    }
  }
  return false;
});

// 检查内部卜卜机身（stepId = 3）有没有从雪人外套的背面/侧面/腰部意外漏色（正面脸窗 z >= 19 除外）
const leakedCarrotBodyBricks = bricks.filter((b) => {
  if (b.stepId !== 3) return false;
  for (let dx = 0; dx < b.w; dx++) {
    for (let dz = 0; dz < b.d; dz++) {
      const vx = b.x + dx;
      const vz = b.z + dz;
      // 正面脸窗允许露出亮橘脸蛋
      if (vz >= 19 && b.y >= 18 && b.y <= 31 && vx >= 9 && vx <= 23) continue;
      for (const [ox, oy, oz] of dirs6) {
        if (outsideAir.has(`${vx + ox},${b.y + oy},${vz + oz}`)) {
          return true;
        }
      }
    }
  }
  return false;
});

/** 5. 独立原版卜卜态自检（脱下雪人装：仅保留步骤 3/4/5 与腹中蓝海星心 step2@y>=16） */
const standaloneCarrotBricks = bricks.filter(
  (b) =>
    b.stepId === 3 ||
    b.stepId === 4 ||
    b.stepId === 5 ||
    (b.stepId === 2 && b.y >= CARROT_BOTTOM_Y),
);
const carrotCellToBrick = new Map<string, Brick>();
for (const b of standaloneCarrotBricks) {
  for (let dx = 0; dx < b.w; dx++) {
    for (let dz = 0; dz < b.d; dz++) {
      carrotCellToBrick.set(`${b.x + dx},${b.y},${b.z + dz}`, b);
    }
  }
}
const cAdj = new Map<string, Set<string>>(standaloneCarrotBricks.map((b) => [b.id, new Set()]));
for (const [k, b] of carrotCellToBrick) {
  const [x, y, z] = k.split(',').map(Number);
  for (const [dx, dy, dz] of dirs6) {
    const nb = carrotCellToBrick.get(`${x + dx},${y + dy},${z + dz}`);
    if (nb && nb.id !== b.id) cAdj.get(b.id)!.add(nb.id);
  }
}
const cVis = new Set<string>();
const cQueue: string[] = [];
for (const b of standaloneCarrotBricks) {
  if (b.y === CARROT_BOTTOM_Y) {
    cVis.add(b.id);
    cQueue.push(b.id);
  }
}
while (cQueue.length > 0) {
  const curr = cQueue.shift()!;
  for (const nb of cAdj.get(curr) ?? []) {
    if (!cVis.has(nb)) {
      cVis.add(nb);
      cQueue.push(nb);
    }
  }
}
const standaloneFloating = standaloneCarrotBricks.filter((b) => !cVis.has(b.id)).length;

// 独立卜卜外部空气 BFS（独立态平坐于雪地底座 y = CARROT_BOTTOM_Y 之上，不向底面以下穿风），确保腹中星心 0 外露！
const carrotAir = new Set<string>();
const cAirQ: Array<[number, number, number]> = [[minX, maxY, minZ]];
carrotAir.add(`${minX},${maxY},${minZ}`);
while (cAirQ.length > 0) {
  const [cx, cy, cz] = cAirQ.shift()!;
  for (const [dx, dy, dz] of dirs6) {
    const nx = cx + dx;
    const ny = cy + dy;
    const nz = cz + dz;
    if (nx < minX || nx > maxX || ny < CARROT_BOTTOM_Y || ny > maxY || nz < minZ || nz > maxZ) continue;
    const nk = `${nx},${ny},${nz}`;
    if (carrotAir.has(nk) || carrotCellToBrick.has(nk)) continue;
    carrotAir.add(nk);
    cAirQ.push([nx, ny, nz]);
  }
}
const standaloneExposedCore = standaloneCarrotBricks.filter((b) => {
  if (!b.color.startsWith('core_')) return false;
  for (let dx = 0; dx < b.w; dx++) {
    for (let dz = 0; dz < b.d; dz++) {
      for (const [ox, oy, oz] of dirs6) {
        if (carrotAir.has(`${b.x + dx + ox},${b.y + oy},${b.z + dz + oz}`)) {
          return true;
        }
      }
    }
  }
  return false;
}).length;

/** 6. 小橘帽与绿叶间隙自检（步骤 10 与步骤 5 26 邻域零接触） */
const leafCellSet = new Set<string>();
for (const b of bricks) {
  if (b.stepId !== 5) continue;
  for (let dx = 0; dx < b.w; dx++) {
    for (let dz = 0; dz < b.d; dz++) {
      leafCellSet.add(`${b.x + dx},${b.y},${b.z + dz}`);
    }
  }
}
let hatLeafTouchCount = 0;
for (const b of bricks) {
  if (b.stepId !== 10) continue;
  for (let dx = 0; dx < b.w; dx++) {
    for (let dz = 0; dz < b.d; dz++) {
      const hx = b.x + dx;
      const hy = b.y;
      const hz = b.z + dz;
      let hit = false;
      for (let ox = -1; ox <= 1 && !hit; ox++) {
        for (let oy = -1; oy <= 1 && !hit; oy++) {
          for (let oz = -1; oz <= 1 && !hit; oz++) {
            if (leafCellSet.has(`${hx + ox},${hy + oy},${hz + oz}`)) {
              hit = true;
            }
          }
        }
      }
      if (hit) hatLeafTouchCount++;
    }
  }
}

const allPassed =
  validation.valid &&
  maxStepFloating === 0 &&
  sideOnlyBricks.length === 0 &&
  tileCoveredAbove === 0 &&
  asymBricks.length === 0 &&
  exposedCoreBricks.length === 0 &&
  leakedCarrotBodyBricks.length === 0 &&
  standaloneFloating === 0 &&
  standaloneExposedCore === 0 &&
  hatLeafTouchCount === 0;

console.log('=== 卜卜雪人（内藏完整原版卜卜）双形态蓝图自检报告 ===');
console.log(`总计体素数: ${validation.totalVoxels}`);
console.log(`合砖后总数: ${validation.totalBricks} 块 (其中独立原版卜卜含内核共 ${standaloneCarrotBricks.length} 块)`);
console.log(`平均合砖比: ${(validation.totalVoxels / validation.totalBricks).toFixed(2)} 体素/砖`);
console.log(`空间重叠数: ${validation.overlapCount}`);
console.log(`全模悬空孤砖数: ${validation.disconnectedBrickIds.length}`);
console.log(`逐步骤最大中途悬空数: ${maxStepFloating}`);
console.log(`纯侧面无上下咬合砖数: ${sideOnlyBricks.length}`);
console.log(
  `纯垂直颗粒咬合连通率(无胶水): ${vVis.size} / ${bricks.length} (${((vVis.size * 100) / bricks.length).toFixed(1)}%)`,
);
console.log(`光面平砖(Tile)上方叠砖数: ${tileCoveredAbove}`);
console.log(`主体对称步非对称砖数: ${asymBricks.length} / ${symBricks.length}`);
console.log(`雪人态蓝海内构外露砖数: ${exposedCoreBricks.length}`);
console.log(`雪人外套侧面/背面漏橘砖数: ${leakedCarrotBodyBricks.length}`);
console.log(`独立原版卜卜悬空砖数: ${standaloneFloating} | 内核外露砖数: ${standaloneExposedCore}`);
console.log(`小橘帽与绿叶接触格数(26邻域): ${hatLeafTouchCount}`);
console.log(`综合校验结果: ${allPassed ? 'PASS' : 'FAIL'}`);

console.log('\n--- 10 步零件分布与中途悬空检查 ---');
for (let i = 0; i < steps.length; i++) {
  const s = steps[i];
  const fl = stepFloatingCounts[i].floating;
  console.log(
    `步骤 ${String(s.id).padStart(2, '0')} | ${s.title.padEnd(10, '　')} | ${String(s.brickCount).padStart(3)} 块砖 (${String(s.voxelCount).padStart(4)} 格) | 累计悬空: ${fl}`,
  );
}

console.log('\n--- 配色分布 ---');
(Object.entries(validation.colorHistogram) as Array<[BrickColorId, number]>)
  .filter(([, count]) => count > 0)
  .sort((a, b) => b[1] - a[1])
  .forEach(([colorId, count]) => {
    console.log(`  ${BRICK_PALETTE[colorId].label} (${colorId}): ${count} 块`);
  });

if (leakedCarrotBodyBricks.length > 0) {
  console.error(
    '\n雪人外套漏橘砖示例:',
    leakedCarrotBodyBricks
      .slice(0, 10)
      .map((b) => `${b.id}(y=${b.y},x=${b.x}..${b.x + b.w - 1},z=${b.z}..${b.z + b.d - 1})`),
  );
}
if (sideOnlyBricks.length > 0) {
  console.error(
    '\n纯侧贴砖示例:',
    sideOnlyBricks.slice(0, 10).map((b) => `${b.id}(s${b.stepId},y=${b.y},${b.x},${b.z},${b.w}x${b.d})`),
  );
}
if (exposedCoreBricks.length > 0) {
  console.error(
    '\n内构外露砖示例:',
    exposedCoreBricks.slice(0, 10).map((b) => `${b.id}(s${b.stepId},y=${b.y},${b.x},${b.z})`),
  );
}

if (!allPassed) {
  process.exit(1);
}
