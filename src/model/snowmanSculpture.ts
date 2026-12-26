import type { BrickColorId, BuildStepId, VoxelCell } from './types.ts';

/**
 * 典藏级双层套娃积木蓝图（2-Plate 精细层高，实体可拼装级垂直咬合结构）：
 * - 精准还原原版卜卜「圆滚滚胖团子」比例：宽 ~19 格 × 高 18 层（14.4 物理高，高宽比 0.77:1 矮胖糯米水滴），
 *   配合饱满的 4×6 白框五月天宝蓝大眼与猫猫嘴，双颊与额头留白丰盈，五官完全贴合自然曲面无凸嘴台阶；
 * - 外层严丝合缝包裹纯白双球雪人绒毛外套（下雪球、双橘色纽扣、分叉树枝手、立体雪帽头罩与歪戴小橘帽）；
 * - 赏玩时支持一键「脱下雪人装」，完整胖圆原版卜卜顺滑坐落于西湖初雪底座正中央！
 */
export const STUD_SIZE = 1.0;
export const BRICK_HEIGHT = 0.8;

/** 卜卜雪人对称中心（整数坐标，镜像规则 x -> 32 - x） */
export const SNOWMAN_CX = 16;
export const SNOWMAN_CZ = 14;

/** 内部完整卜卜的垂直边界（y = 15..32 共 18 层 = 14.4 物理高；脱下雪人装后坐落至 y = 2） */
export const CARROT_BOTTOM_Y = 15;
export const CARROT_TOP_Y = 32;
export const CARROT_BASE_GROUND_Y = 2;

/** 物理视觉中心：精确对齐卜卜雪人正中对称轴 */
export const MODEL_CENTER_X = SNOWMAN_CX + 0.5;
export const MODEL_CENTER_Z = SNOWMAN_CZ + 0.5;

// 外层下雪球（软糯圆胖肚皮：宽 ~27.6 格）
const LOWER_CY = 10.8;
const LOWER_RX = 13.8;
const LOWER_RY = 9.0;
const LOWER_RZ = 12.6;

// 外层上雪球（蓬松圆润雪帽头：宽 ~24.0 格，头身比 0.87）
const UPPER_CY = 24.8;
const UPPER_RX = 12.0;
const UPPER_RY = 8.8;
const UPPER_RZ = 11.4;

// 内部完整原版卜卜中心（微前移 0.6 格贴近雪帽脸窗，背后保留饱满纯白雪壳）
const CARROT_CZ = 14.6;

