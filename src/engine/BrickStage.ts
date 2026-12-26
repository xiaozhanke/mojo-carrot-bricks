import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { KnollingBrickPose, KnollingLayout } from '../game/knollingLayout.ts';
import type { AppMode } from '../game/progressStorage.ts';
import { BRICK_PALETTE } from '../model/palette.ts';
import { CARROT_BASE_GROUND_Y, CARROT_BOTTOM_Y } from '../model/snowmanSculpture.ts';
import type { Brick, BrickColorId, BuildStepId, BuildStepMeta, ModelBlueprint } from '../model/types.ts';
import { getBrickGeometry } from './brickGeometry.ts';

export type CameraPreset = 'hero' | 'front' | 'side' | 'back' | 'knolling' | 'top';
export type PhysicsMode = 'idle' | 'collapsed' | 'rewinding';

export interface BrickStageCallbacks {
  onGhostClick?: (brickId: string) => void;
  onIntroBrickTick?: (progress: number) => void;
  onIntroComplete?: () => void;
  onKnollingSelect?: (groupKey: string | null) => void;
  onSubAssemblyDocked?: (stepId: BuildStepId) => void;
  onHatTipSound?: (takingOff: boolean) => void;
  onPhysicsPoke?: () => void;
  onPhysicsRewindComplete?: () => void;
}

interface PhysicsBrickState {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angVel: THREE.Vector3;
  hx: number;
  hy: number;
  hz: number;
  floorBias: number;
  rewindStartPos: THREE.Vector3;
  rewindStartQuat: THREE.Quaternion;
  rewindDelay: number;
}

interface ConfettiParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: number;
  delay: number;
}

interface BrickMeshEntry {
  brick: Brick;
  mesh: THREE.Mesh;
  ghostMesh: THREE.Mesh;
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
  suitScatterOffset: THREE.Vector3;
  subAssemblyOffset: THREE.Vector3;
  dropTargetPos: THREE.Vector3;
  knollingPose: KnollingBrickPose | null;
  physics: PhysicsBrickState;
  introDelay: number;
  dropProgress: number;
}

