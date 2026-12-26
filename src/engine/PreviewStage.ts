import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BRICK_PALETTE } from '../model/palette.ts';
import { CARROT_BASE_GROUND_Y, CARROT_BOTTOM_Y } from '../model/snowmanSculpture.ts';
import type { Brick, BrickColorId, BuildStepMeta, ModelBlueprint } from '../model/types.ts';
import { getBrickGeometry } from './brickGeometry.ts';

export type CameraPreset = 'hero' | 'front' | 'side' | 'back' | 'top';

interface BrickMeshEntry {
  brick: Brick;
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
  /** 脱下雪人装时外套件优雅向四周散开的偏移量 */
  suitScatterOffset: THREE.Vector3;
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
 * Phase 1 双形态造型审定台 3D 引擎（冬日初雪氛围 + 双层套娃卜卜雪人）
 * - 支持一键「脱下雪人装」：外层纯白雪人服（含双纽扣、树枝手、小橘帽）优雅散隐，
 *   内部 100% 完整的原版胖团子亮橘色卜卜顺滑坐落于纯白初雪展台正中央！
 * - 支持一键「摘下小橘帽」、一键「剖视蓝海星心」（双形态下均有效）、爆炸视图与 10 步切片预览。
 */
export class PreviewStage {
  private readonly container: HTMLElement;
  private readonly blueprint: ModelBlueprint;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly envRT: THREE.WebGLRenderTarget;

  private readonly materials = new Map<BrickColorId, THREE.MeshPhysicalMaterial>();
  private readonly entries: BrickMeshEntry[] = [];
  private readonly modelGroup = new THREE.Group();

  // 3D 冬日初雪飘雪粒子系统
  private snowPoints!: THREE.Points;
  private snowVelocities: Float32Array = new Float32Array(0);
  private snowPhases: Float32Array = new Float32Array(0);
  private snowTexture!: THREE.CanvasTexture;
  private snowEnabled = true;
  private readonly SNOW_COUNT = 320;

  private readonly resizeObserver: ResizeObserver;
  private readonly clock = new THREE.Clock();
  private rafId = 0;
  private disposed = false;

  // 平滑状态控制量
  private maxVisibleStep: number;
  private targetExplode = 0;
  private currentExplode = 0;
  private hideOuterShell = false;
  private targetHatLift = 0;
  private currentHatLift = 0;
  /** 0 = 完整卜卜雪人态，1 = 脱下雪人装（完整原版卜卜坐落雪地态） */
  private targetSuitOff = 0;
  private currentSuitOff = 0;
  private activePreset: CameraPreset = 'hero';

  // 相机平滑插值
  private camLerpStart: THREE.Vector3 | null = null;
  private camLerpEnd: THREE.Vector3 | null = null;
  private targetLerpStart: THREE.Vector3 | null = null;
  private targetLerpEnd: THREE.Vector3 | null = null;
  private camLerpProgress = 1;

  constructor(container: HTMLElement, blueprint: ModelBlueprint) {
    this.container = container;
    this.blueprint = blueprint;
    this.maxVisibleStep = blueprint.steps.length;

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
    this.scene.fog = new THREE.Fog('#E8EFF7', 110, 220);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.52;

    const aspect = (container.clientWidth || 800) / Math.max(container.clientHeight || 600, 1);
    this.camera = new THREE.PerspectiveCamera(this.computeResponsiveFov(aspect), aspect, 0.5, 280);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minDistance = 40;
    this.controls.maxDistance = 175;
    this.controls.minPolarAngle = 0.14;
    this.controls.maxPolarAngle = Math.PI * 0.49;

    this.controls.addEventListener('start', () => {
      this.camLerpProgress = 1;
    });

    this.setupLighting();
    this.setupStudioFloor();
    this.initMaterials();
    this.buildModelMeshes();
    this.setupSnowfall();

    this.scene.add(this.modelGroup);
    this.setCameraPreset('hero', true);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.clock.start();
    this.animate();
  }