function keyOf(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

/**
 * 内部完整原版卜卜「胖团子水滴」轮廓（y = 15..32，高 14.4 × 宽 19.0，高宽比 0.76 : 1）
 * 严格对标官方圆胖公仔：底面平实稳坐、中下宽胖鼓胀、眼周双颊丰满、头顶柔和圆弧收拢
 */
function carrotProfileRadii(y: number): { rx: number; rz: number } | null {
  if (y < CARROT_BOTTOM_Y || y > CARROT_TOP_Y) return null;
  const u = (y - CARROT_BOTTOM_Y) / (CARROT_TOP_Y - CARROT_BOTTOM_Y);

  let scale: number;
  if (u < 0.34) {
    // 底部圆胖平坐（u = 0 时保持 0.76 宽底盘，圆墩墩坐稳在雪地上）
    const t = (0.34 - u) / 0.34;
    scale = 1.0 - 0.24 * t * t;
  } else {
    // 中上部饱满圆弧（指数 2.15 让双颊鼓润不显瘦削，顶部圆滑衔接三片绿叶柄）
    const t = (u - 0.34) / 0.66;
    scale = Math.sqrt(Math.max(0.06, 1.0 - Math.pow(t, 2.15) * 0.89));
  }

  return {
    rx: 9.5 * scale,
    rz: 8.85 * scale,
  };
}

function isInsideCarrot(x: number, y: number, z: number): boolean {
  const radii = carrotProfileRadii(y);
  if (!radii) return false;
  const dx = (x - SNOWMAN_CX) / radii.rx;
  const dz = (z - CARROT_CZ) / radii.rz;
  return dx * dx + dz * dz <= 1.0;
}

/** 判断坐标是否位于外层下雪球内部（y = 2..20） */
function isInsideLowerBall(x: number, y: number, z: number): boolean {
  if (y < 2 || y > 20) return false;
  const dx = (x - SNOWMAN_CX) / LOWER_RX;
  const yNorm = ((y - LOWER_CY) * BRICK_HEIGHT) / LOWER_RY;
  const dy = y <= 3 ? yNorm * 0.85 : yNorm;
  const dz = (z - SNOWMAN_CZ) / LOWER_RZ;
  return dx * dx + dy * dy + dz * dz <= 1.0;
}

/** 判断坐标是否位于外层上雪球内部（y = 18..35） */
function isInsideUpperBall(x: number, y: number, z: number): boolean {
  if (y < 18 || y > 35) return false;
  const dx = (x - SNOWMAN_CX) / UPPER_RX;
  const dy = ((y - UPPER_CY) * BRICK_HEIGHT) / UPPER_RY;
  const dz = (z - SNOWMAN_CZ) / UPPER_RZ;
  return dx * dx + dy * dy + dz * dz <= 1.0;
}

function isInsideSnowman(x: number, y: number, z: number): boolean {
  return isInsideLowerBall(x, y, z) || isInsideUpperBall(x, y, z);
}

/** 判断坐标是否位于居中对称的纯白初雪圆润展台内 */
function isInsideSnowBase(x: number, z: number): boolean {
  const dx = (x - SNOWMAN_CX) / 16.0;
  const dz = (z - SNOWMAN_CZ) / 14.2;
  return dx * dx + dz * dz <= 1.0;
}

/**
 * 生成高精度、实体可拼装级「双层嵌套 · 胖团子原版卜卜 + 纯白初雪雪人外套」3D 积木体素集合
 */
export function generateSnowmanVoxels(): VoxelCell[] {
  const cells = new Map<string, VoxelCell>();

  const setCell = (
    x: number,
    y: number,
    z: number,
    color: BrickColorId,
    stepId: BuildStepId,
    options?: { isTile?: boolean; noMerge?: boolean },
  ) => {
    cells.set(keyOf(x, y, z), {
      x,
      y,
      z,
      color,
      stepId,
      isTile: options?.isTile ?? false,
      noMerge: options?.noMerge ?? false,
    });
  };

  const dirs6: Array<[number, number, number]> = [
    [1, 0, 0], [-1, 0, 0],
    [0, 1, 0], [0, -1, 0],
    [0, 0, 1], [0, 0, -1],
  ];

  // ------------------------------------------------------------------
  // 0. 预计算两套实心域与壳层
  // ------------------------------------------------------------------
  const solidCarrot = new Set<string>();
  const carrotFrontZ = new Map<string, number>();

  for (let y = CARROT_BOTTOM_Y; y <= CARROT_TOP_Y; y++) {
    for (let x = 5; x <= 27; x++) {
      for (let z = 4; z <= 25; z++) {
        if (!isInsideCarrot(x, y, z)) continue;
        // 眼部区域（y = 23..28, x = 12..20）前沿自然收平在 z <= 22，避免眼底单格白砖向前凸出
        if (y >= 23 && y <= 28 && x >= 12 && x <= 20 && z > 22) continue;
        solidCarrot.add(keyOf(x, y, z));
        const k2 = `${x},${y}`;
        const prev = carrotFrontZ.get(k2);
        if (prev === undefined || z > prev) carrotFrontZ.set(k2, z);
      }
    }
  }

  // 雪帽正面脸窗椭圆（柔润微收四角，45° 与正面下眼瞳、猫猫嘴与橘颊均饱满无遮挡）
  const FACE_CY = 23.9;
  const FACE_RX = 6.45;
  const FACE_RY = 5.55;

  const isInsideFaceWindow = (x: number, y: number): boolean => {
    const dx = (x - SNOWMAN_CX) / FACE_RX;
    const dy = (y - FACE_CY) / FACE_RY;
    return dx * dx + dy * dy <= 1.0;
  };

  // 卜卜橘色外壳（2 格厚中空咬合壳体）
  const carrotOuter1 = new Set<string>();
  for (const k of solidCarrot) {
    const [x, y, z] = k.split(',').map(Number);
    for (const [dx, dy, dz] of dirs6) {
      if (!solidCarrot.has(keyOf(x + dx, y + dy, z + dz))) {
        carrotOuter1.add(k);
        break;
      }
    }
  }

  const carrotShell = new Set<string>(carrotOuter1);
  for (const k of solidCarrot) {
    if (carrotShell.has(k)) continue;
    const [x, y, z] = k.split(',').map(Number);
    for (const [dx, dy, dz] of dirs6) {
      if (carrotOuter1.has(keyOf(x + dx, y + dy, z + dz))) {
        carrotShell.add(k);
        break;
      }
    }
  }

  // 外层雪人实心域
  const solidSnowman = new Set<string>();
  const lowerFrontZ = new Map<string, number>();
  const upperFrontZ = new Map<string, number>();

  for (let y = 2; y <= 35; y++) {
    for (let x = 1; x <= 31; x++) {
      for (let z = 0; z <= 28; z++) {
        if (!isInsideSnowman(x, y, z) && !solidCarrot.has(keyOf(x, y, z))) continue;
        solidSnowman.add(keyOf(x, y, z));
        if (y <= 18 && isInsideLowerBall(x, y, z)) {
          const k2 = `${x},${y}`;
          const prev = lowerFrontZ.get(k2);
          if (prev === undefined || z > prev) lowerFrontZ.set(k2, z);
        }
        if (y >= 19 && isInsideUpperBall(x, y, z)) {
          const k2 = `${x},${y}`;
          const prev = upperFrontZ.get(k2);
          if (prev === undefined || z > prev) upperFrontZ.set(k2, z);
        }
      }
    }
  }

  // 保证雪人外套在非脸窗的侧面/背面/腰部严密包裹胖卜卜（至少包 1 层纯白雪壳）
  for (const k of carrotOuter1) {
    const [x, y, z] = k.split(',').map(Number);
    const fz = carrotFrontZ.get(`${x},${y}`) ?? 22;
    if (z >= fz - 1 && isInsideFaceWindow(x, y)) continue;
    for (const [dx, dy, dz] of dirs6) {
      const nx = x + dx;
      const ny = y + dy;
      const nz = z + dz;
      if (ny < 2 || ny > 35) continue;
      if (nz >= fz && isInsideFaceWindow(nx, ny)) continue;
      solidSnowman.add(keyOf(nx, ny, nz));
    }
  }

  const snowOuter1 = new Set<string>();
  for (const k of solidSnowman) {
    const [x, y, z] = k.split(',').map(Number);
    for (const [dx, dy, dz] of dirs6) {
      if (!solidSnowman.has(keyOf(x + dx, y + dy, z + dz))) {
        snowOuter1.add(k);
        break;
      }
    }
  }

  const snowShell = new Set<string>(snowOuter1);
  for (const k of solidSnowman) {
    if (snowShell.has(k)) continue;
    const [x, y, z] = k.split(',').map(Number);
    for (const [dx, dy, dz] of dirs6) {
      if (snowOuter1.has(keyOf(x + dx, y + dy, z + dz))) {
        snowShell.add(k);
        break;
      }
    }
  }

  // ------------------------------------------------------------------
  // 步骤 1：纯白初雪底座（y = 0..1，100% 居中对称积雪展台与柔和微霜边沿）
  // ------------------------------------------------------------------
  for (let x = -1; x <= 33; x++) {
    for (let z = -1; z <= 29; z++) {
      if (!isInsideSnowBase(x, z)) continue;
      const isEdge =
        !isInsideSnowBase(x - 1, z) ||
        !isInsideSnowBase(x + 1, z) ||
        !isInsideSnowBase(x, z - 1) ||
        !isInsideSnowBase(x, z + 1);

      setCell(x, 0, z, isEdge ? 'snow_shade' : 'snow_white', 1);
      setCell(x, 1, z, isEdge ? 'snow_shade' : 'snow_white', 1);
    }
  }

  // ------------------------------------------------------------------
  // 步骤 2：五月天蓝海星心内构（阶梯式星海应援舞台 + 胸腹中央醒目 7×7 立体金色星心，无断层直托胖卜卜）
  // ------------------------------------------------------------------
  // 2.1 阶梯式星海应援舞台底座（y = 2..5，圆润八角蓝海台 + 四角星光金点，告别细棍脚手架感）
  for (let y = 2; y <= 5; y++) {
    const maxR = y <= 3 ? 5.2 : 3.6;
    for (let x = SNOWMAN_CX - 6; x <= SNOWMAN_CX + 6; x++) {
      for (let z = SNOWMAN_CZ - 6; z <= SNOWMAN_CZ + 6; z++) {
        const dx = Math.abs(x - SNOWMAN_CX);
        const dz = Math.abs(z - SNOWMAN_CZ);
        const dist = Math.hypot(dx, dz);
        if (dist > maxR) continue;
        const k = keyOf(x, y, z);
        if (!solidSnowman.has(k)) continue;
        // y = 2..3 中心星海台（r <= 5.2）直接稳踩 y = 1 纯白底座，外圈仍被下雪球严密包裹，仅 y >= 4 避开外雪壳
        if (y >= 4 && snowShell.has(k)) continue;
        const isStarCorner = y === 3 && dx === 3 && dz === 3;
        const isCyanRim = y === 3 && dist > 3.6;
        const col: BrickColorId = isStarCorner
          ? 'core_gold'
          : isCyanRim
            ? 'core_cyan'
            : 'core_blue';
        setCell(x, y, z, col, 2);
      }
    }
  }

  // 2.2 中心蓝海立柱（y = 6..14，稳固承托上方卜卜并作为胸腹立体星心的蓝海背光）
  for (let y = 6; y <= CARROT_BOTTOM_Y - 1; y++) {
    for (let x = SNOWMAN_CX - 1; x <= SNOWMAN_CX + 1; x++) {
      for (let z = SNOWMAN_CZ - 1; z <= SNOWMAN_CZ + 1; z++) {
        setCell(x, y, z, 'core_blue', 2);
      }
    }
  }

  // 2.3 下雪球胸腹中央「立体金色星心 ❤️」（y = 6..12，宽 7 格 × 高 7 层，完全避开上方大眼遮挡！）
  const chestHeartRows: Record<number, number[]> = {
    6: [0],
    7: [-1, 0, 1],
    8: [-2, -1, 0, 1, 2],
    9: [-3, -2, -1, 0, 1, 2, 3],
    10: [-3, -2, -1, 0, 1, 2, 3],
    11: [-3, -2, -1, 1, 2, 3],
    12: [-2, 2],
  };
  for (const [yStr, dxs] of Object.entries(chestHeartRows)) {
    const y = Number(yStr);
    for (const dx of dxs) {
      const halfDepth = Math.abs(dx) >= 3 || y === 6 || y === 12 ? 1 : 2;
      for (let dz = -halfDepth; dz <= halfDepth; dz++) {
        const x = SNOWMAN_CX + dx;
        const z = SNOWMAN_CZ + dz;
        const k = keyOf(x, y, z);
        if (!solidSnowman.has(k) || snowShell.has(k)) continue;
        setCell(x, y, z, 'core_gold', 2);
      }
    }
  }

  // 2.4 星心外围荧光青蓝海星芒光晕（y = 8..9，轻巧环绕托举星心）
  for (let y = 8; y <= 9; y++) {
    for (let x = SNOWMAN_CX - 6; x <= SNOWMAN_CX + 6; x++) {
      for (let z = SNOWMAN_CZ - 6; z <= SNOWMAN_CZ + 6; z++) {
        const dx = Math.abs(x - SNOWMAN_CX);
        const dz = Math.abs(z - SNOWMAN_CZ);
        const onRay = (dx <= 1 && dz >= 3 && dz <= 6) || (dz <= 1 && dx >= 3 && dx <= 6);
        if (!onRay) continue;
        const k = keyOf(x, y, z);
        if (solidSnowman.has(k) && !snowShell.has(k) && !cells.has(k)) {
          setCell(x, y, z, 'core_cyan', 2);
        }
      }
    }
  }

  // 2.5 打通 y = 15..16 两层中心 3×3 蓝海立柱衔接层（外围仍由大圈实心橘底盘严密包裹，剖视上下贯通 0 断层、脱衣坐雪地 0 漏色）
  for (let y = CARROT_BOTTOM_Y; y <= CARROT_BOTTOM_Y + 1; y++) {
    for (let x = SNOWMAN_CX - 1; x <= SNOWMAN_CX + 1; x++) {
      for (let z = SNOWMAN_CZ - 1; z <= SNOWMAN_CZ + 1; z++) {
        setCell(x, y, z, 'core_blue', 3);
      }
    }
  }

  // 2.6 卜卜腹中隐藏的「迷你蓝海星心」内核（下移至 y = 16..26，金心居于 y = 18..22 避开双眼遮挡，脱衣剖视同样闪耀！）
  for (let y = CARROT_BOTTOM_Y + 1; y <= CARROT_TOP_Y - 2; y++) {
    for (let x = SNOWMAN_CX - 4; x <= SNOWMAN_CX + 4; x++) {
      for (let z = SNOWMAN_CZ - 4; z <= SNOWMAN_CZ + 4; z++) {
        const k = keyOf(x, y, z);
        if (!solidCarrot.has(k) || carrotShell.has(k)) continue;
        const dx = Math.abs(x - SNOWMAN_CX);
        const dz = Math.abs(z - SNOWMAN_CZ);
        const inPillar = dx <= 1 && dz <= 1;
        const inHeartBelly =
          (y === 18 && dx === 0 && dz <= 1) ||
          (y === 19 && dx <= 1 && dz <= 1) ||
          ((y === 20 || y === 21) && dx <= 2 && dz <= 1) ||
          (y === 22 && dx === 1 && dz <= 1);
        const inMiniCyanAura = y === 19 && ((dx <= 1 && dz === 2) || (dz <= 1 && dx === 2));
        if (!inPillar && !inHeartBelly && !inMiniCyanAura) continue;

        const coreColor: BrickColorId = inHeartBelly
          ? 'core_gold'
          : inMiniCyanAura
            ? 'core_cyan'
            : 'core_blue';
        setCell(x, y, z, coreColor, 3);
      }
    }
  }

  // ------------------------------------------------------------------
  // 步骤 3：完整胖团子原版卜卜机身（y = 15..32，19 格宽 × 18 层高圆滚滚亮橘水滴）
  // ------------------------------------------------------------------
  // 回归最经典的饱满 4×6 白框五月天宝蓝大眼 + 7 格灵动猫猫嘴：
  // 机身圆胖至 19 格后，双眼左右各留出 4 格丰盈亮橘胖脸颊，比例瞬间舒展软萌！
  const getFacialColor = (x: number, y: number): BrickColorId | null => {
    const inLeftEye = x >= 12 && x <= 15 && y >= 23 && y <= 28;
    const inRightEye = x >= 17 && x <= 20 && y >= 23 && y <= 28;
    if (inLeftEye || inRightEye) {
      const ex = inLeftEye ? x - 12 : x - 17; // 0..3
      const ey = y - 23; // 0..5
      if ((ex === 0 || ex === 3) && (ey === 0 || ey === 5)) return null;
      if ((ex === 1 || ex === 2) && ey >= 1 && ey <= 4) return 'mayday_blue';
      return 'eye_white';
    }
    const isCatMouth =
      (y === 21 && (x === 13 || x === 16 || x === 19)) ||
      (y === 20 && (x === 14 || x === 15 || x === 17 || x === 18));
    if (isCatMouth) return 'mouth_black';
    return null;
  };

  for (const k of carrotShell) {
    const [x, y, z] = k.split(',').map(Number);
    if (cells.has(k)) continue;
    const fz = carrotFrontZ.get(`${x},${y}`);
    if (fz !== undefined && z === fz && getFacialColor(x, y) !== null) {
      continue;
    }
    setCell(x, y, z, 'carrot_orange', 3);
  }

  // 胖卜卜平坐底盘 y = 15..16 实心铺平，坐落雪地稳如泰山
  for (let y = CARROT_BOTTOM_Y; y <= CARROT_BOTTOM_Y + 1; y++) {
    for (let x = SNOWMAN_CX - 7; x <= SNOWMAN_CX + 7; x++) {
      for (let z = SNOWMAN_CZ - 7; z <= SNOWMAN_CZ + 7; z++) {
        const k = keyOf(x, y, z);
        if (solidCarrot.has(k) && !cells.has(k)) {
          setCell(x, y, z, 'carrot_orange', 3);
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // 步骤 4：卜卜蓝瞳与猫猫嘴（贴合自然胖水滴曲面 carrotFrontZ，零凸嘴台阶）
  // ------------------------------------------------------------------
  for (let y = 20; y <= 28; y++) {
    for (let x = 12; x <= 20; x++) {
      const fColor = getFacialColor(x, y);
      if (!fColor) continue;
      const fz = carrotFrontZ.get(`${x},${y}`);
      if (fz === undefined) continue;
      setCell(x, y, fz, fColor, 4, { noMerge: fColor === 'mouth_black' && x === 16 });
    }
  }

  // ------------------------------------------------------------------
  // 步骤 5：三片立体圆润鲜绿萝卜缨（y = 33..41，细叶柄收腰聚拢 + 中叶微前错层立体厚度 + 深绿叶脉）
  // ------------------------------------------------------------------
  // 收拢细叶柄（y = 33..34，紧束于头顶中央，强化原版卜卜“细茎→大叶”的反差萌）
  for (let z = SNOWMAN_CZ; z <= SNOWMAN_CZ + 1; z++) {
    setCell(SNOWMAN_CX, 33, z, 'leaf_dark', 5);
    setCell(SNOWMAN_CX - 1, 33, z, 'leaf_dark', 5);
    setCell(SNOWMAN_CX + 1, 33, z, 'leaf_dark', 5);
    setCell(SNOWMAN_CX, 34, z, 'leaf_dark', 5);
    setCell(SNOWMAN_CX - 1, 34, z, 'leaf_dark', 5);
    setCell(SNOWMAN_CX + 1, 34, z, 'leaf_dark', 5);
  }
  setCell(SNOWMAN_CX, 34, SNOWMAN_CZ + 2, 'leaf_dark', 5);

  const leafEllipses: Array<{
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    tiltX: number;
    zMinBase: number;
    zMaxBase: number;
  }> = [
    // 中叶微微前错半格（z = 14..16），侧面看三片叶立体饱满不再像平板纸片
    { cx: SNOWMAN_CX, cy: 38.0, rx: 1.8, ry: 3.25, tiltX: 0, zMinBase: SNOWMAN_CZ, zMaxBase: SNOWMAN_CZ + 2 },
    { cx: SNOWMAN_CX - 3.6, cy: 37.3, rx: 2.1, ry: 2.75, tiltX: -0.38, zMinBase: SNOWMAN_CZ - 1, zMaxBase: SNOWMAN_CZ + 1 },
    { cx: SNOWMAN_CX + 3.6, cy: 37.3, rx: 2.1, ry: 2.75, tiltX: 0.38, zMinBase: SNOWMAN_CZ - 1, zMaxBase: SNOWMAN_CZ + 1 },
  ];

  for (const lf of leafEllipses) {
    for (let y = 34; y <= 41; y++) {
      const dyRaw = y - lf.cy;
      const shiftedCx = lf.cx + dyRaw * lf.tiltX;
      for (let x = Math.floor(shiftedCx - lf.rx - 1); x <= Math.ceil(shiftedCx + lf.rx + 1); x++) {
        if (lf.tiltX !== 0 && Math.abs(x - SNOWMAN_CX) <= 1) continue;
        const dx = (x - shiftedCx) / lf.rx;
        const dy = dyRaw / lf.ry;
        if (dx * dx + dy * dy <= 1.0) {
          // 叶片中腹饱满 3 格厚，边沿自然收至 2 格
          const isThickCore = Math.abs(dx) < 0.62 && dy < 0.65;
          const zMin = isThickCore ? lf.zMinBase : lf.zMinBase + 1;
          const zMax = lf.zMaxBase;
          const isVein = y === 34 || (Math.abs(dx) < 0.24 && y <= 37);
          for (let z = zMin; z <= zMax; z++) {
            setCell(x, y, z, isVein ? 'leaf_dark' : 'leaf_green', 5);
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // 步骤 6：滚圆下雪球外套（y = 2..18，纯白中空壳体严密包住蓝海星心与胖卜卜底盘）
  // ------------------------------------------------------------------
  for (const k of snowShell) {
    const [x, y, z] = k.split(',').map(Number);
    if (y < 2 || y > 18) continue;
    if (cells.has(k) || solidCarrot.has(k)) continue;
    // 头身颈窝交界（y = 18 最外圈背面与侧面折痕）极克制点缀微霜浅蓝白，增添纯白雪球体积层次
    const isNeckShadow = y === 18 && snowOuter1.has(k) && z <= 15;
    setCell(x, y, z, isNeckShadow ? 'snow_shade' : 'snow_white', 6);
  }

  for (let x = SNOWMAN_CX - 7; x <= SNOWMAN_CX + 7; x++) {
    for (let z = SNOWMAN_CZ - 7; z <= SNOWMAN_CZ + 7; z++) {
      const k = keyOf(x, 2, z);
      if (solidSnowman.has(k) && !cells.has(k)) {
        setCell(x, 2, z, 'snow_white', 6);
      }
    }
  }

  // ------------------------------------------------------------------
  // 步骤 7：胸前橘色双纽扣（y = 7 与 y = 12 居中各一颗，亮橘圆扣 + 明黄中心十字线）
  // ------------------------------------------------------------------
  for (const btnCY of [7, 12]) {
    for (let dy = -1; dy <= 1; dy++) {
      const y = btnCY + dy;
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) === 1 && Math.abs(dy) === 1) continue;
        const x = SNOWMAN_CX + dx;
        const fz = lowerFrontZ.get(`${x},${y}`);
        if (fz === undefined) continue;
        const isCenterStitch = dx === 0 && dy === 0;
        const btnColor: BrickColorId = isCenterStitch ? 'stitch_yellow' : 'carrot_orange';
        setCell(x, y, fz, btnColor, 7, { noMerge: isCenterStitch });
        setCell(x, y, fz + 1, btnColor, 7, { noMerge: isCenterStitch });
      }
    }
  }

  // ------------------------------------------------------------------
  // 步骤 8：左右分叉树枝手（纤细栗木棕 Y 型两指小树枝，清晰透光 V 型分叉缺口，严格镜像对称且全垂直咬合）
  // ------------------------------------------------------------------
  const rightArmCoords: Array<[number, number]> = [
    // 斜向上扬纤细主枝（每层 2 格阶梯上扬，牢牢咬合雪肩）
    [27, 15], [28, 15],
    [28, 16], [29, 16],
    [29, 17], [30, 17],
    // 分叉节点 + 向外平伸微翘外指（x=30..33 整条 4×2 桥砖垂直咬合于 x=30/31/33）
    [30, 18], [31, 18], [32, 18], [33, 18],
    [33, 19], [34, 19],
    // 竖直上扬俏皮内指（x=31 独立拔起，与外指 x=33..34 之间留出清晰透光 V 型缺口！）
    [31, 19],
    [31, 20],
    [31, 21],
  ];

  for (const [rx, ry] of rightArmCoords) {
    const lx = 2 * SNOWMAN_CX - rx;
    for (let z = SNOWMAN_CZ; z <= SNOWMAN_CZ + 1; z++) {
      setCell(rx, ry, z, 'twig_brown', 8);
      setCell(lx, ry, z, 'twig_brown', 8);
    }
  }

  // ------------------------------------------------------------------
  // 步骤 9：纯白雪帽头罩（y = 19..35，严丝合缝包裹在胖卜卜外侧、绝不覆写卜卜体素）
  // ------------------------------------------------------------------
  for (const k of snowShell) {
    const [x, y, z] = k.split(',').map(Number);
    if (y < 19 || y > 35) continue;
    if (cells.has(k) || solidCarrot.has(k)) continue;
    const cfz = carrotFrontZ.get(`${x},${y}`) ?? 22;
    if (z >= cfz && isInsideFaceWindow(x, y)) continue;
    setCell(x, y, z, 'snow_white', 9);
  }

  // 加厚脸窗周围一圈蓬松白雪帽边（上方与两侧前凸至 z=24 营造蓬松兜帽，下巴处轻收至 z=23 绝不挡住猫猫嘴）
  for (let y = 18; y <= 34; y++) {
    for (let x = 5; x <= 27; x++) {
      if (isInsideFaceWindow(x, y)) continue;
      const dx = (x - SNOWMAN_CX) / (FACE_RX + 2.75);
      const dy = (y - FACE_CY) / (FACE_RY + 2.25);
      if (dx * dx + dy * dy <= 1.0) {
        const fz = upperFrontZ.get(`${x},${y}`);
        if (fz !== undefined) {
          const rimZ = y <= 19 ? Math.max(fz, 23) : Math.max(fz, 24);
          const innerZ = Math.min(fz, 19);
          for (let z = innerZ; z <= rimZ; z++) {
            const k = keyOf(x, y, z);
            if (!cells.has(k) && !solidCarrot.has(k)) {
              setCell(x, y, z, 'snow_white', 9);
            }
          }
        }
      }
    }
  }

  // 脸窗内边缘紧贴胖卜卜脸颊后缘补齐密封内领，阻断任何 1 格透气缝通向内部空腔
  for (let y = 18; y <= 31; y++) {
    for (let x = 9; x <= 23; x++) {
      if (!isInsideFaceWindow(x, y)) continue;
      const cfz = carrotFrontZ.get(`${x},${y}`);
      if (cfz === undefined) continue;
      for (let z = cfz - 2; z <= cfz - 1; z++) {
        const k = keyOf(x, y, z);
        if (!cells.has(k) && !solidCarrot.has(k)) {
          setCell(x, y, z, 'snow_white', 9);
        }
      }
    }
  }

  // 在放置非对称歪戴小橘帽（步骤 10）前先完成主体（步骤 1~9）的垂直咬合加固，确保主体 100% 镜像对称
  reinforceVerticalClutch(cells, solidSnowman, solidCarrot);

  // ------------------------------------------------------------------
  // 步骤 10：歪戴橘色罗纹小毛线帽（坐落于雪帽右后上方曲肩，明显往后上 + 右外约 54° 斜戴，与绿叶完全分离零接触）
  // 叠加在纯白雪帽外侧，绝不破坏下层头壳，支持一键无痕摘戴
  // ------------------------------------------------------------------
  const hatOriginX = 22.8;
  const hatOriginY = 32.0;
  const hatOriginZ = 8.2;
  // 精准还原官方后视图/前视图的「往后上 + 右外」俏皮斜戴帽姿：
  // 垂直倾角 ~54.5°，侧面往后仰 ~46°，背面看去圆润罗纹帽顶朝后上方翘起
  const ax = 0.54;
  const ay = 0.58;
  const az = -0.61;
  const aLen = Math.hypot(ax, ay, az);
  const ux = ax / aLen;
  const uy = ay / aLen;
  const uz = az / aLen;

  // 构造垂直于帽轴的正交基 (b1, b2)，生成绕帽顶放射的真实灯芯绒毛线罗纹
  const v1x = -uy;
  const v1y = ux;
  const v1z = 0;
  const v1Len = Math.hypot(v1x, v1y, v1z);
  const b1x = v1x / v1Len;
  const b1y = v1y / v1Len;
  const b1z = 0;
  const b2x = uy * b1z - uz * b1y;
  const b2y = uz * b1x - ux * b1z;
  const b2z = ux * b1y - uy * b1x;

  // 预收集绿叶（步骤 5）体素集合，确保小橘帽与绿色萝卜缨保持清晰留白、绝不接触
  const leafKeys = new Set<string>();
  for (const [k, cell] of cells) {
    if (cell.stepId === 5) leafKeys.add(k);
  }
  const touchesLeaf = (x: number, y: number, z: number): boolean => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (leafKeys.has(keyOf(x + dx, y + dy, z + dz))) return true;
        }
      }
    }
    return false;
  };

  for (let y = 26; y <= 41; y++) {
    for (let x = 17; x <= 31; x++) {
      for (let z = 0; z <= 14; z++) {
        const vx = x - hatOriginX;
        const vy = (y - hatOriginY) * BRICK_HEIGHT;
        const vz = z - hatOriginZ;

        const t = vx * ux + vy * uy + vz * uz;
        if (t < -1.2 || t > 5.45) continue;

        const px = vx - t * ux;
        const py = vy - t * uy;
        const pz = vz - t * uz;
        const r = Math.hypot(px, py, pz);

        // 清晰分层的立体毛线帽：整圈深暖橘加厚卷边帽檐（t < 1.35）+ 利落亮橘罗纹帽筒（t <= 4.05）+ 圆润拱顶
        let maxR = 2.72;
        if (t < 1.35) {
          maxR = 3.5;
        } else if (t > 4.05) {
          const capT = (t - 4.05) / 1.4;
          maxR = 2.72 * Math.sqrt(Math.max(0, 1 - capT * capT));
        }

        if (r <= maxR) {
          if (cells.has(keyOf(x, y, z))) continue;
          if (touchesLeaf(x, y, z)) continue;
          const c1 = px * b1x + py * b1y + pz * b1z;
          const c2 = px * b2x + py * b2y + pz * b2z;
          const theta = Math.atan2(c2, c1);
          // 卷边帽檐整圈统一深暖橘形成立体分界，帽身用 6 道疏朗清晰罗纹告别细碎噪点
          const ribPhase = (((theta + Math.PI) / (Math.PI * 2)) * 6) % 1;
          const isCuff = t < 1.35;
          const isRibGroove = !isCuff && ribPhase < 0.34;
          const hatColor: BrickColorId =
            isCuff || isRibGroove ? 'hat_rib_orange' : 'carrot_orange';
          setCell(x, y, z, hatColor, 10);
        }
      }
    }
  }

  reinforceVerticalClutch(cells, solidSnowman, solidCarrot);
  sanitizeTiles(cells);

  return Array.from(cells.values());
}

/**
 * 垂直颗粒咬合自动加固：确保每个 y > 0 的体素至少在正下方或正上方与相邻层直接接触
 */
function reinforceVerticalClutch(
  cells: Map<string, VoxelCell>,
  solidSnowman: Set<string>,
  solidCarrot: Set<string>,
): void {
  const snapshot = Array.from(cells.values());
  for (const cell of snapshot) {
    if (cell.y === 0) continue;
    // 步骤 8 树枝手已手工精调为纤细 Y 型镂空分叉且整砖垂直咬合，跳过单格自动填补以免堵死 V 型缺口
    if (cell.stepId === 8) continue;
    const belowCell = cells.get(keyOf(cell.x, cell.y - 1, cell.z));
    const aboveCell = cells.get(keyOf(cell.x, cell.y + 1, cell.z));
    // 对称主体步（1~9）不依赖非对称歪戴橘帽（步骤 10）作为垂直支撑，确保摘帽及对称性 100% 独立稳定
    const hasBelow = Boolean(belowCell && (cell.stepId === 10 || belowCell.stepId !== 10));
    const hasAbove = Boolean(aboveCell && (cell.stepId === 10 || aboveCell.stepId !== 10));
    if (hasBelow || hasAbove) continue;

    const tryPositions: Array<[number, number, number]> = [
      [cell.x, cell.y - 1, cell.z],
      [cell.x, cell.y + 1, cell.z],
    ];
    for (const [bx, by, bz] of tryPositions) {
      if (by < 1 || by > 42) continue;
      if ((cell.stepId === 6 || cell.stepId === 9) && solidCarrot.has(keyOf(bx, by, bz))) {
        continue;
      }
      const allowed =
        solidSnowman.has(keyOf(bx, by, bz)) ||
        solidCarrot.has(keyOf(bx, by, bz)) ||
        cell.stepId === 5 ||
        cell.stepId === 6 ||
        cell.stepId === 10;
      if (!allowed) continue;

      const bk = keyOf(bx, by, bz);
      if (!cells.has(bk)) {
        cells.set(bk, {
          x: bx,
          y: by,
          z: bz,
          color: cell.color,
          stepId: cell.stepId,
          isTile: false,
          noMerge: false,
        });
        if (cell.stepId >= 2 && cell.stepId <= 9) {
          const mx = 2 * SNOWMAN_CX - bx;
          const mk = keyOf(mx, by, bz);
          if (!cells.has(mk)) {
            cells.set(mk, {
              x: mx,
              y: by,
              z: bz,
              color: cell.color,
              stepId: cell.stepId,
              isTile: false,
              noMerge: false,
            });
          }
        }
        break;
      }
    }
  }
}

function sanitizeTiles(cells: Map<string, VoxelCell>): void {
  for (const cell of cells.values()) {
    if (cell.isTile && cells.has(keyOf(cell.x, cell.y + 1, cell.z))) {
      cell.isTile = false;
    }
  }
}