/** 创建柔和圆形雪花纹理 */
function createSnowflakeTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
    grad.addColorStop(0.55, 'rgba(240, 248, 255, 0.65)');
    grad.addColorStop(1, 'rgba(230, 242, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 原生 Three.js「卜卜雪人 · 初雪积木工坊」全功能交互舞台引擎
 * - 开场（intro）：3D 蓝橘冬日礼盒拆封 + 2.65s 2,122 块积木波浪拼装秀 + 3D 轻柔飘雪
 * - 拼搭（building）：小节虚影高亮点击、对称镜像双砖联动空降、树枝手/小橘帽独立悬浮子装配自动合体、10 步只读回看
 * - 赏玩（showcase）：脱/穿雪人装双形态丝滑变形、摘/戴小橘帽（点击帽顶俏皮致意）、双形态剖视蓝海星心、
 *   爆炸视图、3D Knolling 14 色零件盘点、物理推倒与时光倒流、高清纪念卡与纯透明抠图导出
 */
export class BrickStage {
  private readonly container: HTMLElement;
  private readonly blueprint: ModelBlueprint;
  private readonly knollingLayout: KnollingLayout;
  private readonly callbacks: BrickStageCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly envRT: THREE.WebGLRenderTarget;

  private readonly solidMaterials = new Map<BrickColorId, THREE.MeshPhysicalMaterial>();
  private readonly dimmedMaterials = new Map<BrickColorId, THREE.MeshStandardMaterial>();
  private readonly ghostMaterials = new Map<BrickColorId, THREE.MeshStandardMaterial>();
  private readonly hoveredGhostMaterial: THREE.MeshStandardMaterial;

  private plinthMesh!: THREE.Mesh;
  private shadowPlane!: THREE.Mesh;
  private readonly brickEntries: BrickMeshEntry[] = [];
  private readonly entryById = new Map<string, BrickMeshEntry>();
  private readonly hatMeshes: THREE.Mesh[] = [];
  private readonly modelGroup = new THREE.Group();
  private readonly ghostGroup = new THREE.Group();

  // 3D 冬日初雪飘雪粒子系统
  private snowPoints!: THREE.Points;
  private snowVelocities: Float32Array = new Float32Array(0);
  private snowPhases: Float32Array = new Float32Array(0);
  private snowTexture!: THREE.CanvasTexture;
  private snowEnabled = true;
  private readonly SNOW_COUNT = 320;

  // 开场 3D 蓝橘冬日定制礼盒
  private giftBoxGroup!: THREE.Group;
  private giftLidGroup!: THREE.Group;
  private giftWallPivots: Array<{ pivot: THREE.Group; axis: 'x' | 'z'; dir: 1 | -1 }> = [];
  private giftBoxMaterials: THREE.MeshPhysicalMaterial[] = [];
  private giftBoxState: 'hidden' | 'sealed' | 'opening' = 'hidden';
  private giftBoxElapsed = 0;
  private giftBoxTriggeredIntro = false;
  private readonly GIFT_UNBOX_DURATION = 0.78;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private activeGhostMeshes: THREE.Mesh[] = [];
  private hoveredBrickId: string | null = null;
  private highlightedKnollingGroupKey: string | null = null;
  private pointerDownPos: { x: number; y: number; time: number } | null = null;

  private readonly resizeObserver: ResizeObserver;
  private readonly clock = new THREE.Clock();
  private rafId = 0;
  private disposed = false;

  // 舞台模式与拼搭动效状态
  private mode: AppMode = 'intro';
  private activeGhostIds = new Set<string>();
  private hoveredTrayColor: BrickColorId | null = null;
  private activeSubAssemblyStepId: BuildStepId | null = null;
  private dockingAnim: {
    stepId: BuildStepId;
    elapsed: number;
    duration: number;
    playedSnap: boolean;
  } | null = null;
  private reviewMode = false;

  // 开场 2.65s 波浪拼装动画
  private introElapsed = 0;
  private introLastSoundElapsed = -1;
  private introPlaying = false;
  private introNotified = false;
  private readonly INTRO_DURATION = 2.65;

  // 拆盒过渡动画
  private disassembling = false;
  private disassembleElapsed = 0;
  private readonly DISASSEMBLE_DURATION = 0.42;
  private onDisassembleDone: (() => void) | null = null;

  // 赏玩模式控制量
  private targetExplode = 0;
  private currentExplode = 0;
  private hideOuterShell = false;
  private targetHatLift = 0;
  private currentHatLift = 0;
  /** 0 = 完整卜卜雪人态，1 = 脱下雪人装（完整原版卜卜坐落雪地态） */
  private targetSuitOff = 0;
  private currentSuitOff = 0;
  private activePreset: CameraPreset = 'hero';

  // 3D Knolling 变形进度
  private knollingTarget = 0;
  private knollingProgress = 0;
  private readonly KNOLLING_MORPH_DURATION = 1.05;

  // 点击小橘帽俏皮掀帽致意动效
  private hatTipAnim = {
    active: false,
    elapsed: 0,
    duration: 1.15,
    closePlayed: false,
    amount: 0,
  };

  // 物理推倒与时光倒流
  private physicsState: PhysicsMode = 'idle';
  private rewindElapsed = 0;
  private readonly REWIND_DURATION = 1.28;
  private readonly identityQuat = new THREE.Quaternion();
  private readonly floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly tmpRayPoint = new THREE.Vector3();
  private readonly tmpRotMat = new THREE.Matrix4();

  // 完工高光庆典（3D 蓝橘金积木彩屑 + 英雄缓转 + 小橘帽俏皮致意）
  private readonly CONFETTI_COUNT = 96;
  private confettiMesh!: THREE.InstancedMesh;
  private confettiParticles: ConfettiParticle[] = [];
  private readonly confettiDummy = new THREE.Object3D();
  private celebration = {
    active: false,
    elapsed: 0,
    duration: 4.3,
    orbitEnd: 5.2,
    tipOpenPlayed: false,
    tipClosePlayed: false,
    tipAmount: 0,
  };

  // 球面轨道相机平滑插值
  private camLerpStart: THREE.Vector3 | null = null;
  private camLerpEnd: THREE.Vector3 | null = null;
  private targetLerpStart: THREE.Vector3 | null = null;
  private targetLerpEnd: THREE.Vector3 | null = null;
  private camLerpProgress = 1;
  private ghostPulseTime = 0;

  constructor(
    container: HTMLElement,
    blueprint: ModelBlueprint,
    knollingLayout: KnollingLayout,
    callbacks: BrickStageCallbacks = {},
  ) {
    this.container = container;
    this.blueprint = blueprint;
    this.knollingLayout = knollingLayout;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#E8EFF7');
    this.scene.fog = new THREE.Fog('#E8EFF7', 120, 250);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.52;

    const aspect = (container.clientWidth || 800) / Math.max(container.clientHeight || 600, 1);
    this.camera = new THREE.PerspectiveCamera(this.computeResponsiveFov(aspect), aspect, 0.5, 320);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.068;
    this.controls.enablePan = false;
    this.controls.minDistance = 42;
    this.controls.maxDistance = 210;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.autoRotateSpeed = 0.72;

    this.controls.addEventListener('start', () => {
      this.camLerpProgress = 1;
      if (this.mode === 'intro' || this.celebration.active) {
        this.controls.autoRotate = false;
      }
    });

    this.hoveredGhostMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#388BFF'),
      emissive: new THREE.Color('#1665D8'),
      emissiveIntensity: 0.45,
      transparent: true,
      opacity: 0.68,
      roughness: 0.25,
      depthWrite: false,
    });

    this.setupLighting();
    this.setupStudioFloor();
    this.initMaterials();
    this.buildModelMeshes();
    this.setupGiftBox();
    this.setupSnowfall();
    this.setupConfettiParticles();

    this.scene.add(this.modelGroup);
    this.scene.add(this.ghostGroup);

    this.setCameraPreset('hero', true);

    this.bindPointerEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.clock.start();
    this.animate();
  }

  private setupLighting(): void {
    const hemiLight = new THREE.HemisphereLight('#F7FBFF', '#CBD7E6', 0.72);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF8EE', 1.62);
    keyLight.position.set(34, 54, 42);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 8;
    keyLight.shadow.camera.far = 175;
    const d = 48;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.00045;
    keyLight.shadow.normalBias = 0.032;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#CFE3FA', 0.65);
    fillLight.position.set(-36, 26, 20);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#DCEBFF', 0.58);
    rimLight.position.set(-14, 34, -38);
    this.scene.add(rimLight);
  }

  private setupStudioFloor(): void {
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240),
      new THREE.ShadowMaterial({ opacity: 0.14, color: '#243C5A' }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.015;
    shadowPlane.receiveShadow = true;
    this.shadowPlane = shadowPlane;
    this.scene.add(shadowPlane);

    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(24.5, 25.6, 0.48, 72),
      new THREE.MeshStandardMaterial({
        color: '#F4F8FD',
        roughness: 0.88,
        metalness: 0.02,
      }),
    );
    plinth.position.set(0, -0.25, 0);
    plinth.receiveShadow = true;
    this.plinthMesh = plinth;
    this.scene.add(plinth);
  }

  private initMaterials(): void {
    for (const spec of Object.values(BRICK_PALETTE)) {
      const solidMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(spec.hex),
        roughness: spec.roughness,
        metalness: spec.metalness ?? 0.02,
        clearcoat: spec.clearcoat,
        clearcoatRoughness: spec.clearcoatRoughness,
        envMapIntensity: 0.85,
      });
      this.solidMaterials.set(spec.id, solidMat);

      const dimColor = new THREE.Color(spec.hex).lerp(new THREE.Color('#E8EFF7'), 0.7);
      const dimMat = new THREE.MeshStandardMaterial({
        color: dimColor,
        roughness: 0.72,
        metalness: 0.0,
        transparent: true,
        opacity: 0.34,
      });
      this.dimmedMaterials.set(spec.id, dimMat);

      const baseColor = new THREE.Color(spec.hex);
      const isVeryLight =
        spec.id === 'snow_white' || spec.id === 'snow_shade' || spec.id === 'eye_white';
      const ghostColor = isVeryLight
        ? baseColor.clone().lerp(new THREE.Color('#8FB5E3'), 0.32)
        : baseColor.clone().lerp(new THREE.Color('#F7FBFF'), 0.14);
      const ghostMat = new THREE.MeshStandardMaterial({
        color: ghostColor,
        emissive: isVeryLight ? new THREE.Color('#3B82F6') : baseColor,
        emissiveIntensity: 0.11,
        transparent: true,
        opacity: 0.42,
        roughness: 0.3,
        depthWrite: false,
      });
      this.ghostMaterials.set(spec.id, ghostMat);
    }
  }

  private buildModelMeshes(): void {
    const { bricks, studSize, brickHeight, center, steps } = this.blueprint;
    const stepMap = new Map<number, BuildStepMeta>(steps.map((s) => [s.id, s]));

    const offsetX = -center[0];
    const offsetZ = -center[2];
    const total = Math.max(bricks.length - 1, 1);

    bricks.forEach((brick, idx) => {
      const geo = getBrickGeometry(brick.w, brick.d, studSize, brickHeight, brick.isTile);
      const solidMat = this.solidMaterials.get(brick.color)!;
      const ghostMat = this.ghostMaterials.get(brick.color)!;
      const knollingPose = this.knollingLayout.posesByBrickId.get(brick.id) ?? null;

      const mesh = new THREE.Mesh(geo, solidMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.knollingGroupKey = knollingPose?.groupKey ?? null;
      if (brick.stepId === 10) {
        this.hatMeshes.push(mesh);
      }

      const ghostMesh = new THREE.Mesh(geo, ghostMat);
      ghostMesh.visible = false;
      ghostMesh.userData.brickId = brick.id;

      const worldX = (brick.x + brick.w * 0.5) * studSize + offsetX;
      const worldY = brick.y * brickHeight;
      const worldZ = (brick.z + brick.d * 0.5) * studSize + offsetZ;

      const basePos = new THREE.Vector3(worldX, worldY, worldZ);
      mesh.position.copy(basePos);
      ghostMesh.position.copy(basePos);

      const stepMeta = stepMap.get(brick.stepId);
      const dir = stepMeta ? stepMeta.explodeDir : [0, 1, 0];
      const subOffsetArr = stepMeta?.subAssemblyOffset;
      const subAssemblyOffset = subOffsetArr
        ? new THREE.Vector3(subOffsetArr[0], subOffsetArr[1], subOffsetArr[2])
        : new THREE.Vector3(0, 0, 0);

      const explodeOffset = new THREE.Vector3(
        dir[0] * 2.8 + worldX * 0.16,
        Math.max(0, dir[1] * 2.6 + (worldY - center[1]) * 0.14 + 0.8),
        dir[2] * 2.8 + worldZ * 0.16,
      );

      const sideSign = worldX >= 0 ? 1 : -1;
      const suitScatterOffset = new THREE.Vector3(
        worldX * 0.68 + sideSign * 2.8,
        brick.stepId === 9 || brick.stepId === 10 ? 5.8 : 1.1,
        worldZ * 0.68,
      );

      this.modelGroup.add(mesh);
      this.ghostGroup.add(ghostMesh);

      const entry: BrickMeshEntry = {
        brick,
        mesh,
        ghostMesh,
        basePos,
        explodeOffset,
        suitScatterOffset,
        subAssemblyOffset,
        dropTargetPos: basePos.clone(),
        knollingPose,
        physics: {
          pos: basePos.clone(),
          vel: new THREE.Vector3(),
          rot: new THREE.Euler(),
          angVel: new THREE.Vector3(),
          hx: brick.w * studSize * 0.5,
          hy: (brickHeight + (brick.isTile ? 0 : 0.22)) * 0.5,
          hz: brick.d * studSize * 0.5,
          floorBias: 0.015 + (idx % 5) * 0.008,
          rewindStartPos: basePos.clone(),
          rewindStartQuat: new THREE.Quaternion(),
          rewindDelay: 0,
        },
        introDelay: (idx / total) * 0.82,
        dropProgress: 1,
      };

      this.brickEntries.push(entry);
      this.entryById.set(brick.id, entry);
    });
  }

  /** 构建 3D 冬日初雪定制礼盒（五月天深蓝盒身 + 初雪白内衬 + 卜卜亮橘丝带蝴蝶结 + 乐高角粒） */
  private setupGiftBox(): void {
    const boxSize = 17.0;
    const half = boxSize * 0.5;
    const wallH = 13.6;
    const wallT = 0.54;
    const ribbonW = 2.6;

    const boxMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#2559A6'),
      roughness: 0.32,
      clearcoat: 0.28,
      clearcoatRoughness: 0.24,
      transparent: true,
      opacity: 1,
    });
    const innerMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#F5F9FF'),
      roughness: 0.52,
      clearcoat: 0.1,
      transparent: true,
      opacity: 1,
    });
    const ribbonMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#EA580C'),
      roughness: 0.28,
      metalness: 0.04,
      clearcoat: 0.36,
      clearcoatRoughness: 0.24,
      transparent: true,
      opacity: 1,
    });
    const lidAccentMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#3471C6'),
      roughness: 0.28,
      clearcoat: 0.34,
      clearcoatRoughness: 0.2,
      transparent: true,
      opacity: 1,
    });

    this.giftBoxMaterials = [boxMat, innerMat, ribbonMat, lidAccentMat];

    const root = new THREE.Group();
    root.visible = false;

    const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(boxSize, 0.48, boxSize), innerMat);
    baseMesh.position.y = 0.25;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    root.add(baseMesh);

    const wallSpecs: Array<{
      pos: [number, number, number];
      axis: 'x' | 'z';
      dir: 1 | -1;
      alongZ: boolean;
    }> = [
      { pos: [0, 0.25, half], axis: 'x', dir: 1, alongZ: false },
      { pos: [0, 0.25, -half], axis: 'x', dir: -1, alongZ: false },
      { pos: [-half, 0.25, 0], axis: 'z', dir: 1, alongZ: true },
      { pos: [half, 0.25, 0], axis: 'z', dir: -1, alongZ: true },
    ];

    this.giftWallPivots = [];
    for (const spec of wallSpecs) {
      const pivot = new THREE.Group();
      pivot.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);

      const wallGeo = spec.alongZ
        ? new THREE.BoxGeometry(wallT, wallH, boxSize)
        : new THREE.BoxGeometry(boxSize, wallH, wallT);
      const wallMesh = new THREE.Mesh(wallGeo, boxMat);
      wallMesh.position.y = wallH * 0.5;
      wallMesh.castShadow = true;
      wallMesh.receiveShadow = true;
      pivot.add(wallMesh);

      const stripGeo = spec.alongZ
        ? new THREE.BoxGeometry(wallT + 0.14, wallH + 0.04, ribbonW)
        : new THREE.BoxGeometry(ribbonW, wallH + 0.04, wallT + 0.14);
      const stripMesh = new THREE.Mesh(stripGeo, ribbonMat);
      stripMesh.position.y = wallH * 0.5;
      pivot.add(stripMesh);

      root.add(pivot);
      this.giftWallPivots.push({ pivot, axis: spec.axis, dir: spec.dir });
    }

    const lidGroup = new THREE.Group();
    lidGroup.position.set(0, wallH + 0.22, 0);

    const lidW = boxSize + 0.96;
    const lidH = 2.4;
    const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(lidW, lidH, lidW), lidAccentMat);
    lidMesh.position.y = 0.2;
    lidMesh.castShadow = true;
    lidMesh.receiveShadow = true;
    lidGroup.add(lidMesh);

    const cornerStudGeo = new THREE.CylinderGeometry(0.72, 0.76, 0.44, 16);
    const cornerOffset = half - 1.75;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const stud = new THREE.Mesh(cornerStudGeo, lidAccentMat);
        stud.position.set(sx * cornerOffset, lidH * 0.5 + 0.42, sz * cornerOffset);
        lidGroup.add(stud);
      }
    }

    const crossX = new THREE.Mesh(
      new THREE.BoxGeometry(lidW + 0.14, lidH + 0.14, ribbonW),
      ribbonMat,
    );
    crossX.position.y = 0.22;
    lidGroup.add(crossX);

    const crossZ = new THREE.Mesh(
      new THREE.BoxGeometry(ribbonW, lidH + 0.14, lidW + 0.14),
      ribbonMat,
    );
    crossZ.position.y = 0.22;
    lidGroup.add(crossZ);

    // 真实扁平折叠丝带蝴蝶结（宽缎带中空水滴结环 + 圆润束腰中结 + 燕尾飘带）
    const lidTopY = lidH * 0.5 + 0.28;
    const bowGroup = new THREE.Group();
    bowGroup.position.set(0, lidTopY, 0);

    const createFoldedRibbonLoopGeo = (sign: 1 | -1, ribbonDepth: number): THREE.ExtrudeGeometry => {
      const s = sign;
      const shape = new THREE.Shape();
      if (s > 0) {
        shape.moveTo(0, 0.14);
        shape.bezierCurveTo(1.1, 2.75, 4.15, 2.98, 4.38, 1.38);
        shape.bezierCurveTo(4.52, 0.36, 3.62, -0.02, 2.15, 0.0);
        shape.bezierCurveTo(1.1, 0.02, 0.42, 0.05, 0, 0.14);

        const hole = new THREE.Path();
        hole.moveTo(0.45, 0.36);
        hole.bezierCurveTo(1.3, 2.34, 3.74, 2.52, 3.94, 1.34);
        hole.bezierCurveTo(4.04, 0.56, 3.32, 0.24, 2.08, 0.26);
        hole.bezierCurveTo(1.22, 0.28, 0.72, 0.32, 0.45, 0.36);
        shape.holes.push(hole);
      } else {
        shape.moveTo(0, 0.14);
        shape.bezierCurveTo(-0.42, 0.05, -1.1, 0.02, -2.15, 0.0);
        shape.bezierCurveTo(-3.62, -0.02, -4.52, 0.36, -4.38, 1.38);
        shape.bezierCurveTo(-4.15, 2.98, -1.1, 2.75, 0, 0.14);

        const hole = new THREE.Path();
        hole.moveTo(-0.45, 0.36);
        hole.bezierCurveTo(-0.72, 0.32, -1.22, 0.28, -2.08, 0.26);
        hole.bezierCurveTo(-3.32, 0.24, -4.04, 0.56, -3.94, 1.34);
        hole.bezierCurveTo(-3.74, 2.52, -1.3, 2.34, -0.45, 0.36);
        shape.holes.push(hole);
      }

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: ribbonDepth,
        bevelEnabled: true,
        bevelThickness: 0.06,
        bevelSize: 0.05,
        bevelSegments: 3,
        curveSegments: 28,
      });
      geo.translate(0, 0, -ribbonDepth * 0.5);
      return geo;
    };

    const rightLoop = new THREE.Mesh(createFoldedRibbonLoopGeo(1, 2.2), ribbonMat);
    rightLoop.position.set(0.24, 0, 0);
    rightLoop.rotation.set(0, 0.15, 0.04);
    rightLoop.castShadow = true;
    rightLoop.receiveShadow = true;
    bowGroup.add(rightLoop);

    const leftLoop = new THREE.Mesh(createFoldedRibbonLoopGeo(-1, 2.2), ribbonMat);
    leftLoop.position.set(-0.24, 0, 0);
    leftLoop.rotation.set(0, -0.15, -0.04);
    leftLoop.castShadow = true;
    leftLoop.receiveShadow = true;
    bowGroup.add(leftLoop);

    // 圆润饱满的丝带束腰中结（替代生硬方块）
    const knotW = 1.44;
    const knotH = 1.12;
    const knotR = 0.38;
    const knotShape = new THREE.Shape();
    knotShape.moveTo(-knotW * 0.5 + knotR, 0);
    knotShape.lineTo(knotW * 0.5 - knotR, 0);
    knotShape.quadraticCurveTo(knotW * 0.5, 0, knotW * 0.5, knotR);
    knotShape.lineTo(knotW * 0.5, knotH - knotR);
    knotShape.quadraticCurveTo(knotW * 0.5, knotH, knotW * 0.5 - knotR, knotH);
    knotShape.lineTo(-knotW * 0.5 + knotR, knotH);
    knotShape.quadraticCurveTo(-knotW * 0.5, knotH, -knotW * 0.5, knotH - knotR);
    knotShape.lineTo(-knotW * 0.5, knotR);
    knotShape.quadraticCurveTo(-knotW * 0.5, 0, -knotW * 0.5 + knotR, 0);

    const knotDepth = 2.48;
    const knotGeo = new THREE.ExtrudeGeometry(knotShape, {
      depth: knotDepth,
      bevelEnabled: true,
      bevelThickness: 0.1,
      bevelSize: 0.08,
      bevelSegments: 4,
      curveSegments: 16,
    });
    knotGeo.translate(0, -0.04, -knotDepth * 0.5);
    const bowKnot = new THREE.Mesh(knotGeo, ribbonMat);
    bowKnot.castShadow = true;
    bowKnot.receiveShadow = true;
    bowGroup.add(bowKnot);

    // 两条自然微拱铺展在盒盖上的燕尾丝带尾
    const createTailGeo = (): THREE.ExtrudeGeometry => {
      const len = 4.55;
      const halfW = 0.92;
      const tailShape = new THREE.Shape();
      tailShape.moveTo(0, -halfW * 0.72);
      tailShape.lineTo(len, -halfW);
      tailShape.lineTo(len - 0.82, 0);
      tailShape.lineTo(len, halfW);
      tailShape.lineTo(0, halfW * 0.72);
      tailShape.closePath();

      const geo = new THREE.ExtrudeGeometry(tailShape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2,
        steps: 1,
      });
      // 翻平到 XZ 平面并给尾带叠加柔和的自然拱起垂坠弧度
      geo.rotateX(-Math.PI * 0.5);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const u = Math.max(0, Math.min(1, x / len));
        const arch = Math.sin(u * Math.PI) * 0.36 * (1 - u * 0.25);
        pos.setY(i, y + arch);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      return geo;
    };

    const tailRight = new THREE.Mesh(createTailGeo(), ribbonMat);
    tailRight.position.set(0.2, 0.04, 0.55);
    tailRight.rotation.y = -0.58;
    tailRight.castShadow = true;
    tailRight.receiveShadow = true;
    bowGroup.add(tailRight);

    const tailLeft = new THREE.Mesh(createTailGeo(), ribbonMat);
    tailLeft.position.set(-0.2, 0.04, 0.55);
    tailLeft.rotation.y = -(Math.PI - 0.58);
    tailLeft.castShadow = true;
    tailLeft.receiveShadow = true;
    bowGroup.add(tailLeft);

    lidGroup.add(bowGroup);

    root.add(lidGroup);
    this.giftLidGroup = lidGroup;
    this.giftBoxGroup = root;
    this.scene.add(root);
  }

  private setupSnowfall(): void {
    const positions = new Float32Array(this.SNOW_COUNT * 3);
    this.snowVelocities = new Float32Array(this.SNOW_COUNT);
    this.snowPhases = new Float32Array(this.SNOW_COUNT);

    for (let i = 0; i < this.SNOW_COUNT; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 96;
      positions[i * 3 + 1] = Math.random() * 60;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 96;
      this.snowVelocities[i] = 2.4 + Math.random() * 3.0;
      this.snowPhases[i] = Math.random() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.snowTexture = createSnowflakeTexture();

    const mat = new THREE.PointsMaterial({
      map: this.snowTexture,
      color: '#FFFFFF',
      size: 1.08,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });

    this.snowPoints = new THREE.Points(geo, mat);
    this.scene.add(this.snowPoints);
  }

  public setSnowEnabled(enabled: boolean): void {
    this.snowEnabled = enabled;
    this.snowPoints.visible = enabled;
  }

  private resetGiftBoxPose(): void {
    this.giftBoxGroup.position.set(0, 0, 0);
    this.giftBoxGroup.rotation.set(0, 0, 0);
    this.giftLidGroup.position.set(0, 13.82, 0);
    this.giftLidGroup.rotation.set(0, 0, 0);
    for (const w of this.giftWallPivots) {
      w.pivot.rotation.set(0, 0, 0);
    }
    for (const mat of this.giftBoxMaterials) {
      mat.opacity = 1;
    }
  }

  private hideGiftBox(): void {
    this.giftBoxState = 'hidden';
    this.giftBoxGroup.visible = false;
  }

  public showSealedGiftBox(): void {
    this.stopCelebration();
    this.physicsState = 'idle';
    this.mode = 'intro';
    this.reviewMode = false;
    this.activeSubAssemblyStepId = null;
    this.dockingAnim = null;
    this.introPlaying = false;
    this.disassembling = false;
    this.knollingTarget = 0;
    this.knollingProgress = 0;
    this.targetExplode = 0;
    this.currentExplode = 0;
    this.targetHatLift = 0;
    this.currentHatLift = 0;
    this.targetSuitOff = 0;
    this.currentSuitOff = 0;
    this.hideOuterShell = false;
    this.setKnollingHighlight(null);
    this.setHoveredBrick(null);
    this.clearAllGhosts();
    this.plinthMesh.scale.set(1, 1, 1);

    for (const entry of this.brickEntries) {
      entry.mesh.visible = false;
      entry.mesh.scale.setScalar(1);
      entry.mesh.rotation.set(0, 0, 0);
      entry.mesh.position.copy(entry.basePos);
    }

    this.resetGiftBoxPose();
    this.giftBoxGroup.visible = true;
    this.giftBoxState = 'sealed';
    this.giftBoxElapsed = 0;
    this.giftBoxTriggeredIntro = false;

    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.82;
    this.controls.target.set(0, 2.2, 0);
    this.camera.position.set(27, 26, 68);
    this.camLerpProgress = 1;
    this.controls.update();
  }

  public playUnboxToIntro(): void {
    if (this.giftBoxState === 'hidden') {
      this.playIntroShowcase();
      return;
    }
    this.giftBoxState = 'opening';
    this.giftBoxElapsed = 0;
    this.giftBoxTriggeredIntro = false;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.72;
    this.setCameraPreset('hero', false);
  }

  private updateGiftBoxAnimation(dt: number): void {
    if (this.giftBoxState === 'sealed') {
      this.giftBoxElapsed += dt;
      this.giftBoxGroup.position.y = Math.sin(this.giftBoxElapsed * 2.1) * 0.24;
      return;
    }

    if (this.giftBoxState === 'opening') {
      this.giftBoxElapsed += dt;
      const t = Math.min(1, this.giftBoxElapsed / this.GIFT_UNBOX_DURATION);
      this.giftBoxGroup.position.y = 0;

      const lidT = Math.min(1, t / 0.62);
      const lidEase = 1 - (1 - lidT) ** 3;
      this.giftLidGroup.position.y = 13.82 + lidEase * 18.5;
      this.giftLidGroup.rotation.y = lidEase * 0.75;
      this.giftLidGroup.rotation.z = lidEase * 0.16;

      const wallT = Math.max(0, Math.min(1, (t - 0.12) / 0.7));
      const wallEase = 1 - (1 - wallT) ** 3;
      const openAngle = wallEase * (Math.PI * 0.51);
      for (const w of this.giftWallPivots) {
        if (w.axis === 'x') w.pivot.rotation.x = w.dir * openAngle;
        else w.pivot.rotation.z = w.dir * openAngle;
      }

      const fadeT = Math.max(0, (t - 0.34) / 0.66);
      const opacity = Math.max(0, 1 - fadeT * fadeT);
      for (const mat of this.giftBoxMaterials) {
        mat.opacity = opacity;
      }

      if (!this.giftBoxTriggeredIntro && t >= 0.36) {
        this.giftBoxTriggeredIntro = true;
        this.startIntroWaveOnly();
      }

      if (t >= 1) {
        this.hideGiftBox();
      }
    }
  }

  private startIntroWaveOnly(): void {
    this.introElapsed = 0;
    this.introLastSoundElapsed = -0.09;
    this.introPlaying = true;
    this.introNotified = false;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.72;

    for (const entry of this.brickEntries) {
      entry.mesh.visible = false;
      entry.mesh.scale.setScalar(1);
      entry.mesh.rotation.set(0, 0, 0);
      entry.mesh.position.copy(entry.basePos);
    }
  }

  private setupConfettiParticles(): void {
    const geo = new THREE.BoxGeometry(0.96, 0.5, 0.65);
    const mat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.3,
      metalness: 0.05,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, this.CONFETTI_COUNT);
    mesh.visible = false;
    mesh.frustumCulled = false;

    const paletteHexes = [
      '#0E5FE0',
      '#38B6FF',
      '#F4C144',
      '#EA580C',
      '#58B922',
      '#F6F8FC',
    ];
    const tmpColor = new THREE.Color();
    for (let i = 0; i < this.CONFETTI_COUNT; i++) {
      tmpColor.set(paletteHexes[i % paletteHexes.length]);
      mesh.setColorAt(i, tmpColor);
      this.confettiParticles.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: 1,
        delay: 0,
      });
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

    this.confettiMesh = mesh;
    this.scene.add(mesh);
  }

  private stopCelebration(): void {
    if (this.celebration.active || this.celebration.tipAmount > 0.001 || this.hatTipAnim.active) {
      this.celebration.active = false;
      this.celebration.tipAmount = 0;
      this.hatTipAnim.active = false;
      this.hatTipAnim.amount = 0;
      this.confettiMesh.visible = false;
      if (this.mode !== 'intro') {
        this.controls.autoRotate = false;
      }
      for (const entry of this.brickEntries) {
        if (entry.brick.stepId === 10) {
          entry.mesh.rotation.set(0, 0, 0);
        }
      }
    }
  }

  /** 赏玩态点击小橘帽触发一次俏皮掀帽致意 */
  public triggerHatTip(): void {
    if (
      this.mode !== 'showcase' ||
      this.knollingTarget > 0.1 ||
      this.physicsState !== 'idle' ||
      this.targetSuitOff > 0.1 ||
      this.targetHatLift > 0.05 ||
      this.targetExplode > 0.08
    ) {
      return;
    }
    this.hatTipAnim = {
      active: true,
      elapsed: 0,
      duration: 1.15,
      closePlayed: false,
      amount: 0,
    };
    this.callbacks.onHatTipSound?.(true);
  }

  public triggerPhysicsCollapse(): void {
    this.stopCelebration();
    this.mode = 'showcase';
    this.reviewMode = false;
    this.activeSubAssemblyStepId = null;
    this.dockingAnim = null;
    this.introPlaying = false;
    this.disassembling = false;
    this.knollingTarget = 0;
    this.knollingProgress = 0;
    this.targetExplode = 0;
    this.currentExplode = 0;
    this.targetHatLift = 0;
    this.currentHatLift = 0;
    this.targetSuitOff = 0;
    this.currentSuitOff = 0;
    this.hideOuterShell = false;
    this.setKnollingHighlight(null);
    this.setHoveredBrick(null);
    this.clearAllGhosts();
    this.controls.autoRotate = false;

    this.physicsState = 'collapsed';
    this.plinthMesh.scale.set(1.92, 1, 1.92);

    const centerY = this.blueprint.center[1];
    for (const entry of this.brickEntries) {
      entry.mesh.visible = true;
      entry.mesh.scale.setScalar(1);

      const p = entry.physics;
      p.pos.copy(entry.basePos);
      p.rot.set(0, 0, 0);

      const heightRatio = Math.max(0.15, entry.basePos.y / Math.max(centerY * 2.0, 1));
      const radialLen = Math.hypot(entry.basePos.x, entry.basePos.z) || 1;
      const radialSpeed = (6.8 + Math.random() * 12.0) * (0.55 + heightRatio * 0.85);
      const nx = entry.basePos.x / radialLen;
      const nz = entry.basePos.z / radialLen;

      p.vel.set(
        nx * radialSpeed + 3.0 + (Math.random() - 0.5) * 6.8,
        3.6 + Math.random() * 9.8 + heightRatio * 4.2,
        nz * radialSpeed + 2.0 + (Math.random() - 0.5) * 6.8,
      );
      p.angVel.set(
        (Math.random() - 0.5) * 11,
        (Math.random() - 0.5) * 11,
        (Math.random() - 0.5) * 11,
      );
    }

    this.camLerpStart = this.camera.position.clone();
    this.camLerpEnd = new THREE.Vector3(38, 48, 98);
    this.targetLerpStart = this.controls.target.clone();
    this.targetLerpEnd = new THREE.Vector3(0, 3.6, 0);
    this.camLerpProgress = 0;
  }

  public pokePhysicsPile(worldCenter?: THREE.Vector3): void {
    if (this.physicsState !== 'collapsed') return;
    let movedAny = false;

    for (const entry of this.brickEntries) {
      const p = entry.physics;
      if (worldCenter) {
        const dx = p.pos.x - worldCenter.x;
        const dz = p.pos.z - worldCenter.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 16.5) continue;
        const falloff = 1 - dist / 16.5;
        const inv = 1 / Math.max(dist, 0.6);
        const push = (9 + Math.random() * 9) * falloff;
        p.vel.x += dx * inv * push + (Math.random() - 0.5) * 3.5;
        p.vel.z += dz * inv * push + (Math.random() - 0.5) * 3.5;
        p.vel.y = Math.max(p.vel.y, (5.5 + Math.random() * 8.5) * (0.45 + falloff * 0.55));
        p.angVel.set(
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 12,
        );
        movedAny = true;
      } else {
        const angle = Math.random() * Math.PI * 2;
        const push = 4 + Math.random() * 9.5;
        p.vel.x += Math.cos(angle) * push;
        p.vel.z += Math.sin(angle) * push;
        p.vel.y = Math.max(p.vel.y, 7 + Math.random() * 11);
        p.angVel.set(
          (Math.random() - 0.5) * 13,
          (Math.random() - 0.5) * 13,
          (Math.random() - 0.5) * 13,
        );
        movedAny = true;
      }
    }

    if (movedAny) {
      this.callbacks.onPhysicsPoke?.();
    }
  }

  public triggerPhysicsRewind(): void {
    if (this.physicsState !== 'collapsed') return;
    this.physicsState = 'rewinding';
    this.rewindElapsed = 0;

    const maxLayer = Math.max(this.blueprint.bounds.maxY, 1);
    for (const entry of this.brickEntries) {
      const p = entry.physics;
      p.rewindStartPos.copy(entry.mesh.position);
      p.rewindStartQuat.copy(entry.mesh.quaternion);
      p.rewindDelay = (entry.brick.y / maxLayer) * 0.34 + Math.random() * 0.08;
    }
    this.setCameraPreset('hero', false);
  }

  public playVictoryCelebration(): void {
    this.stopCelebration();
    this.enterShowcaseMode();
    this.setCameraPreset('hero', false);

    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 1.38;

    this.celebration = {
      active: true,
      elapsed: 0,
      duration: 4.3,
      orbitEnd: 5.2,
      tipOpenPlayed: false,
      tipClosePlayed: false,
      tipAmount: 0,
    };

    for (let i = 0; i < this.CONFETTI_COUNT; i++) {
      const p = this.confettiParticles[i];
      const angle = (i / this.CONFETTI_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const radius = 6.5 + Math.random() * 8.5;
      const startY = 18 + Math.random() * 12;
      p.pos.set(Math.cos(angle) * radius, startY, Math.sin(angle) * radius);

      const radialSpeed = 4.8 + Math.random() * 7.8;
      p.vel.set(
        Math.cos(angle) * radialSpeed + (Math.random() - 0.5) * 2.5,
        10.5 + Math.random() * 11,
        Math.sin(angle) * radialSpeed + (Math.random() - 0.5) * 2.5,
      );
      p.rot.set(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
      );
      p.rotVel.set(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
      );
      p.scale = 0.75 + Math.random() * 0.58;
      p.delay = Math.random() * 0.32;

      this.confettiDummy.position.copy(p.pos);
      this.confettiDummy.scale.setScalar(0.001);
      this.confettiDummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, this.confettiDummy.matrix);
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    this.confettiMesh.visible = true;
  }

  private bindPointerEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('pointerleave', this.handlePointerLeave);
  }

  private updatePointerNdc(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private pickGhostBrickId(e: PointerEvent): string | null {
    if (this.mode !== 'building' || this.disassembling || this.activeGhostMeshes.length === 0) {
      return null;
    }
    this.updatePointerNdc(e);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.activeGhostMeshes, false);
    if (hits.length === 0) return null;
    const hitId = hits[0].object.userData.brickId;
    return typeof hitId === 'string' ? hitId : null;
  }

  private pickKnollingGroupKey(e: PointerEvent): string | null {
    if (this.mode !== 'showcase' || this.knollingTarget <= 0.5 || this.knollingProgress <= 0.85) {
      return null;
    }
    this.updatePointerNdc(e);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.modelGroup.children, false);
    if (hits.length === 0) return null;
    const key = hits[0].object.userData.knollingGroupKey;
    return typeof key === 'string' ? key : null;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.pointerDownPos = { x: e.clientX, y: e.clientY, time: performance.now() };
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (e.buttons !== 0) {
      this.setHoveredBrick(null);
      return;
    }

    if (this.mode === 'building' && !this.disassembling) {
      const hitId = this.pickGhostBrickId(e);
      this.setHoveredBrick(hitId);
      return;
    }

    if (
      this.mode === 'showcase' &&
      this.knollingTarget < 0.1 &&
      this.physicsState === 'idle' &&
      this.targetSuitOff < 0.1 &&
      this.targetHatLift < 0.05 &&
      this.targetExplode < 0.08
    ) {
      this.updatePointerNdc(e);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const hitHat = this.raycaster.intersectObjects(this.hatMeshes, false).length > 0;
      this.renderer.domElement.style.cursor = hitHat ? 'pointer' : '';
      return;
    }

    this.setHoveredBrick(null);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.pointerDownPos) return;
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    const elapsed = performance.now() - this.pointerDownPos.time;
    this.pointerDownPos = null;

    if (Math.hypot(dx, dy) > 6 || elapsed > 360) return;

    if (this.mode === 'building') {
      const hitId = this.pickGhostBrickId(e);
      if (hitId) {
        this.setHoveredBrick(null);
        this.callbacks.onGhostClick?.(hitId);
      }
      return;
    }

    if (this.mode === 'showcase' && this.knollingTarget > 0.5 && this.knollingProgress > 0.85) {
      const hitGroupKey = this.pickKnollingGroupKey(e);
      if (hitGroupKey) {
        this.callbacks.onKnollingSelect?.(hitGroupKey);
      } else if (this.highlightedKnollingGroupKey !== null) {
        this.callbacks.onKnollingSelect?.(null);
      }
      return;
    }

    if (this.mode === 'showcase' && this.physicsState === 'collapsed') {
      this.updatePointerNdc(e);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const brickHits = this.raycaster.intersectObjects(this.modelGroup.children, false);
      if (brickHits.length > 0) {
        this.pokePhysicsPile(brickHits[0].point);
      } else if (this.raycaster.ray.intersectPlane(this.floorPlane, this.tmpRayPoint)) {
        this.pokePhysicsPile(this.tmpRayPoint);
      }
      return;
    }

    if (
      this.mode === 'showcase' &&
      this.knollingTarget < 0.1 &&
      this.physicsState === 'idle' &&
      this.targetSuitOff < 0.1 &&
      this.targetHatLift < 0.05 &&
      this.targetExplode < 0.08
    ) {
      this.updatePointerNdc(e);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      if (this.raycaster.intersectObjects(this.hatMeshes, false).length > 0) {
        this.triggerHatTip();
      }
    }
  };

  private handlePointerLeave = (): void => {
    this.pointerDownPos = null;
    this.setHoveredBrick(null);
  };

  private getEntryTargetPos(entry: BrickMeshEntry, target = new THREE.Vector3()): THREE.Vector3 {
    target.copy(entry.basePos);
    if (
      this.mode === 'building' &&
      !this.reviewMode &&
      this.activeSubAssemblyStepId !== null &&
      entry.brick.stepId === this.activeSubAssemblyStepId
    ) {
      target.add(entry.subAssemblyOffset);
    }
    return target;
  }

  private setHoveredBrick(brickId: string | null): void {
    if (this.hoveredBrickId === brickId) return;

    if (this.hoveredBrickId) {
      const prev = this.entryById.get(this.hoveredBrickId);
      if (prev) {
        prev.ghostMesh.material = this.ghostMaterials.get(prev.brick.color)!;
        this.getEntryTargetPos(prev, prev.ghostMesh.position);
      }
    }

    this.hoveredBrickId = brickId;

    if (brickId) {
      const next = this.entryById.get(brickId);
      if (next && next.ghostMesh.visible) {
        next.ghostMesh.material = this.hoveredGhostMaterial;
        const rest = this.getEntryTargetPos(next);
        next.ghostMesh.position.set(rest.x, rest.y + 0.18, rest.z);
        this.renderer.domElement.style.cursor = 'pointer';
        return;
      }
    }

    this.renderer.domElement.style.cursor = '';
  }

  public playIntroShowcase(): void {
    this.stopCelebration();
    this.hideGiftBox();
    this.physicsState = 'idle';
    this.mode = 'intro';
    this.reviewMode = false;
    this.activeSubAssemblyStepId = null;
    this.dockingAnim = null;
    this.disassembling = false;
    this.targetExplode = 0;
    this.currentExplode = 0;
    this.targetHatLift = 0;
    this.currentHatLift = 0;
    this.targetSuitOff = 0;
    this.currentSuitOff = 0;
    this.knollingTarget = 0;
    this.knollingProgress = 0;
    this.hideOuterShell = false;
    this.setKnollingHighlight(null);
    this.setHoveredBrick(null);
    this.clearAllGhosts();
    this.plinthMesh.scale.set(1, 1, 1);

    this.setCameraPreset('hero', false);
    this.startIntroWaveOnly();
  }

  public playDisassembleTransition(onComplete: () => void): void {
    this.stopCelebration();
    this.hideGiftBox();
    this.physicsState = 'idle';
    this.reviewMode = false;
    this.activeSubAssemblyStepId = null;
    this.dockingAnim = null;
    this.disassembling = true;
    this.disassembleElapsed = 0;
    this.onDisassembleDone = onComplete;
    this.introPlaying = false;
    this.knollingTarget = 0;
    this.knollingProgress = 0;
    this.targetSuitOff = 0;
    this.currentSuitOff = 0;
    this.targetHatLift = 0;
    this.currentHatLift = 0;
    this.setKnollingHighlight(null);
    this.plinthMesh.scale.set(1, 1, 1);
    this.controls.autoRotate = false;
    this.setHoveredBrick(null);
    this.clearAllGhosts();
  }

  public enterShowcaseMode(): void {
    this.stopCelebration();
    this.hideGiftBox();
    this.physicsState = 'idle';
    this.mode = 'showcase';
    this.reviewMode = false;
    this.activeSubAssemblyStepId = null;
    this.dockingAnim = null;
    this.introPlaying = false;
    this.disassembling = false;
    this.knollingTarget = 0;
    this.knollingProgress = 0;
    this.setKnollingHighlight(null);
    this.plinthMesh.scale.set(1, 1, 1);
    this.controls.autoRotate = false;
    this.setHoveredBrick(null);
    this.clearAllGhosts();

    for (const entry of this.brickEntries) {
      entry.dropProgress = 1;
      entry.mesh.scale.setScalar(1);
      entry.mesh.rotation.set(0, 0, 0);
      entry.mesh.position.copy(entry.basePos);
    }
    this.applyShowcaseTransformsAndVisibility();
  }

  public enterReviewStep(maxStepId: BuildStepId): void {
    this.stopCelebration();
    this.hideGiftBox();
    this.physicsState = 'idle';
    this.reviewMode = true;
    this.mode = 'building';
    this.activeSubAssemblyStepId = null;
    this.dockingAnim = null;
    this.introPlaying = false;
    this.disassembling = false;
    this.knollingTarget = 0;
    this.knollingProgress = 0;
    this.targetExplode = 0;
    this.currentExplode = 0;
    this.targetHatLift = 0;
    this.currentHatLift = 0;
    this.targetSuitOff = 0;
    this.currentSuitOff = 0;
    this.hideOuterShell = false;
    this.controls.autoRotate = false;
    this.setKnollingHighlight(null);
    this.setHoveredBrick(null);
    this.clearAllGhosts();
    this.plinthMesh.scale.set(1, 1, 1);

    for (const entry of this.brickEntries) {
      const visible = entry.brick.stepId <= maxStepId;
      entry.mesh.visible = visible;
      entry.mesh.rotation.set(0, 0, 0);
      entry.dropTargetPos.copy(entry.basePos);
      if (visible && entry.brick.stepId === maxStepId) {
        entry.dropProgress = 0.55;
        entry.mesh.position.set(entry.basePos.x, entry.basePos.y + 2.4, entry.basePos.z);
        entry.mesh.scale.setScalar(0.94);
      } else {
        entry.dropProgress = 1;
        entry.mesh.position.copy(entry.basePos);
        entry.mesh.scale.setScalar(1);
      }
    }
  }

  public setKnollingActive(active: boolean): void {
    this.stopCelebration();
    this.hideGiftBox();
    this.physicsState = 'idle';
    this.knollingTarget = active ? 1 : 0;
    if (active) {
      this.targetExplode = 0;
      this.currentExplode = 0;
      this.targetHatLift = 0;
      this.currentHatLift = 0;
      this.targetSuitOff = 0;
      this.currentSuitOff = 0;
      this.hideOuterShell = false;
      this.applyShowcaseTransformsAndVisibility();
      this.setCameraPreset('knolling');
    } else {
      this.setKnollingHighlight(null);
      this.setCameraPreset('hero');
    }
  }

  public setKnollingHighlight(groupKey: string | null): void {
    if (this.highlightedKnollingGroupKey === groupKey) return;
    this.highlightedKnollingGroupKey = groupKey;
    for (const entry of this.brickEntries) {
      const mat =
        groupKey === null || entry.knollingPose?.groupKey === groupKey
          ? this.solidMaterials.get(entry.brick.color)!
          : this.dimmedMaterials.get(entry.brick.color)!;
      entry.mesh.material = mat;
    }
    if (this.mode === 'showcase' && this.knollingProgress > 0.99) {
      this.applyKnollingTransform(1);
    }
  }

  public syncBuildState(
    placedIds: Set<string>,
    activeGhostIds: Set<string>,
    newlyPlacedIds: string[] = [],
    activeSubAssemblyStepId: BuildStepId | null = null,
  ): void {
    this.stopCelebration();
    this.hideGiftBox();
    this.physicsState = 'idle';
    this.mode = 'building';
    this.reviewMode = false;
    this.activeSubAssemblyStepId = activeSubAssemblyStepId;
    this.introPlaying = false;
    this.disassembling = false;
    this.controls.autoRotate = false;
    this.targetExplode = 0;
    this.currentExplode = 0;
    this.targetHatLift = 0;
    this.currentHatLift = 0;
    this.targetSuitOff = 0;
    this.currentSuitOff = 0;
    this.knollingTarget = 0;
    this.knollingProgress = 0;
    this.hideOuterShell = false;
    this.setKnollingHighlight(null);
    this.plinthMesh.scale.set(1, 1, 1);

    this.activeGhostIds = activeGhostIds;
    const newlySet = new Set(newlyPlacedIds);

    if (this.hoveredBrickId && !activeGhostIds.has(this.hoveredBrickId)) {
      this.setHoveredBrick(null);
    }

    this.activeGhostMeshes = [];

    for (const entry of this.brickEntries) {
      const id = entry.brick.id;
      const isPlaced = placedIds.has(id);
      const isGhost = !isPlaced && activeGhostIds.has(id);

      entry.mesh.visible = isPlaced;
      entry.ghostMesh.visible = isGhost;

      const restPos = this.getEntryTargetPos(entry);
      entry.dropTargetPos.copy(restPos);

      const isDockingThisBrick =
        this.dockingAnim !== null && this.dockingAnim.stepId === entry.brick.stepId;

      if (isPlaced) {
        entry.mesh.rotation.set(0, 0, 0);
        if (newlySet.has(id) && !isDockingThisBrick) {
          entry.dropProgress = 0;
          entry.mesh.position.set(restPos.x, restPos.y + 6.4, restPos.z);
          entry.mesh.scale.setScalar(0.86);
        } else if (entry.dropProgress >= 1 && !isDockingThisBrick) {
          entry.mesh.position.copy(restPos);
          entry.mesh.scale.setScalar(1);
        }
      }

      if (isGhost) {
        entry.ghostMesh.position.copy(restPos);
        const isHovered = this.hoveredBrickId === id;
        entry.ghostMesh.material = isHovered
          ? this.hoveredGhostMaterial
          : this.ghostMaterials.get(entry.brick.color)!;
        this.activeGhostMeshes.push(entry.ghostMesh);
      }
    }
  }

  public triggerSubAssemblyDock(stepId: BuildStepId): void {
    this.dockingAnim = {
      stepId,
      elapsed: 0,
      duration: 0.72,
      playedSnap: false,
    };
    for (const entry of this.brickEntries) {
      if (entry.brick.stepId === stepId && entry.mesh.visible) {
        entry.dropProgress = 1;
        entry.mesh.scale.setScalar(1);
        entry.mesh.position.copy(entry.basePos).add(entry.subAssemblyOffset);
      }
    }
  }

  public setHighlightedTrayColor(color: BrickColorId | null): void {
    this.hoveredTrayColor = color;
  }

  private clearAllGhosts(): void {
    this.activeGhostMeshes = [];
    this.activeGhostIds.clear();
    for (const entry of this.brickEntries) {
      entry.ghostMesh.visible = false;
    }
  }

  public setExplodeFactor(factor: number): void {
    this.targetExplode = Math.max(0, Math.min(1, factor));
  }

  public setHideOuterShell(hide: boolean): void {
    this.hideOuterShell = hide;
    if (this.mode === 'showcase' && this.knollingTarget < 0.1 && this.physicsState === 'idle') {
      this.applyShowcaseTransformsAndVisibility();
    }
  }

  public setHideHat(hide: boolean): void {
    this.targetHatLift = hide ? 1 : 0;
  }

  public setSuitOff(suitOff: boolean): void {
    const next = suitOff ? 1 : 0;
    if (this.targetSuitOff !== next) {
      this.targetSuitOff = next;
      if (this.mode === 'showcase' && this.knollingTarget < 0.1 && this.physicsState === 'idle') {
        this.setCameraPreset(this.activePreset, false);
      }
    }
  }

  private applyShowcaseTransformsAndVisibility(): void {
    const hideHatFully = this.currentHatLift > 0.96;
    const suitFullyOff = this.currentSuitOff > 0.96;
    const carrotDropDist = (CARROT_BOTTOM_Y - CARROT_BASE_GROUND_Y) * this.blueprint.brickHeight;
    const suitEase = 1 - (1 - this.currentSuitOff) ** 3;
    const tipEase = Math.max(this.celebration.tipAmount, this.hatTipAnim.amount);

    for (const entry of this.brickEntries) {
      const { brick, mesh, basePos, explodeOffset, suitScatterOffset } = entry;

      const isSnowmanSuitPart =
        brick.stepId === 2 || (brick.stepId >= 6 && brick.stepId <= 10);
      const isCarrotWholePart =
        brick.stepId === 3 || brick.stepId === 4 || brick.stepId === 5;

      const hiddenByCutaway =
        this.hideOuterShell &&
        (brick.stepId === 6 ||
          brick.stepId === 9 ||
          (brick.stepId === 3 && !brick.color.startsWith('core_')));

      const isHatPart = brick.stepId === 10;
      const hiddenByHat = isHatPart && hideHatFully;
      const hiddenBySuitOff = isSnowmanSuitPart && suitFullyOff;

      mesh.visible = !hiddenByCutaway && !hiddenByHat && !hiddenBySuitOff;
      if (!mesh.visible) continue;

      let ox = explodeOffset.x * this.currentExplode;
      let oy = explodeOffset.y * this.currentExplode;
      let oz = explodeOffset.z * this.currentExplode;
      let scale = 1;
      mesh.rotation.set(0, 0, 0);

      if (isCarrotWholePart && this.currentSuitOff > 0.001) {
        oy -= carrotDropDist * suitEase;
      }

      if (isSnowmanSuitPart && this.currentSuitOff > 0.001) {
        ox += suitScatterOffset.x * suitEase;
        oy += suitScatterOffset.y * suitEase;
        oz += suitScatterOffset.z * suitEase;
        scale = Math.min(scale, Math.max(0.01, 1 - suitEase * 0.96));
      }

      if (isHatPart && this.currentHatLift > 0.002 && !suitFullyOff) {
        const s = this.currentHatLift;
        ox += s * 6.0;
        oy += s * 9.5;
        oz -= s * 3.5;
        scale = Math.min(scale, Math.max(0.01, 1 - s * 0.95));
      } else if (isHatPart && tipEase > 0.001 && !suitFullyOff) {
        ox += tipEase * 2.0;
        oy += tipEase * 4.2;
        oz -= tipEase * 2.0;
        mesh.rotation.z = -tipEase * 0.14;
      }

      mesh.scale.setScalar(scale);
      mesh.position.set(basePos.x + ox, basePos.y + oy, basePos.z + oz);
    }
  }

  public setCameraPreset(preset: CameraPreset, immediate = false, focusLayerY?: number): void {
    this.activePreset = preset;
    const defaultTargetY = this.blueprint.center[1] * 0.94;
    const isFocusedBuild = focusLayerY !== undefined;
    const isStandalone =
      this.mode === 'showcase' &&
      this.knollingTarget < 0.1 &&
      this.physicsState === 'idle' &&
      this.targetSuitOff > 0.5;

    const targetY =
      preset === 'knolling' || preset === 'top'
        ? 3.8
        : isFocusedBuild
          ? Math.max(2.6, focusLayerY * this.blueprint.brickHeight * 0.94)
          : isStandalone
            ? defaultTargetY - 5.4
            : defaultTargetY;

    const distScale = isFocusedBuild ? 0.88 : isStandalone ? 0.88 : 1.08;
    const nextTarget = new THREE.Vector3(preset === 'knolling' ? 4.0 : 0, targetY, 0);
    const dest = new THREE.Vector3();

    switch (preset) {
      case 'knolling':
        dest.set(4.0, 68, 102);
        break;
      case 'top':
        dest.set(4.0, 128, 14);
        break;
      case 'front':
        dest.set(0, targetY + 4.5 * distScale, 86 * distScale);
        break;
      case 'side':
        dest.set(88 * distScale, targetY + 8 * distScale, 8);
        break;
      case 'back':
        dest.set(0, targetY + 9 * distScale, -86 * distScale);
        break;
      case 'hero':
      default:
        dest.set(30 * distScale, targetY + 18 * distScale, 78 * distScale);
        break;
    }

    if (immediate) {
      this.controls.target.copy(nextTarget);
      this.camera.position.copy(dest);
      this.camLerpProgress = 1;
      this.controls.update();
    } else {
      this.camLerpStart = this.camera.position.clone();
      this.camLerpEnd = dest;
      this.targetLerpStart = this.controls.target.clone();
      this.targetLerpEnd = nextTarget;
      this.camLerpProgress = 0;
    }
  }

  public captureSnapshotDataUrl(options?: { transparent?: boolean }): string {
    if (options?.transparent) {
      const prevBg = this.scene.background;
      const prevFog = this.scene.fog;
      const prevPlinthVisible = this.plinthMesh.visible;
      const prevShadowVisible = this.shadowPlane.visible;
      const prevSnowVisible = this.snowPoints.visible;

      this.scene.background = null;
      this.scene.fog = null;
      this.plinthMesh.visible = false;
      this.shadowPlane.visible = false;
      this.snowPoints.visible = false;
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.render(this.scene, this.camera);
      const dataUrl = this.renderer.domElement.toDataURL('image/png');

      this.scene.background = prevBg;
      this.scene.fog = prevFog;
      this.plinthMesh.visible = prevPlinthVisible;
      this.shadowPlane.visible = prevShadowVisible;
      this.snowPoints.visible = prevSnowVisible;
      this.renderer.setClearColor(0xe8eff7, 1);
      this.renderer.render(this.scene, this.camera);
      return dataUrl;
    }

    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/png');
  }

  public exportSnapshotPng(filename = 'mojo-snowman-bricks.png'): void {
    const dataUrl = this.captureSnapshotDataUrl();
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  private computeResponsiveFov(aspect: number): number {
    if (aspect >= 0.95) return 28;
    const ratio = Math.max(0.54, aspect / 0.95);
    return Math.min(46, 28 / ratio);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width === 0 || height === 0) return;
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.fov = this.computeResponsiveFov(aspect);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private updateIntroAnimation(dt: number): void {
    if (!this.introPlaying) return;

    this.introElapsed += dt;
    const normalized = this.introElapsed / this.INTRO_DURATION;

    if (normalized <= 0.98 && this.introElapsed - this.introLastSoundElapsed >= 0.088) {
      this.introLastSoundElapsed = this.introElapsed;
      this.callbacks.onIntroBrickTick?.(normalized);
    }

    for (const entry of this.brickEntries) {
      const localT = (normalized - entry.introDelay) / 0.18;
      if (localT <= 0) {
        entry.mesh.visible = false;
      } else if (localT < 1) {
        entry.mesh.visible = true;
        const ease = 1 - (1 - localT) ** 3;
        const dropY = (1 - ease) * 10.5;
        entry.mesh.position.set(entry.basePos.x, entry.basePos.y + dropY, entry.basePos.z);
        entry.mesh.scale.setScalar(0.82 + 0.18 * ease);
      } else {
        entry.mesh.visible = true;
        entry.mesh.position.copy(entry.basePos);
        entry.mesh.scale.setScalar(1);
      }
    }

    if (normalized >= 1.04) {
      this.introPlaying = false;
      if (!this.introNotified) {
        this.introNotified = true;
        this.callbacks.onIntroComplete?.();
      }
    }
  }

  private updateDisassembleAnimation(dt: number): void {
    if (!this.disassembling) return;
    this.disassembleElapsed += dt;
    const t = Math.min(1, this.disassembleElapsed / this.DISASSEMBLE_DURATION);
    const ease = t * t;

    for (const entry of this.brickEntries) {
      if (!entry.mesh.visible) continue;
      entry.mesh.position
        .copy(entry.basePos)
        .addScaledVector(entry.explodeOffset, ease * 1.45);
      entry.mesh.position.y += ease * 4.5;
      entry.mesh.scale.setScalar(Math.max(0.01, 1 - ease));
    }

    if (t >= 1) {
      this.disassembling = false;
      for (const entry of this.brickEntries) {
        entry.mesh.scale.setScalar(1);
        entry.mesh.position.copy(entry.basePos);
      }
      const cb = this.onDisassembleDone;
      this.onDisassembleDone = null;
      cb?.();
    }
  }

  private updateBuildingAnimations(dt: number): void {
    if (this.dockingAnim) {
      this.dockingAnim.elapsed += dt;
      const holdPhase = 0.16;
      const moveDuration = Math.max(0.1, this.dockingAnim.duration - holdPhase);
      const rawT = Math.max(0, Math.min(1, (this.dockingAnim.elapsed - holdPhase) / moveDuration));

      const c1 = 1.45;
      const c3 = c1 + 1;
      const easeBack = rawT <= 0 ? 0 : 1 + c3 * (rawT - 1) ** 3 + c1 * (rawT - 1) ** 2;
      const offsetFactor = Math.max(-0.02, 1 - easeBack);

      for (const entry of this.brickEntries) {
        if (entry.brick.stepId === this.dockingAnim.stepId && entry.mesh.visible) {
          entry.mesh.position
            .copy(entry.basePos)
            .addScaledVector(entry.subAssemblyOffset, offsetFactor);
          entry.mesh.scale.setScalar(1);
        }
      }

      if (rawT >= 0.86 && !this.dockingAnim.playedSnap) {
        this.dockingAnim.playedSnap = true;
        this.callbacks.onSubAssemblyDocked?.(this.dockingAnim.stepId);
      }

      if (this.dockingAnim.elapsed >= this.dockingAnim.duration) {
        const finishedId = this.dockingAnim.stepId;
        this.dockingAnim = null;
        for (const entry of this.brickEntries) {
          if (entry.brick.stepId === finishedId && entry.mesh.visible) {
            entry.mesh.position.copy(entry.basePos);
            entry.mesh.scale.setScalar(1);
          }
        }
      }
    }

    for (const entry of this.brickEntries) {
      if (this.dockingAnim && entry.brick.stepId === this.dockingAnim.stepId) continue;
      if (entry.dropProgress < 1) {
        entry.dropProgress = Math.min(1, entry.dropProgress + dt / 0.22);
        const t = entry.dropProgress;
        const c1 = 1.70158;
        const c3 = c1 + 1;
        const easeBack = 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
        const clampedEase = Math.min(1.03, easeBack);
        const yOffset = (1 - clampedEase) * 6.4;
        const target = entry.dropTargetPos;
        entry.mesh.position.set(
          target.x,
          Math.max(target.y - 0.08, target.y + yOffset),
          target.z,
        );
        entry.mesh.scale.setScalar(0.86 + 0.14 * Math.min(1, t * 1.35));

        if (entry.dropProgress >= 1) {
          entry.mesh.position.copy(target);
          entry.mesh.scale.setScalar(1);
        }
      }
    }

    this.ghostPulseTime += dt;
    const pulse = 0.5 + 0.5 * Math.sin(this.ghostPulseTime * 3.4);
    for (const [colorId, mat] of this.ghostMaterials) {
      const highlighted = this.hoveredTrayColor === colorId;
      mat.opacity = highlighted ? 0.66 + pulse * 0.14 : 0.42 + pulse * 0.12;
      mat.emissiveIntensity = highlighted ? 0.36 : 0.08 + pulse * 0.08;
    }
  }

  private applyKnollingTransform(progress: number): void {
    const easePlinth = progress * progress * (3 - 2 * progress);
    this.plinthMesh.scale.set(1 + easePlinth * 0.78, 1, 1 + easePlinth * 0.52);

    for (const entry of this.brickEntries) {
      const kp = entry.knollingPose;
      if (!kp) continue;

      const localRaw = (progress - kp.stagger) / (1 - 0.48);
      const localT = Math.max(0, Math.min(1, localRaw));
      const ease =
        localT < 0.5 ? 4 * localT * localT * localT : 1 - (-2 * localT + 2) ** 3 / 2;

      const arcLift = Math.sin(ease * Math.PI) * 12.5;
      const highlightLift =
        progress >= 0.99 &&
        this.highlightedKnollingGroupKey !== null &&
        kp.groupKey === this.highlightedKnollingGroupKey
          ? 0.5
          : 0;

      entry.mesh.position.set(
        THREE.MathUtils.lerp(entry.basePos.x, kp.x, ease),
        THREE.MathUtils.lerp(entry.basePos.y, kp.y, ease) + arcLift + highlightLift,
        THREE.MathUtils.lerp(entry.basePos.z, kp.z, ease),
      );
      entry.mesh.rotation.set(0, kp.rotateY * ease, 0);
      entry.mesh.scale.setScalar(1);
    }
  }

  private updatePhysicsSimulation(dt: number): void {
    if (this.physicsState === 'collapsed') {
      const gravity = -38.0;
      const maxRadius = 42.5;
      const halfPi = Math.PI * 0.5;

      for (const entry of this.brickEntries) {
        const p = entry.physics;
        p.vel.y += gravity * dt;
        p.pos.addScaledVector(p.vel, dt);

        p.rot.x += p.angVel.x * dt;
        p.rot.y += p.angVel.y * dt;
        p.rot.z += p.angVel.z * dt;

        this.tmpRotMat.makeRotationFromEuler(p.rot);
        const e = this.tmpRotMat.elements;
        const m10 = e[1];
        const m11 = e[5];
        const m12 = e[9];
        const downReach = Math.abs(m10) * p.hx + Math.abs(m11) * p.hy + Math.abs(m12) * p.hz;
        const minAllowedY = downReach - m11 * p.hy + p.floorBias;

        if (p.pos.y <= minAllowedY) {
          p.pos.y = minAllowedY;
          if (p.vel.y < -2.2) {
            p.vel.y = -p.vel.y * 0.32;
          } else {
            p.vel.y = 0;
          }
          const drag = Math.pow(0.055, dt);
          p.vel.x *= drag;
          p.vel.z *= drag;
          const angDrag = Math.pow(0.035, dt);
          p.angVel.multiplyScalar(angDrag);

          if (Math.abs(p.vel.y) < 0.1 && Math.hypot(p.vel.x, p.vel.z) < 0.9) {
            const isLongBrick = Math.max(entry.brick.w, entry.brick.d) >= 3;
            const snapUnit = isLongBrick ? Math.PI : halfPi;
            const snapX = Math.round(p.rot.x / snapUnit) * snapUnit;
            const snapZ = Math.round(p.rot.z / snapUnit) * snapUnit;
            p.rot.x += (snapX - p.rot.x) * Math.min(1, dt * 10);
            p.rot.z += (snapZ - p.rot.z) * Math.min(1, dt * 10);

            this.tmpRotMat.makeRotationFromEuler(p.rot);
            const e2 = this.tmpRotMat.elements;
            const downReach2 =
              Math.abs(e2[1]) * p.hx + Math.abs(e2[5]) * p.hy + Math.abs(e2[9]) * p.hz;
            p.pos.y = downReach2 - e2[5] * p.hy + p.floorBias;
          }
        } else {
          const airDrag = 1 - 0.12 * dt;
          p.vel.x *= airDrag;
          p.vel.z *= airDrag;
        }

        const r = Math.hypot(p.pos.x, p.pos.z);
        if (r > maxRadius) {
          const scale = maxRadius / r;
          p.pos.x *= scale;
          p.pos.z *= scale;
          p.vel.x *= -0.45;
          p.vel.z *= -0.45;
        }

        entry.mesh.position.copy(p.pos);
        entry.mesh.rotation.copy(p.rot);
      }
      return;
    }

    if (this.physicsState === 'rewinding') {
      this.rewindElapsed += dt;
      const rawProgress = Math.min(1, this.rewindElapsed / this.REWIND_DURATION);
      const easePlinth = rawProgress * rawProgress * (3 - 2 * rawProgress);
      const plinthScale = THREE.MathUtils.lerp(1.92, 1.0, easePlinth);
      this.plinthMesh.scale.set(plinthScale, 1, plinthScale);

      for (const entry of this.brickEntries) {
        const p = entry.physics;
        const localRaw = (rawProgress - p.rewindDelay) / (1 - 0.42);
        const localT = Math.max(0, Math.min(1, localRaw));
        const ease =
          localT < 0.5 ? 4 * localT * localT * localT : 1 - (-2 * localT + 2) ** 3 / 2;
        const lift = Math.sin(ease * Math.PI) * 5.6;

        entry.mesh.position.set(
          THREE.MathUtils.lerp(p.rewindStartPos.x, entry.basePos.x, ease),
          THREE.MathUtils.lerp(p.rewindStartPos.y, entry.basePos.y, ease) + lift,
          THREE.MathUtils.lerp(p.rewindStartPos.z, entry.basePos.z, ease),
        );
        entry.mesh.quaternion.slerpQuaternions(p.rewindStartQuat, this.identityQuat, ease);
      }

      if (rawProgress >= 1) {
        this.physicsState = 'idle';
        this.plinthMesh.scale.set(1, 1, 1);
        for (const entry of this.brickEntries) {
          entry.mesh.position.copy(entry.basePos);
          entry.mesh.rotation.set(0, 0, 0);
          entry.mesh.scale.setScalar(1);
        }
        this.callbacks.onPhysicsRewindComplete?.();
      }
    }
  }

  private updateShowcaseAnimations(dt: number): void {
    if (this.physicsState !== 'idle') {
      this.updatePhysicsSimulation(dt);
      return;
    }

    if (Math.abs(this.knollingProgress - this.knollingTarget) > 0.0005) {
      const dir = this.knollingTarget > this.knollingProgress ? 1 : -1;
      this.knollingProgress = Math.max(
        0,
        Math.min(1, this.knollingProgress + (dir * dt) / this.KNOLLING_MORPH_DURATION),
      );
      this.applyKnollingTransform(this.knollingProgress);
      return;
    }

    if (this.knollingProgress >= 0.999) {
      return;
    }

    let needsUpdate = false;

    if (this.celebration.active) {
      this.celebration.elapsed += dt;
      const t = this.celebration.elapsed;

      if (this.confettiMesh.visible) {
        const lifeT = t / this.celebration.duration;
        for (let i = 0; i < this.CONFETTI_COUNT; i++) {
          const p = this.confettiParticles[i];
          const localT = t - p.delay;
          if (localT <= 0) {
            this.confettiDummy.scale.setScalar(0.001);
            this.confettiDummy.updateMatrix();
            this.confettiMesh.setMatrixAt(i, this.confettiDummy.matrix);
            continue;
          }

          p.vel.y -= 13.5 * dt;
          p.vel.multiplyScalar(1 - 0.55 * dt);
          p.pos.addScaledVector(p.vel, dt);
          if (p.pos.y < 0.25) {
            p.pos.y = 0.25;
            p.vel.y = Math.abs(p.vel.y) * 0.28;
            p.vel.x *= 0.72;
            p.vel.z *= 0.72;
          }
          p.rot.x += p.rotVel.x * dt;
          p.rot.y += p.rotVel.y * dt;
          p.rot.z += p.rotVel.z * dt;

          const fadeOut = lifeT > 0.72 ? Math.max(0.001, 1 - (lifeT - 0.72) / 0.28) : 1;
          this.confettiDummy.position.copy(p.pos);
          this.confettiDummy.rotation.copy(p.rot);
          this.confettiDummy.scale.setScalar(p.scale * fadeOut);
          this.confettiDummy.updateMatrix();
          this.confettiMesh.setMatrixAt(i, this.confettiDummy.matrix);
        }
        this.confettiMesh.instanceMatrix.needsUpdate = true;
        if (t >= this.celebration.duration) {
          this.confettiMesh.visible = false;
        }
      }

      // 完工小橘帽俏皮掀帽致意
      if (this.targetHatLift === 0 && this.targetSuitOff === 0 && this.targetExplode < 0.05) {
        let nextTip = 0;
        if (t >= 0.7 && t < 1.2) {
          if (!this.celebration.tipOpenPlayed) {
            this.celebration.tipOpenPlayed = true;
            this.callbacks.onHatTipSound?.(true);
          }
          const p = (t - 0.7) / 0.5;
          nextTip = 1 - (1 - p) ** 3;
        } else if (t >= 1.2 && t < 1.8) {
          nextTip = 1;
        } else if (t >= 1.8 && t < 2.25) {
          if (!this.celebration.tipClosePlayed) {
            this.celebration.tipClosePlayed = true;
            this.callbacks.onHatTipSound?.(false);
          }
          const p = (t - 1.8) / 0.45;
          nextTip = 1 - p * p * (3 - 2 * p);
        }
        if (Math.abs(nextTip - this.celebration.tipAmount) > 0.001) {
          this.celebration.tipAmount = nextTip;
          needsUpdate = true;
        } else if (t >= 2.25 && this.celebration.tipAmount !== 0) {
          this.celebration.tipAmount = 0;
          needsUpdate = true;
        }
      }

      if (t >= this.celebration.orbitEnd) {
        this.controls.autoRotate = false;
        this.controls.autoRotateSpeed = 0.72;
        this.celebration.active = false;
        this.celebration.tipAmount = 0;
        needsUpdate = true;
      }
    }

    if (this.hatTipAnim.active) {
      this.hatTipAnim.elapsed += dt;
      const t = this.hatTipAnim.elapsed;
      let nextAmount = 0;
      if (t < 0.32) {
        const p = t / 0.32;
        nextAmount = 1 - (1 - p) ** 3;
      } else if (t < 0.74) {
        nextAmount = 1;
      } else if (t < this.hatTipAnim.duration) {
        if (!this.hatTipAnim.closePlayed) {
          this.hatTipAnim.closePlayed = true;
          this.callbacks.onHatTipSound?.(false);
        }
        const p = (t - 0.74) / (this.hatTipAnim.duration - 0.74);
        nextAmount = 1 - p * p * (3 - 2 * p);
      } else {
        this.hatTipAnim.active = false;
        nextAmount = 0;
      }
      if (Math.abs(nextAmount - this.hatTipAnim.amount) > 0.001 || !this.hatTipAnim.active) {
        this.hatTipAnim.amount = nextAmount;
        needsUpdate = true;
      }
    }

    if (Math.abs(this.currentExplode - this.targetExplode) > 0.0008) {
      this.currentExplode += (this.targetExplode - this.currentExplode) * Math.min(1, dt * 8.5);
      if (Math.abs(this.currentExplode - this.targetExplode) <= 0.001) {
        this.currentExplode = this.targetExplode;
      }
      needsUpdate = true;
    }

    if (Math.abs(this.currentHatLift - this.targetHatLift) > 0.001) {
      this.currentHatLift += (this.targetHatLift - this.currentHatLift) * Math.min(1, dt * 8.5);
      if (Math.abs(this.currentHatLift - this.targetHatLift) <= 0.002) {
        this.currentHatLift = this.targetHatLift;
      }
      needsUpdate = true;
    }

    if (Math.abs(this.currentSuitOff - this.targetSuitOff) > 0.001) {
      this.currentSuitOff += (this.targetSuitOff - this.currentSuitOff) * Math.min(1, dt * 6.8);
      if (Math.abs(this.currentSuitOff - this.targetSuitOff) <= 0.002) {
        this.currentSuitOff = this.targetSuitOff;
      }
      needsUpdate = true;
    }

    if (needsUpdate) {
      this.applyShowcaseTransformsAndVisibility();
    }
  }

  private updateSnowfall(dt: number, elapsed: number): void {
    if (!this.snowEnabled || !this.snowPoints) return;
    const attr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < this.SNOW_COUNT; i++) {
      let x = arr[i * 3];
      let y = arr[i * 3 + 1];
      let z = arr[i * 3 + 2];

      y -= this.snowVelocities[i] * dt;
      x += Math.sin(elapsed * 0.72 + this.snowPhases[i]) * 0.9 * dt;
      z += Math.cos(elapsed * 0.6 + this.snowPhases[i]) * 0.7 * dt;

      if (y < 0.2) {
        y = 58 + Math.random() * 6;
        x = (Math.random() - 0.5) * 96;
        z = (Math.random() - 0.5) * 96;
      }
      arr[i * 3] = x;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = z;
    }
    attr.needsUpdate = true;
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    if (this.disassembling) {
      this.updateDisassembleAnimation(dt);
    } else if (this.mode === 'intro') {
      if (this.giftBoxState !== 'hidden') {
        this.updateGiftBoxAnimation(dt);
      }
      if (this.introPlaying) {
        this.updateIntroAnimation(dt);
      }
    } else if (this.mode === 'building') {
      this.updateBuildingAnimations(dt);
    } else if (this.mode === 'showcase') {
      this.updateShowcaseAnimations(dt);
    }

    this.updateSnowfall(dt, elapsed);

    if (this.camLerpProgress < 1 && this.camLerpStart && this.camLerpEnd) {
      this.camLerpProgress = Math.min(1, this.camLerpProgress + dt * 2.4);
      const t = 1 - (1 - this.camLerpProgress) ** 3;
      const startTarget = this.targetLerpStart ?? this.controls.target;
      const endTarget = this.targetLerpEnd ?? this.controls.target;
      if (this.targetLerpStart && this.targetLerpEnd) {
        this.controls.target.lerpVectors(startTarget, endTarget, t);
      }

      const startSph = new THREE.Spherical().setFromVector3(
        this.camLerpStart.clone().sub(startTarget),
      );
      const endSph = new THREE.Spherical().setFromVector3(
        this.camLerpEnd.clone().sub(endTarget),
      );
      let dTheta = endSph.theta - startSph.theta;
      while (dTheta > Math.PI) dTheta -= Math.PI * 2;
      while (dTheta < -Math.PI) dTheta += Math.PI * 2;

      const curSph = new THREE.Spherical(
        THREE.MathUtils.lerp(startSph.radius, endSph.radius, t),
        THREE.MathUtils.lerp(startSph.phi, endSph.phi, t),
        startSph.theta + dTheta * t,
      );
      this.camera.position.setFromSpherical(curSph).add(this.controls.target);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('pointerleave', this.handlePointerLeave);

    this.controls.dispose();
    for (const mat of this.solidMaterials.values()) mat.dispose();
    for (const mat of this.dimmedMaterials.values()) mat.dispose();
    for (const mat of this.ghostMaterials.values()) mat.dispose();
    this.hoveredGhostMaterial.dispose();
    this.giftBoxGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    for (const mat of this.giftBoxMaterials) mat.dispose();
    this.snowTexture.dispose();
    this.snowPoints.geometry.dispose();
    (this.snowPoints.material as THREE.Material).dispose();
    this.confettiMesh.geometry.dispose();
    (this.confettiMesh.material as THREE.Material).dispose();
    this.envRT.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
