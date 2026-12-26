import { useEffect, useMemo, useRef, useState } from 'react';
import { PreviewStage, type CameraPreset } from './engine/PreviewStage.ts';
import { getSnowmanBlueprint } from './model/blueprint.ts';

export function App() {
  const blueprint = useMemo(() => getSnowmanBlueprint(), []);
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<PreviewStage | null>(null);

  const totalSteps = blueprint.steps.length;
  const [activePreset, setActivePreset] = useState<CameraPreset>('hero');
  const [visibleStep, setVisibleStep] = useState<number>(totalSteps);
  const [explode, setExplode] = useState<number>(0);
  const [suitOff, setSuitOff] = useState<boolean>(false);
  const [hideHat, setHideHat] = useState<boolean>(false);
  const [cutawayCore, setCutawayCore] = useState<boolean>(false);
  const [snowEnabled, setSnowEnabled] = useState<boolean>(true);

  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el) return;
    const stage = new PreviewStage(el, blueprint);
    stageRef.current = stage;
    return () => {
      stage.dispose();
      stageRef.current = null;
    };
  }, [blueprint]);

  useEffect(() => {
    stageRef.current?.setMaxVisibleStep(visibleStep);
  }, [visibleStep]);

  useEffect(() => {
    stageRef.current?.setExplode(explode);
  }, [explode]);

  useEffect(() => {
    stageRef.current?.setSuitOff(suitOff);
  }, [suitOff]);

  useEffect(() => {
    stageRef.current?.setHideHat(hideHat);
  }, [hideHat]);

  useEffect(() => {
    stageRef.current?.setHideOuterShell(cutawayCore);
  }, [cutawayCore]);

  useEffect(() => {
    stageRef.current?.setSnowEnabled(snowEnabled);
  }, [snowEnabled]);

  const handlePreset = (preset: CameraPreset) => {
    setActivePreset(preset);
    stageRef.current?.setCameraPreset(preset);
  };

  const currentStepMeta = blueprint.steps[visibleStep - 1];

  return (
    <main className="studio-root">
      <div className="stage-canvas" ref={stageContainerRef} aria-label="卜卜雪人 3D 积木预览画布" />

      {/* 顶部克制标题与视角切换条 */}
      <header className="top-bar">
        <div className="title-card">
          <div className="title-row">
            <h1 className="app-title">卜卜雪人 · 冬日初雪</h1>
            <span className="phase-badge">Phase 1 双形态审定</span>
          </div>
          <p className="app-meta">
            {blueprint.validation.totalBricks.toLocaleString()} 块实体咬合积木 · {totalSteps} 步组装 · 内藏完整原版卜卜
          </p>
        </div>

        <nav className="toolbar" aria-label="机位与审定开关">
          {(
            [
              ['hero', '45°'],
              ['front', '正面'],
              ['side', '侧面'],
              ['back', '背面'],
              ['top', '俯视'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`tool-btn ${activePreset === id ? 'is-active' : ''}`}
              onClick={() => handlePreset(id)}
            >
              {label}
            </button>
          ))}
          <span className="tool-divider" aria-hidden="true" />
          <button
            type="button"
            className={`tool-btn ${snowEnabled ? 'is-active' : ''}`}
            onClick={() => setSnowEnabled((v) => !v)}
          >
            {snowEnabled ? '飘雪开' : '飘雪关'}
          </button>
        </nav>
      </header>

      {/* 底部审定台：步骤滑块 + 爆炸滑块 + 三层形态切换 */}
      <section className="bottom-dock" aria-label="模型检视控制台">
        <div className="sliders-row">
          <label className="slider-control">
            <span className="slider-label">
              <strong>
                步骤 {String(visibleStep).padStart(2, '0')} / {totalSteps}
              </strong>
              <span className="slider-sub">
                {currentStepMeta.title} · {currentStepMeta.subtitle}
              </span>
            </span>
            <input
              type="range"
              min={1}
              max={totalSteps}
              step={1}
              value={visibleStep}
              onChange={(e) => setVisibleStep(Number(e.target.value))}
            />
          </label>

          <label className="slider-control is-compact">
            <span className="slider-label">
              <strong>爆炸视图</strong>
              <span className="slider-sub">{Math.round(explode * 100)}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={explode}
              onChange={(e) => setExplode(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="actions-row">
          <button
            type="button"
            className={`action-btn ${suitOff ? 'is-active' : ''}`}
            onClick={() => {
              setSuitOff((v) => !v);
              setVisibleStep(totalSteps);
            }}
          >
            {suitOff ? '穿上雪人装' : '脱下雪人装'}
          </button>
          {!suitOff && (
            <button
              type="button"
              className={`action-btn ${hideHat ? 'is-active' : ''}`}
              onClick={() => setHideHat((v) => !v)}
            >
              {hideHat ? '戴上小橘帽' : '摘下小橘帽'}
            </button>
          )}
          <button
            type="button"
            className={`action-btn ${cutawayCore ? 'is-active' : ''}`}
            onClick={() => setCutawayCore((v) => !v)}
          >
            {cutawayCore ? '恢复外壳' : '剖视蓝海星心'}
          </button>
        </div>
      </section>
    </main>
  );
}
