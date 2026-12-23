import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Download,
  FolderOpen,
  Redo2,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import type {
  AssetDefinition,
  EasingMode,
  FxItem,
  GuidePointsMap,
  ObjectKind,
  Point2D,
  TimelineClip,
  TimelineEvent,
  WorkshopProject,
} from './types/project';
import { applyTime, round4, scanAnchorIssues, snapTimeToFrame } from './core/evaluator';
import { createDemoProject } from './core/demoProject';
import { generateAllPlaceholderAtlases } from './core/spriteGenerator';
import { validateImportedProject } from './core/importer';
import type { ImageCache } from './core/stageRenderer';
import { LeftPanel } from './components/LeftPanel';
import { StageCanvas, type StageTool } from './components/StageCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { TimelinePanel } from './components/TimelinePanel';
import { ImportModal } from './components/ImportModal';
import { ExportModal } from './components/ExportModal';
import { HelpModal } from './components/HelpModal';

const STORAGE_KEY = 'ffrs_battle_workshop_project_v1';

function loadInitialProject(): WorkshopProject {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const res = validateImportedProject(parsed);
      if (res.project) return res.project;
    }
  } catch {
    // ignore invalid local cache
  }
  return createDemoProject();
}

function hydratePlaceholderDataUrls(project: WorkshopProject): WorkshopProject {
  const atlases = generateAllPlaceholderAtlases();
  const nextAssets: Record<string, AssetDefinition> = { ...project.assets };
  const map: Record<string, { url: string; w: number; h: number }> = {
    unit0010: { url: atlases.unit0010, w: 14 * 320, h: 6 * 320 },
    monster419: { url: atlases.monster419, w: 10 * 320, h: 3 * 320 },
    weapon_common01: { url: atlases.weapon_common01, w: 6 * 160, h: 160 },
    hit_spark01: { url: atlases.hit_spark01, w: 6 * 180, h: 180 },
  };
  for (const [id, info] of Object.entries(map)) {
    const a = nextAssets[id];
    if (a && a.sourceType === 'placeholder' && !a.atlasDataUrl) {
      nextAssets[id] = {
        ...a,
        atlasDataUrl: info.url,
        atlasWidth: info.w,
        atlasHeight: info.h,
      };
    }
  }
  return { ...project, assets: nextAssets };
}

function persistProject(project: WorkshopProject) {
  try {
    // Strip generated placeholder data URLs to keep localStorage lightweight & fast
    const lightAssets: Record<string, AssetDefinition> = {};
    for (const [id, a] of Object.entries(project.assets)) {
      if (a.sourceType === 'placeholder') {
        const { atlasDataUrl: _drop, ...rest } = a;
        lightAssets[id] = rest;
      } else {
        lightAssets[id] = a;
      }
    }
    const payload = { ...project, assets: lightAssets };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // quota full — skip autosave silently
  }
}