  private setupLighting(): void {
    const hemiLight = new THREE.HemisphereLight('#F7FBFF', '#CBD7E6', 0.72);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF8EE', 1.62);
    keyLight.position.set(34, 52, 42);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 8;
    keyLight.shadow.camera.far = 160;
    const d = 44;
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
    const [cx, , cz] = this.blueprint.center;

    const plinthGeo = new THREE.CylinderGeometry(23.5, 24.6, 0.5, 72);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#F4F8FD',
      roughness: 0.88,
      metalness: 0.02,
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.set(cx, -0.26, cz);
    plinth.receiveShadow = true;
    this.scene.add(plinth);

    const shadowPlaneGeo = new THREE.PlaneGeometry(240, 240);
    const shadowPlaneMat = new THREE.ShadowMaterial({ opacity: 0.14 });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI * 0.5;
    shadowPlane.position.set(cx, -0.002, cz);
    shadowPlane.receiveShadow = true;
    this.scene.add(shadowPlane);
  }

  private initMaterials(): void {
    for (const [id, spec] of Object.entries(BRICK_PALETTE)) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(spec.hex),
        roughness: spec.roughness,
        metalness: spec.metalness ?? 0.02,
        clearcoat: spec.clearcoat,
        clearcoatRoughness: spec.clearcoatRoughness,
        envMapIntensity: 0.85,
      });
      this.materials.set(id as BrickColorId, mat);
    }
  }

  private buildModelMeshes(): void {
    const { studSize, brickHeight, bricks, steps, center } = this.blueprint;
    const stepMetaMap = new Map<number, BuildStepMeta>(steps.map((s) => [s.id, s]));
    const [cx, cy, cz] = center;

    for (const brick of bricks) {
      const geo = getBrickGeometry(brick.w, brick.d, studSize, brickHeight, brick.isTile);
      const mat = this.materials.get(brick.color)!;
      const mesh = new THREE.Mesh(geo, mat);

      const px = (brick.x + brick.w * 0.5) * studSize;
      const py = brick.y * brickHeight;
      const pz = (brick.z + brick.d * 0.5) * studSize;

      mesh.position.set(px, py, pz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.modelGroup.add(mesh);

      const stepMeta = stepMetaMap.get(brick.stepId);
      const [ex, ey, ez] = stepMeta ? stepMeta.explodeDir : [0, 1, 0];
      const radialX = (px - cx) * 0.16;
      const radialY = (py - cy) * 0.14;
      const radialZ = (pz - cz) * 0.16;

      const explodeOffset = new THREE.Vector3(
        ex * 4.4 + radialX,
        ey * 3.8 + radialY,
        ez * 4.4 + radialZ,
      );

      // 脱下雪人装时，外层雪衣向左右及后方轻盈打开消散，凸显中央坐落的完整亮橘卜卜
      const sideSign = px >= cx ? 1 : -1;
      const suitScatterOffset = new THREE.Vector3(
        (px - cx) * 0.65 + sideSign * 2.5,
        brick.stepId === 9 || brick.stepId === 10 ? 5.5 : 1.0,
        (pz - cz) * 0.65,
      );

      this.entries.push({
        brick,
        mesh,
        basePos: new THREE.Vector3(px, py, pz),
        explodeOffset,
        suitScatterOffset,
      });
    }
  }

  private setupSnowfall(): void {
    const [cx, , cz] = this.blueprint.center;
    const positions = new Float32Array(this.SNOW_COUNT * 3);
    this.snowVelocities = new Float32Array(this.SNOW_COUNT);
    this.snowPhases = new Float32Array(this.SNOW_COUNT);

    for (let i = 0; i < this.SNOW_COUNT; i++) {
      positions[i * 3] = cx + (Math.random() - 0.5) * 86;
      positions[i * 3 + 1] = Math.random() * 56;
      positions[i * 3 + 2] = cz + (Math.random() - 0.5) * 86;
      this.snowVelocities[i] = 2.6 + Math.random() * 3.2;
      this.snowPhases[i] = Math.random() * Math.PI * 2;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.snowTexture = createSnowflakeTexture();

    const mat = new THREE.PointsMaterial({
      map: this.snowTexture,
      color: '#FFFFFF',
      size: 1.05,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });

    this.snowPoints = new THREE.Points(geo, mat);
    this.scene.add(this.snowPoints);
  }

  public setMaxVisibleStep(step: number): void {
    this.maxVisibleStep = Math.max(1, Math.min(this.blueprint.steps.length, Math.round(step)));
  }

  public setExplode(value: number): void {
    this.targetExplode = Math.max(0, Math.min(1, value));
  }

  public setHideOuterShell(hide: boolean): void {
    this.hideOuterShell = hide;
  }

  public setHideHat(hide: boolean): void {
    this.targetHatLift = hide ? 1 : 0;
  }

  public setSuitOff(suitOff: boolean): void {
    const next = suitOff ? 1 : 0;
    if (this.targetSuitOff !== next) {
      this.targetSuitOff = next;
      // 脱/穿雪人装时自动柔和调整镜头高度与距离，让独立卜卜和雪人态都居中饱满
      this.setCameraPreset(this.activePreset, false);
    }
  }

  public setSnowEnabled(enabled: boolean): void {
    this.snowEnabled = enabled;
    this.snowPoints.visible = enabled;
  }

  public setCameraPreset(preset: CameraPreset, immediate = false): void {
    this.activePreset = preset;
    const [cx, cy, cz] = this.blueprint.center;
    const isStandalone = this.targetSuitOff > 0.5;
    // 独立卜卜坐落地面后重心更低，相机柔和微降并略微靠近聚焦
    const focusY = isStandalone ? cy - 5.8 : cy - 0.5;
    const distScale = isStandalone ? 0.88 : 1.08;

    const target = new THREE.Vector3(cx, focusY, cz);
    const pos = new THREE.Vector3();

    switch (preset) {
      case 'hero':
        pos.set(cx + 30 * distScale, focusY + 20 * distScale, cz + 78 * distScale);
        break;
      case 'front':
        pos.set(cx, focusY + 5 * distScale, cz + 84 * distScale);
        break;
      case 'side':
        pos.set(cx + 86 * distScale, focusY + 12 * distScale, cz + 10 * distScale);
        break;
      case 'back':
        pos.set(cx, focusY + 12 * distScale, cz - 84 * distScale);
        break;
      case 'top':
        pos.set(cx + 8 * distScale, focusY + 80 * distScale, cz + 32 * distScale);
        break;
    }

    if (immediate) {
      this.camera.position.copy(pos);
      this.controls.target.copy(target);
      this.controls.update();
      this.camLerpProgress = 1;
      return;
    }

    this.camLerpStart = this.camera.position.clone();
    this.camLerpEnd = pos;
    this.targetLerpStart = this.controls.target.clone();
    this.targetLerpEnd = target;
    this.camLerpProgress = 0;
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

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    // 1. 相机平滑插值
    if (
      this.camLerpProgress < 1 &&
      this.camLerpStart &&
      this.camLerpEnd &&
      this.targetLerpStart &&
      this.targetLerpEnd
    ) {
      this.camLerpProgress = Math.min(1, this.camLerpProgress + dt * 2.8);
      const ease = 1 - Math.pow(1 - this.camLerpProgress, 3);
      this.camera.position.lerpVectors(this.camLerpStart, this.camLerpEnd, ease);
      this.controls.target.lerpVectors(this.targetLerpStart, this.targetLerpEnd, ease);
    }

    // 2. 爆炸视图、摘帽与「脱下雪人装」平滑插值
    this.currentExplode += (this.targetExplode - this.currentExplode) * Math.min(1, dt * 8);
    this.currentHatLift += (this.targetHatLift - this.currentHatLift) * Math.min(1, dt * 8);
    this.currentSuitOff += (this.targetSuitOff - this.currentSuitOff) * Math.min(1, dt * 6.5);

    const hideHatFully = this.currentHatLift > 0.96;
    const suitFullyOff = this.currentSuitOff > 0.96;
    // 完整原版卜卜脱下雪人装后，精准下降 14 层高度（y=16 -> y=2）稳坐于雪地底座之上
    const carrotDropDist = (CARROT_BOTTOM_Y - CARROT_BASE_GROUND_Y) * this.blueprint.brickHeight;
    const suitEase = 1 - Math.pow(1 - this.currentSuitOff, 3);

    for (const entry of this.entries) {
      const { brick, mesh, basePos, explodeOffset, suitScatterOffset } = entry;
      const inStep = brick.stepId <= this.maxVisibleStep;

      // 外套与下托柱件（步骤 2 下托柱 + 步骤 6~10 雪人外套/纽扣/树枝手/雪帽/小橘帽）
      const isSnowmanSuitPart =
        brick.stepId === 2 || (brick.stepId >= 6 && brick.stepId <= 10);
      // 完整原版卜卜本体（步骤 3 机身含腹中蓝海星心、步骤 4 蓝瞳猫猫嘴、步骤 5 三片饱满绿叶）
      const isCarrotWholePart =
        brick.stepId === 3 || brick.stepId === 4 || brick.stepId === 5;

      // 剖视五月天蓝海骨架：隐藏雪白外壳（步骤 6/9）与卜卜亮橘外壳（步骤 3 非 core_ 砖），
      // 无论穿雪人装还是脱下雪人装，都能清晰看见内部应援蓝海与金色星心！
      const hiddenByCutaway =
        this.hideOuterShell &&
        (brick.stepId === 6 ||
          brick.stepId === 9 ||
          (brick.stepId === 3 && !brick.color.startsWith('core_')));

      const isHatPart = brick.stepId === 10;
      const hiddenByHat = isHatPart && hideHatFully;
      const hiddenBySuitOff = isSnowmanSuitPart && suitFullyOff;

      mesh.visible = inStep && !hiddenByCutaway && !hiddenByHat && !hiddenBySuitOff;
      if (!mesh.visible) continue;

      let ox = explodeOffset.x * this.currentExplode;
      let oy = explodeOffset.y * this.currentExplode;
      let oz = explodeOffset.z * this.currentExplode;
      let scale = 1;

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
        oz -= s * 3.0;
        scale = Math.min(scale, Math.max(0.01, 1 - s * 0.95));
      }

      mesh.scale.setScalar(scale);
      mesh.position.set(basePos.x + ox, basePos.y + oy, basePos.z + oz);
    }

    // 3. 冬日初雪飘雪粒子更新
    if (this.snowEnabled && this.snowPoints) {
      const [cx, , cz] = this.blueprint.center;
      const attr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < this.SNOW_COUNT; i++) {
        let x = arr[i * 3];
        let y = arr[i * 3 + 1];
        let z = arr[i * 3 + 2];

        y -= this.snowVelocities[i] * dt;
        x += Math.sin(elapsed * 0.75 + this.snowPhases[i]) * 0.9 * dt;
        z += Math.cos(elapsed * 0.62 + this.snowPhases[i]) * 0.7 * dt;

        if (y < 0.2) {
          y = 54 + Math.random() * 6;
          x = cx + (Math.random() - 0.5) * 86;
          z = cz + (Math.random() - 0.5) * 86;
        }
        arr[i * 3] = x;
        arr[i * 3 + 1] = y;
        arr[i * 3 + 2] = z;
      }
      attr.needsUpdate = true;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.snowTexture.dispose();
    this.snowPoints.geometry.dispose();
    (this.snowPoints.material as THREE.Material).dispose();
    this.materials.forEach((m) => m.dispose());
    this.envRT.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