export default function App() {
  const [project, setProject] = useState<WorkshopProject>(() =>
    hydratePlaceholderDataUrls(loadInitialProject())
  );
  const [historyPast, setHistoryPast] = useState<WorkshopProject[]>([]);
  const [historyFuture, setHistoryFuture] = useState<WorkshopProject[]>([]);

  const [currentTime, setCurrentTime] = useState<number>(2.4);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [tool, setTool] = useState<StageTool>('select');

  const [selectedObjectId, setSelectedObjectId] = useState<string | null>('hero');
  const [selectedFxId, setSelectedFxId] = useState<string | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>('c_h_atk');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [imageCache, setImageCache] = useState<ImageCache>({ atlases: {}, frames: {} });
  const cacheVersionRef = useRef(0);
  const playLastTsRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  /** Commit a project change with undo history */
  const commitProject = useCallback((updater: (prev: WorkshopProject) => WorkshopProject) => {
    setProject((prev) => {
      const next = { ...updater(prev), updatedAt: new Date().toISOString() };
      setHistoryPast((p) => [...p.slice(-29), prev]);
      setHistoryFuture([]);
      persistProject(next);
      return next;
    });
  }, []);

  /** Transient update without pushing undo snapshot (used while dragging) */
  const updateTransient = useCallback((updater: (prev: WorkshopProject) => WorkshopProject) => {
    setProject((prev) => updater(prev));
  }, []);

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setHistoryFuture((f) => [project, ...f.slice(0, 29)]);
      setProject(previous);
      persistProject(previous);
      showToast('已撤销上一步操作');
      return past.slice(0, -1);
    });
  }, [project, showToast]);

  const handleRedo = useCallback(() => {
    setHistoryFuture((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setHistoryPast((p) => [...p.slice(-29), project]);
      setProject(next);
      persistProject(next);
      showToast('已重做操作');
      return future.slice(1);
    });
  }, [project, showToast]);

  // Build HTMLImageElement cache whenever asset URLs or background change
  useEffect(() => {
    const atlases: Record<string, HTMLImageElement> = {};
    const frames: Record<string, HTMLImageElement[]> = {};
    let background: HTMLImageElement | undefined;
    const myVersion = ++cacheVersionRef.current;

    const bump = () => {
      if (cacheVersionRef.current === myVersion) {
        setImageCache({ atlases: { ...atlases }, frames: { ...frames }, background });
      }
    };

    for (const [id, asset] of Object.entries(project.assets)) {
      if (asset.atlasDataUrl) {
        const img = new Image();
        img.onload = bump;
        img.src = asset.atlasDataUrl;
        atlases[id] = img;
      }
      for (const [actName, act] of Object.entries(asset.actions)) {
        if (act.frameDataUrls?.length) {
          frames[`${id}::${actName}`] = act.frameDataUrls.map((url) => {
            const img = new Image();
            img.onload = bump;
            img.src = url;
            return img;
          });
        }
      }
    }
    if (project.stage.backgroundDataUrl) {
      background = new Image();
      background.onload = bump;
      background.src = project.stage.backgroundDataUrl;
    }
    bump();
  }, [project.assets, project.stage.backgroundDataUrl]);

  // 30fps preview playback loop
  useEffect(() => {
    if (!isPlaying) {
      playLastTsRef.current = null;
      return;
    }
    let raf = 0;
    const fps = project.stage.fps || 30;
    const duration = project.stage.duration || 10.5;
    let accumTime = currentTime;

    const tick = (now: number) => {
      if (playLastTsRef.current === null) {
        playLastTsRef.current = now;
      } else {
        const dt = (now - playLastTsRef.current) / 1000;
        playLastTsRef.current = now;
        accumTime += dt;
        if (accumTime >= duration) {
          accumTime = 0;
        }
        // Quantize displayed preview to output 30fps frames
        const quantized = Math.floor(accumTime * fps) / fps;
        setCurrentTime(round4(quantized));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // Intentionally exclude currentTime so playback advances smoothly via accumTime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, project.stage.fps, project.stage.duration]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime((t) => Math.max(0, round4(t - 1 / (project.stage.fps || 30))));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime((t) =>
          Math.min(project.stage.duration, round4(t + 1 / (project.stage.fps || 30)))
        );
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [project.stage.fps, project.stage.duration, handleUndo, handleRedo]);

  const frame = useMemo(() => applyTime(project, currentTime), [project, currentTime]);
  const anchorIssues = useMemo(() => scanAnchorIssues(project), [project]);

  // Handlers
  const handleStepFrame = (delta: number) => {
    setIsPlaying(false);
    const fps = project.stage.fps || 30;
    const f = Math.round(currentTime * fps) + delta;
    const clamped = Math.max(0, Math.min(project.stage.duration, f / fps));
    setCurrentTime(round4(clamped));
  };

  const handleUpsertPosKeyframe = (
    objId: string,
    t: number,
    x: number,
    y: number,
    easing?: EasingMode,
    apexOffset?: number
  ) => {
    const snappedT = snapEnabled ? snapTimeToFrame(t, project.stage.fps || 30) : round4(t);
    commitProject((prev) => {
      const tr = prev.tracks[objId] ?? { pos: [] };
      const existingIdx = tr.pos.findIndex((k) => Math.abs(k.t - snappedT) < 0.04);
      const nextPos = [...tr.pos];
      if (existingIdx >= 0) {
        nextPos[existingIdx] = {
          ...nextPos[existingIdx],
          x,
          y,
          easing: easing ?? nextPos[existingIdx].easing,
          apexOffset: apexOffset ?? nextPos[existingIdx].apexOffset,
        };
      } else {
        nextPos.push({
          id: `kp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          t: snappedT,
          x,
          y,
          easing: easing ?? 'linear',
          apexOffset,
        });
      }
      nextPos.sort((a, b) => a.t - b.t);
      return {
        ...prev,
        tracks: {
          ...prev.tracks,
          [objId]: { ...tr, pos: nextPos },
        },
      };
    });
  };

  const handleMoveObject = (objectId: string, pos: Point2D, commit: boolean) => {
    const snappedT = snapEnabled ? snapTimeToFrame(currentTime, project.stage.fps || 30) : round4(currentTime);
    const fn = (prev: WorkshopProject): WorkshopProject => {
      const tr = prev.tracks[objectId] ?? { pos: [] };
      const existingIdx = tr.pos.findIndex((k) => Math.abs(k.t - snappedT) < 0.06);
      const nextPos = [...tr.pos];
      if (existingIdx >= 0) {
        nextPos[existingIdx] = { ...nextPos[existingIdx], x: pos.x, y: pos.y };
      } else {
        nextPos.push({ id: `kp_${Date.now()}`, t: snappedT, x: pos.x, y: pos.y, easing: 'linear' });
      }
      nextPos.sort((a, b) => a.t - b.t);
      return { ...prev, tracks: { ...prev.tracks, [objectId]: { ...tr, pos: nextPos } } };
    };
    if (commit) commitProject(fn);
    else updateTransient(fn);
  };

  const handleMoveFx = (fxId: string, pos: Point2D, commit: boolean) => {
    const fn = (prev: WorkshopProject): WorkshopProject => ({
      ...prev,
      fx: prev.fx.map((f) => (f.id === fxId ? { ...f, position: pos } : f)),
    });
    if (commit) commitProject(fn);
    else updateTransient(fn);
  };

  const handleMoveTrajectoryPoint = (
    fxId: string,
    key: 'a' | 'h' | 'c',
    pos: [number, number],
    commit: boolean
  ) => {
    const fn = (prev: WorkshopProject): WorkshopProject => ({
      ...prev,
      fx: prev.fx.map((f) =>
        f.id === fxId && f.trajectory
          ? { ...f, trajectory: { ...f.trajectory, [key]: pos } }
          : f
      ),
    });
    if (commit) commitProject(fn);
    else updateTransient(fn);
  };

  const handlePatchFoot = (
    assetId: string,
    actionName: string,
    frameIdx: number,
    footPoints: Point2D[],
    commit: boolean
  ) => {
    const key = String(frameIdx);
    const fn = (prev: WorkshopProject): WorkshopProject => {
      const existing = prev.guides.manual[assetId]?.[actionName]?.[key] ?? {};
      return {
        ...prev,
        guides: {
          ...prev.guides,
          manual: {
            ...prev.guides.manual,
            [assetId]: {
              ...prev.guides.manual[assetId],
              [actionName]: {
                ...prev.guides.manual[assetId]?.[actionName],
                [key]: { ...existing, foot: footPoints, quality: 'ok' },
              },
            },
          },
        },
      };
    };
    if (commit) {
      commitProject(fn);
      showToast(`已手补 ${actionName} #${frameIdx} 脚点（写入 guides.manual）`);
    } else {
      updateTransient(fn);
    }
  };

  const handlePatchWeapon = (
    assetId: string,
    actionName: string,
    frameIdx: number,
    line: [Point2D, Point2D],
    commit: boolean
  ) => {
    const key = String(frameIdx);
    const fn = (prev: WorkshopProject): WorkshopProject => {
      const existing = prev.guides.manual[assetId]?.[actionName]?.[key] ?? {};
      return {
        ...prev,
        guides: {
          ...prev.guides,
          manual: {
            ...prev.guides.manual,
            [assetId]: {
              ...prev.guides.manual[assetId],
              [actionName]: {
                ...prev.guides.manual[assetId]?.[actionName],
                [key]: { ...existing, weapon: line, quality: 'ok' },
              },
            },
          },
        },
      };
    };
    if (commit) {
      commitProject(fn);
      showToast(`已手补 ${actionName} #${frameIdx} 武器中线`);
    } else {
      updateTransient(fn);
    }
  };

  const handleCopyManualToNeighbor = (scope: 'next' | 'all') => {
    if (!selectedObjectId) return;
    const objState = frame.objects.find((o) => o.id === selectedObjectId);
    if (!objState || !objState.actionName) return;
    const { assetId, actionName, sourceFrame, frameCount } = objState;
    const srcEntry =
      project.guides.manual[assetId]?.[actionName]?.[String(sourceFrame)] ??
      project.guides.auto[assetId]?.[actionName]?.[String(sourceFrame)];
    if (!srcEntry) {
      showToast('当前帧没有可复制的锚点数据');
      return;
    }

    commitProject((prev) => {
      const targetFrames =
        scope === 'next'
          ? [Math.min(frameCount - 1, sourceFrame + 1)]
          : Array.from({ length: frameCount }, (_, i) => i);
      const actionMap = { ...(prev.guides.manual[assetId]?.[actionName] ?? {}) };
      for (const fi of targetFrames) {
        actionMap[String(fi)] = {
          ...(actionMap[String(fi)] ?? {}),
          ...(srcEntry.foot ? { foot: srcEntry.foot.map((p) => ({ ...p })) } : {}),
          ...(srcEntry.weapon
            ? { weapon: [{ ...srcEntry.weapon[0] }, { ...srcEntry.weapon[1] }] as [Point2D, Point2D] }
            : {}),
          quality: 'ok',
        };
      }
      return {
        ...prev,
        guides: {
          ...prev.guides,
          manual: {
            ...prev.guides.manual,
            [assetId]: {
              ...prev.guides.manual[assetId],
              [actionName]: actionMap,
            },
          },
        },
      };
    });
    showToast(scope === 'next' ? `已复制到第 #${sourceFrame + 1} 帧` : `已复制到整段 ${frameCount} 帧`);
  };

  const handleJumpNextIssue = () => {
    if (anchorIssues.length === 0) {
      showToast('当前所有帧锚点完整，无缺失或可疑帧');
      return;
    }
    const next = anchorIssues.find((iss) => iss.firstTime > currentTime + 0.02) ?? anchorIssues[0];
    setIsPlaying(false);
    setCurrentTime(next.firstTime);
    setSelectedObjectId(next.objectId);
    setSelectedFxId(null);
    showToast(`已跳转到 ${next.actionName} #${next.sourceFrame}（待补锚点）`);
  };

  const handleResetDemo = () => {
    const fresh = hydratePlaceholderDataUrls(createDemoProject());
    commitProject(() => fresh);
    setCurrentTime(2.4);
    setSelectedObjectId('hero');
    setSelectedFxId(null);
    setSelectedClipId('c_h_atk');
    showToast('已重置为 10.5s 示例演出工程');
  };

  const handleAddClipFromAsset = (assetId: string, actionName: string) => {
    const asset = project.assets[assetId];
    const act = asset?.actions[actionName];
    if (!asset || !act) return;
    let targetObj = project.objects.find((o) => o.id === selectedObjectId && o.asset === assetId);
    if (!targetObj) targetObj = project.objects.find((o) => o.asset === assetId);
    if (!targetObj) {
      showToast(`请先从素材库添加「${asset.name}」到舞台对象树`);
      return;
    }
    const t0 = snapTimeToFrame(currentTime, project.stage.fps || 30);
    const estDur = Math.max(0.4, Math.min(3.0, act.frameCount / Math.max(1, act.fps)));
    const t1 = Math.min(project.stage.duration, round4(t0 + estDur));
    const newClip: TimelineClip = {
      id: `c_${Date.now()}`,
      object: targetObj.id,
      action: actionName,
      t0,
      t1: Math.max(t0 + 0.2, t1),
      loop: Boolean(act.defaultLoop),
      holdLastFrame: !act.defaultLoop,
      speed: 1,
      fps: act.fps,
      frame_mode: 'source_fps',
      label: act.name,
    };
    commitProject((prev) => ({ ...prev, clips: [...prev.clips, newClip] }));
    setSelectedClipId(newClip.id);
    setSelectedObjectId(targetObj.id);
    showToast(`已添加片段：${actionName} (${t0.toFixed(2)}s–${newClip.t1.toFixed(2)}s)`);
  };

  const handleAddFxFromAsset = (assetId: string, actionName: string, asProjectile: boolean) => {
    const asset = project.assets[assetId];
    const act = asset?.actions[actionName];
    if (!asset || !act) return;
    const t0 = snapTimeToFrame(currentTime, project.stage.fps || 30);
    const t1 = Math.min(project.stage.duration, round4(t0 + 0.7));
    const newFx: FxItem = {
      id: `fx_${Date.now()}`,
      name: `${asset.id}_${actionName}`,
      kind: asProjectile ? 'projectile' : asset.category === 'hit' ? 'hit' : 'fx',
      asset: assetId,
      action: actionName,
      t0,
      t1: Math.max(t0 + 0.2, t1),
      space: asProjectile ? 'projectile' : 'world',
      position: { x: 640, y: 360 },
      flip: false,
      scale: 1,
      z: 20,
      loop: asProjectile,
      speed: 1,
      fps: act.fps,
      detachOnSpawn: true,
      ...(asProjectile
        ? { trajectory: { a: [420, 356], h: [640, 230], c: [860, 360], tf: round4(Math.max(0.2, t1 - t0)) } }
        : {}),
    };
    commitProject((prev) => ({ ...prev, fx: [...prev.fx, newFx] }));
    setSelectedFxId(newFx.id);
    setSelectedObjectId(null);
    showToast(`已添加独立特效：${newFx.name}`);
  };

  const handleAddObjectFromAsset = (assetId: string, kind: ObjectKind) => {
    const asset = project.assets[assetId];
    if (!asset) return;
    const newId = `${assetId}_${project.objects.length + 1}`;
    const startX = kind === 'monster' ? 880 : 320;
    const firstAct = Object.keys(asset.actions)[0];
    commitProject((prev) => ({
      ...prev,
      objects: [
        ...prev.objects,
        {
          id: newId,
          name: asset.name,
          kind,
          asset: assetId,
          flip: false,
          scale: 1,
          z: kind === 'monster' ? 9 : 11,
          visible: true,
          initialPos: { x: startX, y: prev.stage.ground_y },
        },
      ],
      tracks: {
        ...prev.tracks,
        [newId]: { pos: [{ id: `kp_${Date.now()}`, t: 0, x: startX, y: prev.stage.ground_y, easing: 'linear' }] },
      },
      clips: firstAct
        ? [
            ...prev.clips,
            {
              id: `c_${Date.now()}`,
              object: newId,
              action: firstAct,
              t0: 0,
              t1: Math.min(prev.stage.duration, 2.0),
              loop: true,
              holdLastFrame: false,
              speed: 1,
              fps: asset.actions[firstAct].fps,
              frame_mode: 'source_fps',
            },
          ]
        : prev.clips,
    }));
    setSelectedObjectId(newId);
    showToast(`已添加到对象树：${asset.name}`);
  };

  return (
    <div
      className="h-screen w-screen flex flex-col overflow-hidden bg-[#111317] text-[#E6EAF2]"
      data-testid="workshop-root"
      data-playing={isPlaying ? 'true' : 'false'}
      data-frame={frame.outputFrame}
    >
      {/* Top Navigation Bar (clean studio header) */}
      <header className="h-[44px] px-4 flex items-center justify-between gap-6 bg-[#171a20] border-b border-[#262b35] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-sm font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
            FFRS 2D 战斗演出工坊
          </h1>
          <span className="text-[11px] text-slate-400 truncate hidden md:inline">
            {project.name}
          </span>
        </div>

        <nav className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-slate-200 hover:bg-[#232833] rounded whitespace-nowrap shrink-0 transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            <span>导入</span>
          </button>
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:bg-[#232833] disabled:opacity-35 rounded whitespace-nowrap shrink-0"
            title="撤销 (Ctrl+Z)"
            aria-label="撤销"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">撤销</span>
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyFuture.length === 0}
            className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:bg-[#232833] disabled:opacity-35 rounded whitespace-nowrap shrink-0"
            title="重做 (Ctrl+Y)"
            aria-label="重做"
          >
            <Redo2 className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">重做</span>
          </button>
          <button
            type="button"
            onClick={handleResetDemo}
            className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:bg-[#232833] rounded whitespace-nowrap shrink-0"
            title="重置为 10.5s 示例演出"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">重置示例</span>
          </button>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="flex items-center gap-1 px-2 py-1 text-xs text-slate-300 hover:bg-[#232833] rounded whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>说明</span>
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出演出包</span>
          </button>
        </div>
      </header>

      {/* Main Middle Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <LeftPanel
          project={project}
          selectedObjectId={selectedObjectId}
          selectedFxId={selectedFxId}
          onSelectObject={setSelectedObjectId}
          onSelectFx={setSelectedFxId}
          onAddClipFromAsset={handleAddClipFromAsset}
          onAddFxFromAsset={handleAddFxFromAsset}
          onToggleObjectVisible={(id) =>
            commitProject((prev) => ({
              ...prev,
              objects: prev.objects.map((o) => (o.id === id ? { ...o, visible: !o.visible } : o)),
            }))
          }
          onToggleObjectFlip={(id) =>
            commitProject((prev) => ({
              ...prev,
              objects: prev.objects.map((o) => (o.id === id ? { ...o, flip: !o.flip } : o)),
            }))
          }
          onDeleteObject={(id) => {
            commitProject((prev) => ({
              ...prev,
              objects: prev.objects.filter((o) => o.id !== id),
              clips: prev.clips.filter((c) => c.object !== id),
            }));
            if (selectedObjectId === id) setSelectedObjectId(null);
          }}
          onDeleteFx={(id) => {
            commitProject((prev) => ({ ...prev, fx: prev.fx.filter((f) => f.id !== id) }));
            if (selectedFxId === id) setSelectedFxId(null);
          }}
          onAddObjectFromAsset={handleAddObjectFromAsset}
          onOpenImportModal={() => setImportOpen(true)}
        />

        <main className="flex-1 min-w-0 min-h-0">
          <StageCanvas
            project={project}
            frame={frame}
            imageCache={imageCache}
            tool={tool}
            setTool={setTool}
            selectedObjectId={selectedObjectId}
            selectedFxId={selectedFxId}
            onSelectObject={setSelectedObjectId}
            onSelectFx={setSelectedFxId}
            onMoveObject={handleMoveObject}
            onMoveFx={handleMoveFx}
            onMoveTrajectoryPoint={handleMoveTrajectoryPoint}
            onPatchFoot={handlePatchFoot}
            onPatchWeapon={handlePatchWeapon}
            onCopyManualToNeighbor={handleCopyManualToNeighbor}
            onToggleLinesHiddenOnly={() =>
              commitProject((prev) => ({
                ...prev,
                guides: {
                  ...prev.guides,
                  config: {
                    ...prev.guides.config,
                    linesHiddenOnly: !prev.guides.config.linesHiddenOnly,
                  },
                },
              }))
            }
            onJumpNextIssue={handleJumpNextIssue}
            totalIssues={anchorIssues.length}
          />
        </main>

        <InspectorPanel
          project={project}
          frame={frame}
          currentTime={currentTime}
          selectedObjectId={selectedObjectId}
          selectedFxId={selectedFxId}
          selectedClipId={selectedClipId}
          selectedEventId={selectedEventId}
          anchorIssues={anchorIssues}
          onUpdateStage={(patch) =>
            commitProject((prev) => ({ ...prev, stage: { ...prev.stage, ...patch } }))
          }
          onUpdateObject={(id, patch) =>
            commitProject((prev) => ({
              ...prev,
              objects: prev.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)),
            }))
          }
          onUpsertPosKeyframe={handleUpsertPosKeyframe}
          onDeletePosKeyframe={(objId, index) =>
            commitProject((prev) => {
              const tr = prev.tracks[objId] ?? { pos: [] };
              return {
                ...prev,
                tracks: {
                  ...prev.tracks,
                  [objId]: { ...tr, pos: tr.pos.filter((_, i) => i !== index) },
                },
              };
            })
          }
          onUpdateClip={(clipId, patch) =>
            commitProject((prev) => ({
              ...prev,
              clips: prev.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
            }))
          }
          onDeleteClip={(clipId) => {
            commitProject((prev) => ({ ...prev, clips: prev.clips.filter((c) => c.id !== clipId) }));
            if (selectedClipId === clipId) setSelectedClipId(null);
          }}
          onUpdateFx={(fxId, patch) =>
            commitProject((prev) => ({
              ...prev,
              fx: prev.fx.map((f) => (f.id === fxId ? { ...f, ...patch } : f)),
            }))
          }
          onUpdateEvent={(evId, patch) =>
            commitProject((prev) => ({
              ...prev,
              events: prev.events.map((e) => (e.id === evId ? { ...e, ...patch } : e)),
            }))
          }
          onDeleteEvent={(evId) => {
            commitProject((prev) => ({ ...prev, events: prev.events.filter((e) => e.id !== evId) }));
            if (selectedEventId === evId) setSelectedEventId(null);
          }}
          onUpdateGuideConfig={(patch) =>
            commitProject((prev) => ({
              ...prev,
              guides: { ...prev.guides, config: { ...prev.guides.config, ...patch } },
            }))
          }
          onUpdateManualYFix={(assetId, actionName, frameIdx, yFix) => {
            const key = String(frameIdx);
            commitProject((prev) => ({
              ...prev,
              guides: {
                ...prev.guides,
                manual: {
                  ...prev.guides.manual,
                  [assetId]: {
                    ...prev.guides.manual[assetId],
                    [actionName]: {
                      ...prev.guides.manual[assetId]?.[actionName],
                      [key]: {
                        ...(prev.guides.manual[assetId]?.[actionName]?.[key] ?? {}),
                        y_fix: yFix,
                      },
                    },
                  },
                },
              },
            }));
          }}
          onResetManualFrame={(assetId, actionName, frameIdx) => {
            commitProject((prev) => {
              const nextAct = { ...(prev.guides.manual[assetId]?.[actionName] ?? {}) };
              delete nextAct[String(frameIdx)];
              return {
                ...prev,
                guides: {
                  ...prev.guides,
                  manual: {
                    ...prev.guides.manual,
                    [assetId]: {
                      ...prev.guides.manual[assetId],
                      [actionName]: nextAct,
                    },
                  },
                },
              };
            });
            showToast(`已清除 #${frameIdx} 手补点，恢复自动测量数据`);
          }}
          onCopyManualToNeighbor={handleCopyManualToNeighbor}
          onJumpToTime={(t, objId) => {
            setIsPlaying(false);
            setCurrentTime(t);
            if (objId) {
              setSelectedObjectId(objId);
              setSelectedFxId(null);
            }
          }}
        />
      </div>

      {/* Bottom 30fps Timeline */}
      <TimelinePanel
        project={project}
        frame={frame}
        currentTime={currentTime}
        isPlaying={isPlaying}
        snapEnabled={snapEnabled}
        selectedObjectId={selectedObjectId}
        selectedClipId={selectedClipId}
        selectedFxId={selectedFxId}
        selectedEventId={selectedEventId}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onSeek={(t) => {
          setIsPlaying(false);
          setCurrentTime(t);
        }}
        onStepFrame={handleStepFrame}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        onSelectClip={(clip) => {
          setSelectedClipId(clip.id);
          setSelectedObjectId(clip.object);
          setSelectedFxId(null);
          setSelectedEventId(null);
        }}
        onSelectFx={(fxId) => {
          setSelectedFxId(fxId);
          setSelectedObjectId(null);
          setSelectedClipId(null);
          setSelectedEventId(null);
        }}
        onSelectEvent={(ev) => {
          setSelectedEventId(ev.id);
          setCurrentTime(ev.t);
          setIsPlaying(false);
        }}
        onMoveClip={(clipId, t0, t1, commit) => {
          const fn = (prev: WorkshopProject): WorkshopProject => ({
            ...prev,
            clips: prev.clips.map((c) => (c.id === clipId ? { ...c, t0, t1 } : c)),
          });
          if (commit) commitProject(fn);
          else updateTransient(fn);
        }}
        onMoveEvent={(evId, t, commit) => {
          const fn = (prev: WorkshopProject): WorkshopProject => ({
            ...prev,
            events: prev.events.map((e) => (e.id === evId ? { ...e, t } : e)),
          });
          if (commit) commitProject(fn);
          else updateTransient(fn);
        }}
        onMoveFxSpan={(fxId, t0, t1, commit) => {
          const fn = (prev: WorkshopProject): WorkshopProject => ({
            ...prev,
            fx: prev.fx.map((f) =>
              f.id === fxId
                ? {
                    ...f,
                    t0,
                    t1,
                    trajectory: f.trajectory
                      ? { ...f.trajectory, tf: round4(Math.max(0.05, t1 - t0)) }
                      : undefined,
                  }
                : f
            ),
          });
          if (commit) commitProject(fn);
          else updateTransient(fn);
        }}
        onAddEventAtCurrent={() => {
          const t = snapEnabled ? snapTimeToFrame(currentTime, project.stage.fps || 30) : round4(currentTime);
          const ev: TimelineEvent = {
            id: `ev_${Date.now()}`,
            t,
            type: 'hit',
            target: selectedObjectId ?? undefined,
            duration: 0.15,
            intensity: 8,
            note: '新事件',
          };
          commitProject((prev) => ({ ...prev, events: [...prev.events, ev] }));
          setSelectedEventId(ev.id);
          showToast(`已在 ${t.toFixed(2)}s 添加事件标记`);
        }}
      />

      {/* Modals */}
      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImportAsset={(asset, autoGuides) => {
          commitProject((prev) => ({
            ...prev,
            assets: { ...prev.assets, [asset.id]: asset },
            guides: {
              ...prev.guides,
              auto: { ...prev.guides.auto, ...autoGuides },
            },
          }));
          showToast(`已导入素材：${asset.name}`);
        }}
        onImportBackground={(filename, dataUrl) => {
          commitProject((prev) => ({
            ...prev,
            stage: { ...prev.stage, background: filename, backgroundDataUrl: dataUrl },
          }));
          showToast('已更新舞台背景');
        }}
        onImportGuides={(guides) => {
          commitProject((prev) => ({
            ...prev,
            guides: { ...prev.guides, auto: { ...prev.guides.auto, ...guides } },
          }));
          showToast('已导入自动锚点（未覆盖手补数据）');
        }}
        onImportProject={(imported) => {
          const hydrated = hydratePlaceholderDataUrls(imported);
          commitProject(() => hydrated);
          setCurrentTime(0);
          setSelectedObjectId(hydrated.objects[0]?.id ?? null);
          showToast(`已打开工程：${hydrated.name}`);
        }}
      />

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        project={project}
        imageCache={imageCache}
      />

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} project={project} />

      {/* Transient non-blocking feedback toast */}
      {toast && (
        <div className="fixed bottom-[256px] left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded bg-[#1f2633]/95 border border-blue-500/40 text-xs text-slate-100 shadow-lg pointer-events-none whitespace-nowrap">
          {toast}
        </div>
      )}
    </div>
  );
}
