import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, FilePlus2, FolderOpen, Save } from 'lucide-react';
import type {
  ActionDefinition,
  AnimEditorCell,
  AnimEditorState,
  AssetDefinition,
  ClipFrameCell,
  EasingMode,
  FxItem,
  GuidePointsMap,
  ObjectKind,
  Point2D,
  PosSpace,
  SkillConfig,
  TimelineClip,
  TimelineEvent,
  WorkshopProject,
} from './types/project';
import { applyTime, clamp, round4, snapTimeToFrame } from './core/evaluator';
import { fpsToCellDurationS, normalizeActionCells, roundSec } from './core/timeModel';
import { createDemoProject } from './core/demoProject';
import { generateAllPlaceholderAtlases } from './core/spriteGenerator';
import { createSequenceAsset, validateImportedProject } from './core/importer';
import type { ImageCache } from './core/stageRenderer';
import { LeftPanel } from './components/LeftPanel';
import { StageCanvas } from './components/StageCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import {
  type ActionDropPayload,
  type SelectedCellRef,
  TimelinePanel,
} from './components/TimelinePanel';
import { ImportModal } from './components/ImportModal';
import { ExportModal } from './components/ExportModal';
import { ProjectHubModal, type RecentProjectMeta } from './components/ProjectHubModal';
import { PixelViewerModal, type PixelViewerFrameItem } from './components/PixelViewerModal';
import {
  AnimationEditorPanel,
  createDefaultAnimEditorState,
} from './components/AnimationEditorPanel';

const RECENT_KEY = 'ffrs_recent_projects_v1';
const PROJECT_KEY_PREFIX = 'ffrs_project_';
const LEGACY_STORAGE_KEY = 'ffrs_battle_workshop_project_v1';

function makeCellId(prefix = 'cel'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function createBlankProject(name: string): WorkshopProject {
  return {
    version: 1,
    name: name.trim() || '未命名演出工程',
    updatedAt: new Date().toISOString(),
    stage: {
      width: 1280,
      height: 720,
      fps: 30,
      ground_y: 620,
      ground_y_2: 500,
      center_x: 640,
      duration: 10.5,
      background: '',
      backgroundColor: '#000000',
    },
    assets: {},
    objects: [],
    clips: [],
    tracks: {},
    fx: [],
    events: [],
    animEditor: createDefaultAnimEditorState(),
    guides: {
      auto: {},
      manual: {},
      config: {
        autoPath: 'guide_points.json',
        show_in_clean: false,
        showGround: false,
        showCenterLine: false,
        showRuler: false,
        showFootPoints: false,
        showWeaponLine: false,
        showParabola: false,
        showLabels: true,
        showRangeLine: false,
        linesHiddenOnly: false,
        footColor: '#00e5ff',
        weaponColor: '#ff3bd4',
        groundColor: '#7f8ea3',
        parabolaColor: '#fbbf24',
        lineWidth: 2,
        rulerSteps: [40, 80, 120, 160, 200],
        rangeMarkers: [],
        fallbackPolicy: 'interpolate',
      },
    },
  };
}

function buildClipFromAction(
  objectId: string,
  actionName: string,
  t0: number,
  act: ActionDefinition | undefined,
  defaultFps: number
): TimelineClip {
  const normalized = normalizeActionCells(act);
  const cells: ClipFrameCell[] =
    normalized.length > 0
      ? normalized.map((c, idx) => ({
          id: makeCellId(`c${idx}`),
          frame: c.frame,
          duration_s: c.duration_s,
        }))
      : [{ id: makeCellId('c0'), frame: 0, duration_s: fpsToCellDurationS(defaultFps) }];
  const totalS = cells.reduce((acc, c) => acc + c.duration_s, 0);
  return {
    id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    object: objectId,
    action: actionName,
    t0: round4(t0),
    t1: round4(t0 + totalS),
    loop: false,
    holdLastFrame: true,
    speed: 1,
    fps: act?.fps ?? defaultFps,
    frame_mode: 'cell_durations',
    cells,
  };
}

function ensureClipCells(project: WorkshopProject, clip: TimelineClip): ClipFrameCell[] {
  if (Array.isArray(clip.cells) && clip.cells.length > 0) {
    return clip.cells;
  }
  const obj = project.objects.find((o) => o.id === clip.object);
  const act = obj ? project.assets[obj.asset]?.actions[clip.action] : undefined;
  return normalizeActionCells(act).map((c, idx) => ({
    id: c.id || makeCellId(`m${idx}`),
    frame: c.frame,
    duration_s: c.duration_s,
  }));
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

function stripPlaceholderUrls(project: WorkshopProject): WorkshopProject {
  const lightAssets: Record<string, AssetDefinition> = {};
  for (const [id, a] of Object.entries(project.assets)) {
    if (a.sourceType === 'placeholder') {
      const { atlasDataUrl: _drop, ...rest } = a;
      lightAssets[id] = rest;
    } else {
      lightAssets[id] = a;
    }
  }
  return { ...project, assets: lightAssets };
}

function loadRecentList(): RecentProjectMeta[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore corrupt cache
  }
  try {
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      const res = validateImportedProject(parsed);
      if (res.project) {
        const id = 'legacy_autosave';
        const meta: RecentProjectMeta = {
          id,
          name: res.project.name || '上次保存的工程',
          savePath: '浏览器本地存储 (localStorage)',
          updatedAt: res.project.updatedAt || new Date().toISOString(),
        };
        localStorage.setItem(PROJECT_KEY_PREFIX + id, legacyRaw);
        localStorage.setItem(RECENT_KEY, JSON.stringify([meta]));
        return [meta];
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function saveRecentList(list: RecentProjectMeta[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function saveProjectToStorage(id: string, project: WorkshopProject): boolean {
  try {
    const payload = stripPlaceholderUrls(project);
    localStorage.setItem(PROJECT_KEY_PREFIX + id, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

function loadProjectFromStorage(id: string): WorkshopProject | null {
  try {
    const raw = localStorage.getItem(PROJECT_KEY_PREFIX + id);
    if (!raw) return null;
    const res = validateImportedProject(JSON.parse(raw));
    return res.project ? hydratePlaceholderDataUrls(res.project) : null;
  } catch {
    return null;
  }
}

interface ClipboardState {
  kind: 'cells' | 'clips';
  sourceObjectId?: string;
  sourceActionName?: string;
  cells?: Array<{ frame: number; duration_s: number }>;
  clips?: TimelineClip[];
}

export default function App() {
  const [recentProjects, setRecentProjects] = useState<RecentProjectMeta[]>(() => loadRecentList());
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeSavePath, setActiveSavePath] = useState<string>('浏览器本地存储 (localStorage)');
  const [hasLoadedProject, setHasLoadedProject] = useState<boolean>(false);
  const [hubOpen, setHubOpen] = useState<boolean>(true);
  const [hubMode, setHubMode] = useState<'hub' | 'create'>('hub');
  const [dirty, setDirty] = useState<boolean>(false);

  const [activeView, setActiveView] = useState<'stage' | 'anim'>('stage');
  const [project, setProject] = useState<WorkshopProject>(() => createBlankProject('未命名演出工程'));
  const [historyPast, setHistoryPast] = useState<WorkshopProject[]>([]);

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);

  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [selectedFxId, setSelectedFxId] = useState<string | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [selectedCells, setSelectedCells] = useState<SelectedCellRef[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importTargetAsset, setImportTargetAsset] = useState<{ id: string; name: string } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [pixelViewer, setPixelViewer] = useState<{
    open: boolean;
    title: string;
    frames: PixelViewerFrameItem[];
    index: number;
  }>({ open: false, title: '', frames: [], index: 0 });

  const [toast, setToast] = useState<{ msg: string; tone?: 'info' | 'error' } | null>(null);
  const [imageTick, setImageTick] = useState(0);

  // Adobe PR-style resizable splitters
  const [leftWidth, setLeftWidth] = useState(276);
  const [rightWidth, setRightWidth] = useState(312);
  const [timelineHeight, setTimelineHeight] = useState(268);
  const [resizing, setResizing] = useState<'left' | 'right' | 'timeline' | null>(null);

  const imageCacheRef = useRef<ImageCache>({ atlases: {}, frames: {} });
  const toastTimerRef = useRef<number | null>(null);
  const dragBaseProjectRef = useRef<WorkshopProject | null>(null);
  const playStartRef = useRef<{ wall: number; time: number } | null>(null);

  const showToast = useCallback((msg: string, tone: 'info' | 'error' = 'info') => {
    setToast({ msg, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    if (!resizing) return;
    const onMove = (e: PointerEvent) => {
      if (resizing === 'left') {
        setLeftWidth(clamp(e.clientX, 200, 520));
      } else if (resizing === 'right') {
        setRightWidth(clamp(window.innerWidth - e.clientX, 240, 520));
      } else if (resizing === 'timeline') {
        setTimelineHeight(clamp(window.innerHeight - e.clientY, 160, 540));
      }
    };
    const onUp = () => setResizing(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    document.body.style.cursor = resizing === 'timeline' ? 'row-resize' : 'col-resize';
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
    };
  }, [resizing]);

  // Preload all asset atlas/frame images + background into imageCacheRef
  useEffect(() => {
    const cache = imageCacheRef.current;

    if (project.stage.backgroundDataUrl) {
      if (!cache.background || cache.background.src !== project.stage.backgroundDataUrl) {
        const bg = new Image();
        bg.onload = () => setImageTick((v) => v + 1);
        bg.src = project.stage.backgroundDataUrl;
        cache.background = bg;
      }
    } else {
      cache.background = undefined;
    }

    for (const [assetId, asset] of Object.entries(project.assets)) {
      if (asset.atlasDataUrl) {
        const existing = cache.atlases[assetId];
        if (!existing || existing.src !== asset.atlasDataUrl) {
          const img = new Image();
          img.onload = () => setImageTick((v) => v + 1);
          img.src = asset.atlasDataUrl;
          cache.atlases[assetId] = img;
        }
      }
      for (const [actionName, act] of Object.entries(asset.actions)) {
        if (act.frameDataUrls && act.frameDataUrls.length > 0) {
          const key = `${assetId}::${actionName}`;
          const prevList = cache.frames[key] ?? [];
          const nextList: HTMLImageElement[] = act.frameDataUrls.map((url, idx) => {
            const cur = prevList[idx];
            if (cur && cur.src === url) return cur;
            const img = new Image();
            img.onload = () => setImageTick((v) => v + 1);
            img.src = url;
            return img;
          });
          cache.frames[key] = nextList;
        }
      }
    }
  }, [project.assets, project.stage.backgroundDataUrl]);

  const frame = useMemo(() => {
    void imageTick;
    return applyTime(project, currentTime);
  }, [project, currentTime, imageTick]);

  // Compute loop range when user selects >= 2 contiguous cells (or a clip's cells)
  const selectionLoopRange = useMemo<{ t0: number; t1: number } | null>(() => {
    if (selectedCells.length < 2) return null;
    let minT = Infinity;
    let maxT = -Infinity;
    const objIds = new Set<string>();
    for (const ref of selectedCells) {
      const clip = project.clips.find((c) => c.id === ref.clipId);
      if (!clip) continue;
      objIds.add(clip.object);
      const cells = ensureClipCells(project, clip);
      let cursor = clip.t0;
      for (let i = 0; i < cells.length; i++) {
        const dur = cells[i].duration_s;
        if (i === ref.cellIndex) {
          minT = Math.min(minT, cursor);
          maxT = Math.max(maxT, cursor + dur);
          break;
        }
        cursor += dur;
      }
    }
    if (objIds.size !== 1 || !Number.isFinite(minT) || maxT <= minT) return null;
    return { t0: round4(minT), t1: round4(maxT) };
  }, [project, selectedCells]);

  const commitProject = useCallback(
    (updater: (prev: WorkshopProject) => WorkshopProject) => {
      setProject((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        setHistoryPast((past) => [...past.slice(-39), prev]);
        setDirty(true);
        return { ...next, updatedAt: new Date().toISOString() };
      });
    },
    []
  );

  const updateProjectWithCommit = useCallback(
    (updater: (prev: WorkshopProject) => WorkshopProject, commit: boolean) => {
      setProject((prev) => {
        if (!dragBaseProjectRef.current) {
          dragBaseProjectRef.current = prev;
        }
        const next = updater(prev);
        if (commit) {
          const base = dragBaseProjectRef.current;
          dragBaseProjectRef.current = null;
          if (base && base !== next) {
            setHistoryPast((past) => [...past.slice(-39), base]);
            setDirty(true);
          }
          return { ...next, updatedAt: new Date().toISOString() };
        }
        return next;
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    setHistoryPast((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setProject(previous);
      setDirty(true);
      showToast('已撤回上一步操作');
      return past.slice(0, -1);
    });
  }, [showToast]);

  const handleSaveProject = useCallback(() => {
    if (!hasLoadedProject) {
      showToast('请先新建或打开一个工程', 'error');
      return;
    }
    const id = activeProjectId || `proj_${Date.now()}`;
    const stamped: WorkshopProject = { ...project, updatedAt: new Date().toISOString() };
    const ok = saveProjectToStorage(id, stamped);
    setActiveProjectId(id);
    setProject(stamped);

    const meta: RecentProjectMeta = {
      id,
      name: stamped.name || '未命名演出工程',
      savePath: activeSavePath,
      updatedAt: stamped.updatedAt,
      isDemo: id === 'demo_placeholder',
    };
    const nextList = [meta, ...recentProjects.filter((r) => r.id !== id)].slice(0, 12);
    setRecentProjects(nextList);
    saveRecentList(nextList);

    if (ok) {
      setDirty(false);
      showToast(`已保存：${meta.name}`);
    } else {
      showToast('本地存储空间已满，请通过「导出演出」下载工程文件备份', 'error');
    }
  }, [activeProjectId, activeSavePath, hasLoadedProject, project, recentProjects, showToast]);

  // Global shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 's') {
        e.preventDefault();
        handleSaveProject();
        return;
      }

      if (hubOpen || importOpen || exportOpen || pixelViewer.open) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) {
        return;
      }

      if (e.code === 'Space' && activeView === 'stage') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'ArrowLeft' && activeView === 'stage') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime((t) => clamp(round4(t - 1 / (project.stage.fps || 30)), 0, project.stage.duration));
      } else if (e.key === 'ArrowRight' && activeView === 'stage') {
        e.preventDefault();
        setIsPlaying(false);
        setCurrentTime((t) => clamp(round4(t + 1 / (project.stage.fps || 30)), 0, project.stage.duration));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeView,
    exportOpen,
    handleSaveProject,
    hubOpen,
    importOpen,
    pixelViewer.open,
    project.stage.duration,
    project.stage.fps,
  ]);

  // Playback RAF loop (respects selectionLoopRange when contiguous cells are highlighted!)
  useEffect(() => {
    if (!isPlaying) {
      playStartRef.current = null;
      return;
    }
    const loopStart = selectionLoopRange?.t0 ?? 0;
    const loopEnd = selectionLoopRange?.t1 ?? project.stage.duration;
    const startTime =
      selectionLoopRange && (currentTime < loopStart || currentTime >= loopEnd)
        ? loopStart
        : currentTime;

    if (startTime !== currentTime) {
      setCurrentTime(startTime);
    }
    playStartRef.current = { wall: performance.now(), time: startTime };
    let rafId = 0;

    const tick = (now: number) => {
      const base = playStartRef.current;
      if (!base) return;
      const elapsed = (now - base.wall) / 1000;
      let nextT = base.time + elapsed;
      if (nextT >= loopEnd) {
        nextT = loopStart;
        playStartRef.current = { wall: now, time: loopStart };
      }
      setCurrentTime(round4(nextT));
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, project.stage.duration, selectionLoopRange]);

  const resetSelection = () => {
    setSelectedObjectId(null);
    setSelectedFxId(null);
    setSelectedClipId(null);
    setSelectedClipIds([]);
    setSelectedCells([]);
    setSelectedEventId(null);
    setHistoryPast([]);
    setIsPlaying(false);
  };

  // --- Select stage object & auto-lock its corresponding clip cell on timeline ---
  const handleSelectObjectAndLockCell = useCallback(
    (objectId: string | null) => {
      setSelectedObjectId(objectId);
      setSelectedFxId(null);
      setSelectedEventId(null);
      if (!objectId) return;

      const evalObj = frame.objects.find((o) => o.id === objectId);
      const targetClip =
        (evalObj?.clipId && project.clips.find((c) => c.id === evalObj.clipId)) ||
        project.clips
          .filter((c) => c.object === objectId)
          .sort((a, b) => a.t0 - b.t0)[0];

      if (targetClip) {
        const cellIdx = evalObj?.sourceCellIndex ?? 0;
        setSelectedClipId(targetClip.id);
        setSelectedClipIds([]);
        setSelectedCells([{ clipId: targetClip.id, cellIndex: Math.max(0, cellIdx) }]);
      }
    },
    [frame.objects, project.clips]
  );

  // --- Project Hub Handlers ---
  const handleCreateProject = (name: string, savePath: string) => {
    const id = `proj_${Date.now()}`;
    const blank = createBlankProject(name);
    setProject(blank);
    setActiveProjectId(id);
    setActiveSavePath(savePath || '浏览器本地存储 (localStorage)');
    setHasLoadedProject(true);
    setHubOpen(false);
    setActiveView('stage');
    setCurrentTime(0);
    setDirty(false);
    resetSelection();

    saveProjectToStorage(id, blank);
    const meta: RecentProjectMeta = {
      id,
      name: blank.name,
      savePath: savePath || '浏览器本地存储 (localStorage)',
      updatedAt: blank.updatedAt,
    };
    const nextList = [meta, ...recentProjects.filter((r) => r.id !== id)].slice(0, 12);
    setRecentProjects(nextList);
    saveRecentList(nextList);
    showToast(`已新建空白工程：${blank.name}`);
  };

  const handleOpenRecent = (id: string) => {
    const loaded = loadProjectFromStorage(id);
    if (!loaded) {
      showToast('未能读取该工程缓存，可能已被清理', 'error');
      return;
    }
    const meta = recentProjects.find((r) => r.id === id);
    setProject(loaded);
    setActiveProjectId(id);
    setActiveSavePath(meta?.savePath || '浏览器本地存储 (localStorage)');
    setHasLoadedProject(true);
    setHubOpen(false);
    setActiveView('stage');
    setCurrentTime(0);
    setDirty(false);
    resetSelection();
    if (loaded.objects[0]) setSelectedObjectId(loaded.objects[0].id);
    showToast(`已打开工程：${loaded.name}`);
  };

  const handleDeleteRecent = (id: string) => {
    try {
      localStorage.removeItem(PROJECT_KEY_PREFIX + id);
    } catch {
      // ignore
    }
    const nextList = recentProjects.filter((r) => r.id !== id);
    setRecentProjects(nextList);
    saveRecentList(nextList);
    showToast('已从最近列表移除');
  };

  const handleOpenProjectFile = (loaded: WorkshopProject) => {
    const hydrated = hydratePlaceholderDataUrls(loaded);
    const id = `proj_${Date.now()}`;
    setProject(hydrated);
    setActiveProjectId(id);
    setActiveSavePath('本地导入文件');
    setHasLoadedProject(true);
    setHubOpen(false);
    setActiveView('stage');
    setCurrentTime(0);
    setDirty(false);
    resetSelection();
    if (hydrated.objects[0]) setSelectedObjectId(hydrated.objects[0].id);
    saveProjectToStorage(id, hydrated);
    const meta: RecentProjectMeta = {
      id,
      name: hydrated.name || '导入工程',
      savePath: '本地导入文件',
      updatedAt: new Date().toISOString(),
    };
    const nextList = [meta, ...recentProjects.filter((r) => r.id !== id)].slice(0, 12);
    setRecentProjects(nextList);
    saveRecentList(nextList);
    showToast(`已打开工程文件：${hydrated.name}`);
  };

  const handleOpenDemo = () => {
    const demo = hydratePlaceholderDataUrls(createDemoProject());
    const id = 'demo_placeholder';
    setProject(demo);
    setActiveProjectId(id);
    setActiveSavePath('内置占位示例工程');
    setHasLoadedProject(true);
    setHubOpen(false);
    setActiveView('stage');
    setCurrentTime(2.4);
    setDirty(false);
    resetSelection();
    setSelectedObjectId('hero');
    setSelectedClipId('c_h_atk');
    setSelectedClipIds(['c_h_atk']);
    saveProjectToStorage(id, demo);
    const meta: RecentProjectMeta = {
      id,
      name: demo.name,
      savePath: '内置占位示例工程',
      updatedAt: new Date().toISOString(),
      isDemo: true,
    };
    const nextList = [meta, ...recentProjects.filter((r) => r.id !== id)].slice(0, 12);
    setRecentProjects(nextList);
    saveRecentList(nextList);
    showToast('已打开占位素材示例工程');
  };

  // --- Object & Asset Actions (1 asset ID -> max 1 object/track, auto-creates 0s idle clip!) ---
  const handleAddObjectFromAsset = useCallback(
    (assetId: string, kind: ObjectKind, pos?: Point2D) => {
      const asset = project.assets[assetId];
      if (!asset) return;

      // Enforce 1 asset -> 1 object & track!
      const existing = project.objects.find((o) => o.asset === assetId);
      if (existing) {
        showToast('已生成：每个资产只能生成一条对象轨道（删除该轨道后可重新生成）', 'error');
        return;
      }

      const defaultActionName = asset.actions.idle
        ? 'idle'
        : Object.keys(asset.actions)[0] ?? null;
      const defaultAction = defaultActionName ? asset.actions[defaultActionName] : undefined;

      const objId = `${kind}_${Date.now().toString(36)}`;
      const defaultY = kind === 'monster' ? project.stage.ground_y_2 ?? 500 : project.stage.ground_y;
      const spawnPos = pos ?? { x: project.stage.center_x, y: defaultY };
      const idleClip = defaultActionName
        ? buildClipFromAction(objId, defaultActionName, 0, defaultAction, project.stage.fps)
        : null;

      commitProject((prev) => ({
        ...prev,
        objects: [
          ...prev.objects,
          {
            id: objId,
            name: asset.name,
            kind,
            asset: assetId,
            flip: false,
            flipY: false,
            rotationDeg: 0,
            locked: false,
            scale: 1,
            z: 10 + prev.objects.length,
            visible: true,
            initialPos: spawnPos,
            role: kind === 'monster' ? 'target' : 'caster',
            label: asset.name,
          },
        ],
        tracks: {
          ...prev.tracks,
          [objId]: {
            pos: [
              {
                id: `pk_${Date.now()}`,
                t: 0,
                x: Math.round(spawnPos.x),
                y: Math.round(spawnPos.y),
                easing: 'linear',
                space: 'absolute',
              },
            ],
          },
        },
        clips: idleClip ? [...prev.clips, idleClip] : prev.clips,
      }));
      setCurrentTime(0);
      setSelectedObjectId(objId);
      setSelectedFxId(null);
      if (idleClip) {
        setSelectedClipId(idleClip.id);
        setSelectedClipIds([]);
        setSelectedCells([{ clipId: idleClip.id, cellIndex: 0 }]);
      }
      showToast(
        idleClip
          ? `已生成对象「${asset.name}」并在 0s 添加默认待机片段（${idleClip.cells?.length ?? 1}帧）`
          : `已添加对象到舞台：${asset.name}`
      );
    },
    [commitProject, project.assets, project.objects, project.stage.center_x, project.stage.fps, project.stage.ground_y, project.stage.ground_y_2, showToast]
  );

  const handleDeleteObject = useCallback(
    (objId: string) => {
      const obj = project.objects.find((o) => o.id === objId);
      if (obj?.locked) {
        showToast('轨道已锁定，请先解锁再删除', 'error');
        return;
      }
      commitProject((prev) => ({
        ...prev,
        objects: prev.objects.filter((o) => o.id !== objId),
        clips: prev.clips.filter((c) => c.object !== objId),
      }));
      if (selectedObjectId === objId) setSelectedObjectId(null);
      setSelectedCells([]);
      setSelectedClipId(null);
      setSelectedClipIds([]);
      showToast('已删除对象及轨道（原资产可重新生成）');
    },
    [commitProject, project.objects, selectedObjectId, showToast]
  );

  const handleDeleteAsset = useCallback(
    (assetId: string) => {
      const asset = project.assets[assetId];
      if (!asset) return;
      commitProject((prev) => {
        const nextAssets = { ...prev.assets };
        delete nextAssets[assetId];
        const removedObjIds = new Set(prev.objects.filter((o) => o.asset === assetId).map((o) => o.id));
        return {
          ...prev,
          assets: nextAssets,
          objects: prev.objects.filter((o) => o.asset !== assetId),
          clips: prev.clips.filter((c) => !removedObjIds.has(c.object)),
          fx: prev.fx.filter((f) => f.asset !== assetId),
        };
      });
      setSelectedObjectId(null);
      setSelectedClipId(null);
      setSelectedCells([]);
      showToast(`已删除资产：${asset.name}`);
    },
    [commitProject, project.assets, showToast]
  );

  const handleDeleteAction = useCallback(
    (assetId: string, actionName: string) => {
      const asset = project.assets[assetId];
      if (!asset) return;
      commitProject((prev) => {
        const cur = prev.assets[assetId];
        if (!cur) return prev;
        const nextActions = { ...cur.actions };
        delete nextActions[actionName];
        const objIds = new Set(prev.objects.filter((o) => o.asset === assetId).map((o) => o.id));
        return {
          ...prev,
          assets: {
            ...prev.assets,
            [assetId]: { ...cur, actions: nextActions },
          },
          clips: prev.clips.filter((c) => !(objIds.has(c.object) && c.action === actionName)),
        };
      });
      showToast(`已删除动作片段：${actionName}`);
    },
    [commitProject, project.assets, showToast]
  );

  const handleAddClipFromAsset = useCallback(
    (assetId: string, actionName: string, targetObjectIdHint?: string | null, dropTimeS?: number) => {
      const asset = project.assets[assetId];
      const act = asset?.actions[actionName];
      if (!asset || !act) return;

      const t0 = dropTimeS !== undefined ? dropTimeS : currentTime;
      const targetObj =
        (targetObjectIdHint && project.objects.find((o) => o.id === targetObjectIdHint)) ||
        project.objects.find((o) => o.asset === assetId);

      if (!targetObj) {
        const newObjId = `obj_${Date.now().toString(36)}`;
        const clip = buildClipFromAction(newObjId, actionName, t0, act, project.stage.fps);
        commitProject((prev) => ({
          ...prev,
          objects: [
            ...prev.objects,
            {
              id: newObjId,
              name: asset.name,
              kind: asset.category === 'monster' ? 'monster' : 'character',
              asset: assetId,
              flip: false,
              flipY: false,
              rotationDeg: 0,
              locked: false,
              scale: 1,
              z: 10 + prev.objects.length,
              visible: true,
              initialPos: { x: prev.stage.center_x, y: prev.stage.ground_y },
              role: asset.category === 'monster' ? 'target' : 'caster',
            },
          ],
          tracks: {
            ...prev.tracks,
            [newObjId]: {
              pos: [
                {
                  id: `pk_${Date.now()}`,
                  t: 0,
                  x: prev.stage.center_x,
                  y: prev.stage.ground_y,
                  easing: 'linear',
                  space: 'absolute',
                },
              ],
            },
          },
          clips: [...prev.clips, clip],
        }));
        setSelectedObjectId(newObjId);
        setSelectedClipId(clip.id);
        setSelectedClipIds([]);
        setSelectedCells([{ clipId: clip.id, cellIndex: 0 }]);
        showToast(`已创建对象并添加 ${clip.cells?.length ?? 1} 帧片段：${actionName}`);
        return;
      }

      if (targetObj.locked) {
        showToast('目标轨道已锁定，请先解锁再添加片段', 'error');
        return;
      }

      const clip = buildClipFromAction(targetObj.id, actionName, t0, act, project.stage.fps);
      commitProject((prev) => ({
        ...prev,
        clips: [...prev.clips, clip],
      }));
      setSelectedObjectId(targetObj.id);
      setSelectedClipId(clip.id);
      setSelectedClipIds([]);
      setSelectedCells([{ clipId: clip.id, cellIndex: 0 }]);
      showToast(
        `已在 ${t0.toFixed(2)}s 添加 ${clip.cells?.length ?? 1} 帧片段：${actionName}（${(clip.t1 - clip.t0).toFixed(3)}s）`
      );
    },
    [commitProject, currentTime, project.assets, project.objects, project.stage.fps, showToast]
  );

  const handleAddFxFromAsset = useCallback(
    (assetId: string, actionName: string, asProjectile: boolean, dropTimeS?: number) => {
      const asset = project.assets[assetId];
      const act = asset?.actions[actionName];
      if (!asset || !act) return;
      const t0 = round4(dropTimeS !== undefined ? dropTimeS : currentTime);
      const actDur = normalizeActionCells(act).reduce((a, c) => a + c.duration_s, 0) || 0.8;
      const fxId = `fx_${Date.now().toString(36)}`;
      const newFx: FxItem = {
        id: fxId,
        name: `${asset.name} (${actionName})`,
        kind: asProjectile ? 'projectile' : asset.category === 'hit' ? 'hit' : 'fx',
        asset: assetId,
        action: actionName,
        t0,
        t1: round4(t0 + Math.max(0.2, actDur)),
        space: asProjectile ? 'world' : 'target',
        position: { x: project.stage.center_x, y: project.stage.ground_y - 60 },
        offset: { x: 0, y: -40 },
        flip: false,
        scale: 1,
        z: 30,
        loop: false,
        speed: 1,
        fps: act.fps || 30,
        trajectory: asProjectile
          ? {
              a: [440, 360],
              h: [660, 220],
              c: [900, 390],
              tf: Math.max(0.3, round4(actDur)),
            }
          : undefined,
      };
      commitProject((prev) => ({ ...prev, fx: [...prev.fx, newFx] }));
      setSelectedFxId(fxId);
      setSelectedObjectId(null);
      setSelectedClipId(null);
      showToast(`已添加特效：${newFx.name}`);
    },
    [commitProject, currentTime, project.assets, project.stage.center_x, project.stage.ground_y, showToast]
  );

  const handleDropActionToTimeline = useCallback(
    (payload: ActionDropPayload, objectIdHint: string | null, dropTimeS: number) => {
      if (payload.isFx) {
        handleAddFxFromAsset(payload.assetId, payload.actionName, !!payload.asProjectile, dropTimeS);
      } else {
        handleAddClipFromAsset(payload.assetId, payload.actionName, objectIdHint, dropTimeS);
      }
    },
    [handleAddClipFromAsset, handleAddFxFromAsset]
  );

  // --- Clip Cells Editing ---
  const handleUpdateClipCellDuration = useCallback(
    (clipId: string, cellIndex: number, durationS: number) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => {
          if (c.id !== clipId) return c;
          const cells = ensureClipCells(prev, c);
          if (cellIndex < 0 || cellIndex >= cells.length) return c;
          const nextCells = cells.map((cel, i) =>
            i === cellIndex ? { ...cel, duration_s: roundSec(durationS) } : cel
          );
          const totalS = nextCells.reduce((acc, cel) => acc + cel.duration_s, 0);
          return { ...c, frame_mode: 'cell_durations', cells: nextCells, t1: round4(c.t0 + totalS) };
        }),
      }));
    },
    [commitProject]
  );

  const handleDuplicateClipCell = useCallback(
    (clipId: string, cellIndex: number) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => {
          if (c.id !== clipId) return c;
          const cells = ensureClipCells(prev, c);
          const src = cells[cellIndex];
          if (!src) return c;
          const copy: ClipFrameCell = {
            id: makeCellId('dup'),
            frame: src.frame,
            duration_s: src.duration_s,
          };
          const nextCells = [...cells.slice(0, cellIndex + 1), copy, ...cells.slice(cellIndex + 1)];
          const totalS = nextCells.reduce((acc, cel) => acc + cel.duration_s, 0);
          return { ...c, frame_mode: 'cell_durations', cells: nextCells, t1: round4(c.t0 + totalS) };
        }),
      }));
      showToast('已复制该格（含源帧与时长）');
    },
    [commitProject, showToast]
  );

  const handleDeleteClipCell = useCallback(
    (clipId: string, cellIndex: number) => {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => {
          if (c.id !== clipId) return c;
          const cells = ensureClipCells(prev, c);
          if (cells.length <= 1 || cellIndex < 0 || cellIndex >= cells.length) return c;
          const nextCells = cells.filter((_, i) => i !== cellIndex);
          const totalS = nextCells.reduce((acc, cel) => acc + cel.duration_s, 0);
          return { ...c, frame_mode: 'cell_durations', cells: nextCells, t1: round4(c.t0 + totalS) };
        }),
      }));
    },
    [commitProject]
  );

  const handleRecalcClipCellsToFps = useCallback(
    (clipId: string, targetFps: number, selectedIndices?: number[]) => {
      const dur = fpsToCellDurationS(targetFps);
      const idxSet = selectedIndices ? new Set(selectedIndices) : null;
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => {
          if (c.id !== clipId) return c;
          const cells = ensureClipCells(prev, c);
          const nextCells = cells.map((cel, i) =>
            !idxSet || idxSet.has(i) ? { ...cel, duration_s: dur } : cel
          );
          const totalS = nextCells.reduce((acc, cel) => acc + cel.duration_s, 0);
          return { ...c, frame_mode: 'cell_durations', cells: nextCells, t1: round4(c.t0 + totalS) };
        }),
      }));
      showToast(`已按 ${targetFps}fps（每格 ${dur.toFixed(4)}s）重算该片段`);
    },
    [commitProject, showToast]
  );

  // --- Timeline Copy / Paste (FIXED: pastes ALL X copied cells at current playhead!) ---
  const handleCopySelection = useCallback(() => {
    if (selectedCells.length > 0) {
      // Sort selected cells in chronological order across clips
      const ordered = [...selectedCells].sort((a, b) => {
        const ca = project.clips.find((c) => c.id === a.clipId);
        const cb = project.clips.find((c) => c.id === b.clipId);
        if (!ca || !cb) return 0;
        if (ca.id === cb.id) return a.cellIndex - b.cellIndex;
        return ca.t0 - cb.t0;
      });
      const copied: Array<{ frame: number; duration_s: number }> = [];
      let sourceObjectId: string | undefined;
      let sourceActionName: string | undefined;
      for (const ref of ordered) {
        const clip = project.clips.find((c) => c.id === ref.clipId);
        if (!clip) continue;
        if (!sourceObjectId) {
          sourceObjectId = clip.object;
          sourceActionName = clip.action;
        }
        const cells = ensureClipCells(project, clip);
        const cel = cells[ref.cellIndex];
        if (cel) copied.push({ frame: cel.frame, duration_s: cel.duration_s });
      }
      if (copied.length > 0) {
        setClipboard({ kind: 'cells', sourceObjectId, sourceActionName, cells: copied });
        showToast(`已复制 ${copied.length} 个连续帧格（可拖进度条到任意位置 Ctrl+V 粘贴）`);
        return;
      }
    }
    const targetIds = selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : [];
    const clipsToCopy = project.clips.filter((c) => targetIds.includes(c.id));
    if (clipsToCopy.length > 0) {
      setClipboard({
        kind: 'clips',
        clips: clipsToCopy.map((c) => ({ ...c, cells: ensureClipCells(project, c) })),
      });
      showToast(`已复制 ${clipsToCopy.length} 个动作片段`);
    }
  }, [project, selectedCells, selectedClipId, selectedClipIds, showToast]);

  const handlePasteSelection = useCallback(() => {
    if (!clipboard) {
      showToast('剪贴板为空，请先按 Ctrl+C 复制帧格或片段', 'error');
      return;
    }

    if (clipboard.kind === 'cells' && clipboard.cells && clipboard.cells.length > 0) {
      const pattern = clipboard.cells;
      const targetObjId = clipboard.sourceObjectId || selectedObjectId || project.objects[0]?.id;
      const targetObj = project.objects.find((o) => o.id === targetObjId);
      if (targetObj?.locked) {
        showToast('目标轨道已锁定，请先解锁再粘贴', 'error');
        return;
      }

      // Check if playhead `currentTime` sits inside an existing clip on the target object
      // Prefer the currently selected clip or source clip when sitting on an exact boundary (e.g. 2.20s)
      const coveringClips = targetObjId
        ? project.clips.filter(
            (c) =>
              c.object === targetObjId &&
              currentTime >= c.t0 - 1e-4 &&
              currentTime <= c.t1 + 1e-4
          )
        : [];
      const coveringClip =
        coveringClips.find((c) => c.id === selectedClipId) ||
        coveringClips.find((c) => c.id === selectedCells[0]?.clipId) ||
        coveringClips[0];

      if (coveringClip) {
        const cells = ensureClipCells(project, coveringClip);
        let cursor = coveringClip.t0;
        let insertAfter = cells.length - 1;
        for (let i = 0; i < cells.length; i++) {
          cursor += cells[i].duration_s;
          if (currentTime <= cursor + 1e-4) {
            insertAfter = i;
            break;
          }
        }
        const inserted: ClipFrameCell[] = pattern.map((p, k) => ({
          id: makeCellId(`pst${k}`),
          frame: p.frame,
          duration_s: p.duration_s,
        }));
        commitProject((prev) => ({
          ...prev,
          clips: prev.clips.map((c) => {
            if (c.id !== coveringClip.id) return c;
            const curCells = ensureClipCells(prev, c);
            const nextCells = [
              ...curCells.slice(0, insertAfter + 1),
              ...inserted,
              ...curCells.slice(insertAfter + 1),
            ];
            const totalS = nextCells.reduce((acc, cel) => acc + cel.duration_s, 0);
            return { ...c, frame_mode: 'cell_durations', cells: nextCells, t1: round4(c.t0 + totalS) };
          }),
        }));
        const newSel = inserted.map((_, k) => ({
          clipId: coveringClip.id,
          cellIndex: insertAfter + 1 + k,
        }));
        setSelectedCells(newSel);
        setSelectedClipId(coveringClip.id);
        setSelectedClipIds([]);
        showToast(`已在 ${currentTime.toFixed(2)}s 右侧插入粘贴 ${pattern.length} 个帧格`);
        return;
      }

      // Otherwise, create a brand new clip at `currentTime` holding ALL X copied cells!
      if (!targetObjId) {
        showToast('请先添加至少一个对象轨道', 'error');
        return;
      }
      const newCells: ClipFrameCell[] = pattern.map((p, k) => ({
        id: makeCellId(`pst${k}`),
        frame: p.frame,
        duration_s: p.duration_s,
      }));
      const totalS = newCells.reduce((acc, cel) => acc + cel.duration_s, 0);
      const newClipId = `clip_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const fallbackAction =
        clipboard.sourceActionName ||
        project.clips.find((c) => c.object === targetObjId)?.action ||
        'idle';
      const newClip: TimelineClip = {
        id: newClipId,
        object: targetObjId,
        action: fallbackAction,
        t0: round4(currentTime),
        t1: round4(currentTime + totalS),
        loop: false,
        holdLastFrame: true,
        speed: 1,
        fps: project.stage.fps,
        frame_mode: 'cell_durations',
        cells: newCells,
      };
      commitProject((prev) => ({
        ...prev,
        clips: [...prev.clips, newClip],
      }));
      setSelectedClipId(newClipId);
      setSelectedClipIds([]);
      setSelectedCells(newCells.map((_, idx) => ({ clipId: newClipId, cellIndex: idx })));
      showToast(`已在 ${currentTime.toFixed(2)}s 粘贴创建 ${pattern.length} 格新片段`);
      return;
    }

    if (clipboard.kind === 'clips' && clipboard.clips && clipboard.clips.length > 0) {
      const minT0 = Math.min(...clipboard.clips.map((c) => c.t0));
      const newIds: string[] = [];
      commitProject((prev) => {
        const added: TimelineClip[] = clipboard.clips!.map((src, i) => {
          const offset = src.t0 - minT0;
          const id = `clip_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`;
          newIds.push(id);
          const cells = (src.cells ?? []).map((cel, j) => ({
            id: makeCellId(`cp${j}`),
            frame: cel.frame,
            duration_s: cel.duration_s,
          }));
          const len = cells.length > 0 ? cells.reduce((a, c) => a + c.duration_s, 0) : src.t1 - src.t0;
          const t0 = round4(currentTime + offset);
          return { ...src, id, t0, t1: round4(t0 + len), cells };
        });
        return { ...prev, clips: [...prev.clips, ...added] };
      });
      setSelectedClipIds(newIds);
      setSelectedClipId(newIds[0] ?? null);
      setSelectedCells([]);
      showToast(`已在 ${currentTime.toFixed(2)}s 粘贴 ${newIds.length} 个片段`);
    }
  }, [clipboard, commitProject, currentTime, project.clips, project.objects, project.stage.fps, selectedCells, selectedClipId, selectedObjectId, showToast]);

  const handleDeleteSelection = useCallback(() => {
    if (selectedCells.length > 0) {
      const byClip = new Map<string, Set<number>>();
      for (const ref of selectedCells) {
        if (!byClip.has(ref.clipId)) byClip.set(ref.clipId, new Set());
        byClip.get(ref.clipId)!.add(ref.cellIndex);
      }
      commitProject((prev) => {
        const nextClips: TimelineClip[] = [];
        for (const c of prev.clips) {
          const dropSet = byClip.get(c.id);
          if (!dropSet) {
            nextClips.push(c);
            continue;
          }
          const obj = prev.objects.find((o) => o.id === c.object);
          if (obj?.locked) {
            nextClips.push(c);
            continue;
          }
          const cells = ensureClipCells(prev, c);
          const remaining = cells.filter((_, i) => !dropSet.has(i));
          if (remaining.length === 0) continue;
          const totalS = remaining.reduce((a, cel) => a + cel.duration_s, 0);
          nextClips.push({ ...c, frame_mode: 'cell_durations', cells: remaining, t1: round4(c.t0 + totalS) });
        }
        return { ...prev, clips: nextClips };
      });
      setSelectedCells([]);
      showToast('已删除选中帧格');
      return;
    }

    const delIds = new Set(selectedClipIds.length > 0 ? selectedClipIds : selectedClipId ? [selectedClipId] : []);
    if (delIds.size > 0) {
      commitProject((prev) => ({
        ...prev,
        clips: prev.clips.filter((c) => {
          if (!delIds.has(c.id)) return true;
          const obj = prev.objects.find((o) => o.id === c.object);
          return Boolean(obj?.locked);
        }),
      }));
      setSelectedClipIds([]);
      setSelectedClipId(null);
      showToast(`已删除 ${delIds.size} 个片段`);
      return;
    }

    if (selectedEventId) {
      commitProject((prev) => ({ ...prev, events: prev.events.filter((e) => e.id !== selectedEventId) }));
      setSelectedEventId(null);
      showToast('已删除事件标记');
    }
  }, [commitProject, selectedCells, selectedClipId, selectedClipIds, selectedEventId, showToast]);

  const handleSelectAllClips = useCallback(() => {
    const allIds = project.clips.map((c) => c.id);
    setSelectedClipIds(allIds);
    setSelectedClipId(allIds[0] ?? null);
    setSelectedCells([]);
    if (allIds.length > 0) showToast(`已全选 ${allIds.length} 个片段`);
  }, [project.clips, showToast]);

  // --- Keyframe Editing ---
  const handleUpsertPosKeyframe = useCallback(
    (
      objId: string,
      t: number,
      x: number,
      y: number,
      easing: EasingMode = 'linear',
      apexOffset?: number
    ) => {
      commitProject((prev) => {
        const track = prev.tracks[objId] ?? { pos: [] };
        const existingIdx = track.pos.findIndex((k) => Math.abs(k.t - t) < 0.02);
        const nextPos = [...track.pos];
        if (existingIdx >= 0) {
          nextPos[existingIdx] = {
            ...nextPos[existingIdx],
            t: round4(t),
            x: Math.round(x),
            y: Math.round(y),
            easing,
            ...(apexOffset !== undefined ? { apexOffset } : {}),
          };
        } else {
          nextPos.push({
            id: `pk_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            t: round4(t),
            x: Math.round(x),
            y: Math.round(y),
            easing,
            space: 'absolute',
            ...(apexOffset !== undefined ? { apexOffset } : {}),
          });
        }
        nextPos.sort((a, b) => a.t - b.t);
        return {
          ...prev,
          tracks: { ...prev.tracks, [objId]: { ...track, pos: nextPos } },
        };
      });
    },
    [commitProject]
  );

  const handleUpdatePosKeyframeByIndex = useCallback(
    (
      objId: string,
      index: number,
      patch: {
        t?: number;
        x?: number;
        y?: number;
        easing?: EasingMode;
        space?: PosSpace;
        approachDistance?: number;
      }
    ) => {
      commitProject((prev) => {
        const track = prev.tracks[objId];
        if (!track || !track.pos[index]) return prev;
        const nextPos = track.pos.map((k, i) => (i === index ? { ...k, ...patch } : k));
        nextPos.sort((a, b) => a.t - b.t);
        return {
          ...prev,
          tracks: { ...prev.tracks, [objId]: { ...track, pos: nextPos } },
        };
      });
    },
    [commitProject]
  );

  // --- Import Asset ---
  const handleImportAsset = useCallback(
    (asset: AssetDefinition, autoGuides: GuidePointsMap, mergeIntoAssetId?: string) => {
      commitProject((prev) => {
        if (mergeIntoAssetId && prev.assets[mergeIntoAssetId]) {
          const existing = prev.assets[mergeIntoAssetId];
          const mergedAsset: AssetDefinition = {
            ...existing,
            atlasDataUrl: existing.atlasDataUrl || asset.atlasDataUrl,
            actions: {
              ...existing.actions,
              ...asset.actions,
            },
          };
          return {
            ...prev,
            assets: { ...prev.assets, [mergeIntoAssetId]: mergedAsset },
            guides: {
              ...prev.guides,
              auto: {
                ...prev.guides.auto,
                [mergeIntoAssetId]: {
                  ...(prev.guides.auto[mergeIntoAssetId] ?? {}),
                  ...(autoGuides[asset.id] ?? {}),
                },
              },
            },
          };
        }
        return {
          ...prev,
          assets: { ...prev.assets, [asset.id]: asset },
          guides: { ...prev.guides, auto: { ...prev.guides.auto, ...autoGuides } },
        };
      });
      const actionCount = Object.keys(asset.actions).length;
      if (mergeIntoAssetId) {
        showToast(`已向现有角色追加 ${actionCount} 个动作`);
      } else {
        showToast(`已导入资产：${asset.name}（点击「+ 对象」即可在 0s 生成待机片段并上舞台）`);
      }
    },
    [commitProject, showToast]
  );

  const handleSaveAnimEditorToAssets = useCallback(
    (name: string, fps: number, cells: AnimEditorCell[]) => {
      const filled = cells.filter((c) => Boolean(c.dataUrl));
      if (filled.length === 0) return;
      const w = Math.max(...filled.map((c) => c.w || 64));
      const h = Math.max(...filled.map((c) => c.h || 64));
      const id = `slice_${Date.now().toString(36)}`;
      const asset = createSequenceAsset(
        id,
        name || '精灵表切片',
        'character',
        'idle',
        fps || 6,
        w,
        h,
        filled.map((c) => c.dataUrl!)
      );
      commitProject((prev) => ({
        ...prev,
        assets: { ...prev.assets, [id]: asset },
      }));
      showToast(`已将 ${filled.length} 帧切片存入资产库：${asset.name}`);
    },
    [commitProject, showToast]
  );

  const clipboardHint = useMemo(() => {
    if (!clipboard) return null;
    if (clipboard.kind === 'cells' && clipboard.cells) {
      return `${clipboard.cells.length}格(#${clipboard.cells[0].frame}${clipboard.cells.length > 1 ? '…' : ''})`;
    }
    if (clipboard.kind === 'clips' && clipboard.clips) {
      return `${clipboard.clips.length}片段`;
    }
    return null;
  }, [clipboard]);

  const animState: AnimEditorState = project.animEditor ?? createDefaultAnimEditorState();

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0d0f13] text-slate-200 select-none">
      {/* Adobe PR-style Top Header Bar — 4 buttons CENTERED! */}
      <header className="h-[44px] px-3.5 bg-[#161920] border-b border-white/[0.08] grid grid-cols-3 items-center gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-6 h-6 rounded bg-gradient-to-br from-sky-400 to-amber-400 flex items-center justify-center text-[#0b0e14] font-bold text-[11px] shrink-0">
            FF
          </div>
          <h1 className="text-[13px] font-semibold tracking-tight text-white truncate">
            FFRS 2D 战斗演出工坊
          </h1>
        </div>

        {/* Centered 4 Header Buttons */}
        <div className="flex items-center justify-center gap-1.5 shrink-0">
          <button
            onClick={() => {
              setHubMode('create');
              setHubOpen(true);
            }}
            className="px-2.5 py-1.5 rounded bg-[#232834] hover:bg-[#2d3444] text-slate-100 text-[11px] font-medium flex items-center gap-1.5"
            title="新建工程"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-sky-400" />
            新建
          </button>
          <button
            onClick={() => {
              setHubMode('hub');
              setHubOpen(true);
            }}
            className="px-2.5 py-1.5 rounded bg-[#232834] hover:bg-[#2d3444] text-slate-100 text-[11px] font-medium flex items-center gap-1.5"
            title="打开工程"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
            打开
          </button>
          <button
            onClick={handleSaveProject}
            className="px-2.5 py-1.5 rounded bg-[#232834] hover:bg-[#2d3444] text-slate-100 text-[11px] font-medium flex items-center gap-1.5"
            title="保存当前工程进度 (Ctrl+S)"
          >
            <Save className="w-3.5 h-3.5 text-emerald-400" />
            保存
          </button>
          <button
            onClick={() => setExportOpen(true)}
            className="px-3 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-[#071018] text-[11px] font-semibold flex items-center gap-1.5"
            title="导出 performance.json、ffrs.skill_performance v1、视频与工程包"
          >
            <Download className="w-3.5 h-3.5" />
            导出演出
          </button>
        </div>

        <div className="flex items-center justify-end min-w-0">
          {hasLoadedProject && (
            <span className="text-[11px] text-slate-400 truncate max-w-[240px]">
              {project.name}
              {dirty ? ' *' : ''}
            </span>
          )}
        </div>
      </header>

      {/* Main Middle Row */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <LeftPanel
          key={activeProjectId ?? 'initial'}
          project={project}
          width={leftWidth}
          selectedObjectId={selectedObjectId}
          selectedFxId={selectedFxId}
          onSelectObject={(id) => handleSelectObjectAndLockCell(id)}
          onSelectFx={(id) => {
            setSelectedFxId(id);
            if (id) {
              setSelectedObjectId(null);
              setSelectedEventId(null);
            }
          }}
          onAddClipFromAsset={(assetId, actionName) => handleAddClipFromAsset(assetId, actionName)}
          onAddFxFromAsset={(assetId, actionName, asProj) =>
            handleAddFxFromAsset(assetId, actionName, asProj)
          }
          onToggleObjectVisible={(id) =>
            commitProject((prev) => ({
              ...prev,
              objects: prev.objects.map((o) => (o.id === id ? { ...o, visible: !o.visible } : o)),
            }))
          }
          onToggleObjectFlip={(id) =>
            commitProject((prev) => ({
              ...prev,
              objects: prev.objects.map((o) => (o.id === id ? { ...o, flipY: !o.flipY } : o)),
            }))
          }
          onDeleteObject={handleDeleteObject}
          onDeleteFx={(id) => {
            commitProject((prev) => ({ ...prev, fx: prev.fx.filter((f) => f.id !== id) }));
            if (selectedFxId === id) setSelectedFxId(null);
            showToast('已删除特效');
          }}
          onDeleteAsset={handleDeleteAsset}
          onDeleteAction={handleDeleteAction}
          onAddObjectFromAsset={(assetId, kind) => handleAddObjectFromAsset(assetId, kind)}
          onOpenImportModal={(targetAsset) => {
            setImportTargetAsset(targetAsset ?? null);
            setImportOpen(true);
          }}
          onOpenPixelViewer={(title, frames, index) =>
            setPixelViewer({ open: true, title, frames, index })
          }
        />

        {/* Left Splitter */}
        <div
          onPointerDown={(e) => {
            e.preventDefault();
            setResizing('left');
          }}
          title="拖动调整资产区宽度"
          className="w-[4px] shrink-0 bg-[#0b0d11] hover:bg-sky-500/60 active:bg-sky-400 cursor-col-resize transition-colors border-x border-white/[0.04]"
        />

        {/* Center Switchable Area: 舞台 1280×720  <->  动画编辑 */}
        {activeView === 'stage' ? (
          <StageCanvas
            project={project}
            frame={frame}
            imageCache={imageCacheRef.current}
            selectedObjectId={selectedObjectId}
            selectedFxId={selectedFxId}
            activeView={activeView}
            onChangeView={setActiveView}
            onSelectObject={handleSelectObjectAndLockCell}
            onSelectFx={(id) => {
              setSelectedFxId(id);
              if (id) {
                setSelectedObjectId(null);
                setSelectedEventId(null);
              }
            }}
            onMoveObject={(objId, pos, commit) => {
              updateProjectWithCommit((prev) => {
                const track = prev.tracks[objId] ?? { pos: [] };
                const idx = track.pos.findIndex((k) => Math.abs(k.t - currentTime) < 0.04);
                const nextPos = [...track.pos];
                if (idx >= 0) {
                  nextPos[idx] = { ...nextPos[idx], x: Math.round(pos.x), y: Math.round(pos.y) };
                } else {
                  nextPos.push({
                    id: `pk_${Date.now()}`,
                    t: round4(currentTime),
                    x: Math.round(pos.x),
                    y: Math.round(pos.y),
                    easing: 'linear',
                    space: 'absolute',
                  });
                }
                nextPos.sort((a, b) => a.t - b.t);
                return {
                  ...prev,
                  tracks: { ...prev.tracks, [objId]: { ...track, pos: nextPos } },
                };
              }, commit);
            }}
            onScaleObject={(objId, scale, commit) => {
              updateProjectWithCommit(
                (prev) => ({
                  ...prev,
                  objects: prev.objects.map((o) => (o.id === objId ? { ...o, scale } : o)),
                }),
                commit
              );
            }}
            onRotateObject={(objId, rotationDeg, commit) => {
              updateProjectWithCommit(
                (prev) => ({
                  ...prev,
                  objects: prev.objects.map((o) => (o.id === objId ? { ...o, rotationDeg } : o)),
                }),
                commit
              );
            }}
            onDeleteSelectedObject={() => {
              if (selectedObjectId) handleDeleteObject(selectedObjectId);
            }}
            onMoveFx={(fxId, pos, commit) => {
              updateProjectWithCommit(
                (prev) => ({
                  ...prev,
                  fx: prev.fx.map((f) =>
                    f.id === fxId ? { ...f, position: { x: Math.round(pos.x), y: Math.round(pos.y) } } : f
                  ),
                }),
                commit
              );
            }}
            onMoveTrajectoryPoint={(fxId, key, pos, commit) => {
              updateProjectWithCommit(
                (prev) => ({
                  ...prev,
                  fx: prev.fx.map((f) =>
                    f.id === fxId && f.trajectory
                      ? { ...f, trajectory: { ...f.trajectory, [key]: pos } }
                      : f
                  ),
                }),
                commit
              );
            }}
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
            onDropAssetToStage={(assetId, kind, pos) => handleAddObjectFromAsset(assetId, kind, pos)}
            onRejectActionDrop={() => showToast('动作/片段不能直接拖入舞台，请拖到下方进度条', 'error')}
          />
        ) : (
          <AnimationEditorPanel
            state={animState}
            activeView={activeView}
            onChangeView={setActiveView}
            onChangeState={(nextAnim) =>
              setProject((prev) => ({ ...prev, animEditor: nextAnim, updatedAt: new Date().toISOString() }))
            }
            onSaveToAssets={handleSaveAnimEditorToAssets}
            onToast={showToast}
          />
        )}

        {/* Right Splitter */}
        <div
          onPointerDown={(e) => {
            e.preventDefault();
            setResizing('right');
          }}
          title="拖动调整属性区宽度"
          className="w-[4px] shrink-0 bg-[#0b0d11] hover:bg-sky-500/60 active:bg-sky-400 cursor-col-resize transition-colors border-x border-white/[0.04]"
        />

        <InspectorPanel
          project={project}
          frame={frame}
          width={rightWidth}
          currentTime={currentTime}
          selectedObjectId={selectedObjectId}
          selectedFxId={selectedFxId}
          selectedClipId={selectedClipId}
          selectedEventId={selectedEventId}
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
          onUpdatePosKeyframeByIndex={handleUpdatePosKeyframeByIndex}
          onDeletePosKeyframe={(objId, idx) =>
            commitProject((prev) => {
              const track = prev.tracks[objId];
              if (!track) return prev;
              return {
                ...prev,
                tracks: {
                  ...prev.tracks,
                  [objId]: { ...track, pos: track.pos.filter((_, i) => i !== idx) },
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
            setSelectedClipIds((ids) => ids.filter((x) => x !== clipId));
            setSelectedCells((cs) => cs.filter((x) => x.clipId !== clipId));
          }}
          onUpdateClipCellDuration={handleUpdateClipCellDuration}
          onDuplicateClipCell={handleDuplicateClipCell}
          onDeleteClipCell={handleDeleteClipCell}
          onRecalcClipCellsToFps={handleRecalcClipCellsToFps}
          onUpdateSkill={(patch: Partial<SkillConfig>) =>
            commitProject((prev) => ({
              ...prev,
              skill: prev.skill ? { ...prev.skill, ...patch } : undefined,
            }))
          }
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
          onJumpToTime={(t, objId) => {
            setIsPlaying(false);
            setCurrentTime(clamp(round4(t), 0, project.stage.duration));
            if (objId) setSelectedObjectId(objId);
          }}
        />
      </div>

      {/* Horizontal Splitter */}
      <div
        onPointerDown={(e) => {
          e.preventDefault();
          setResizing('timeline');
        }}
        title="拖动调整舞台与进度条区高度"
        className="h-[5px] shrink-0 bg-[#0b0d11] hover:bg-sky-500/60 active:bg-sky-400 cursor-row-resize transition-colors border-y border-white/[0.06]"
      />

      {/* Bottom Timeline Panel */}
      <TimelinePanel
        project={project}
        frame={frame}
        height={timelineHeight}
        currentTime={currentTime}
        isPlaying={isPlaying}
        snapEnabled={snapEnabled}
        loopRange={selectionLoopRange}
        selectedObjectId={selectedObjectId}
        selectedFxId={selectedFxId}
        selectedClipId={selectedClipId}
        selectedClipIds={selectedClipIds}
        selectedCells={selectedCells}
        selectedEventId={selectedEventId}
        canUndo={historyPast.length > 0}
        onSeek={(t) => {
          setIsPlaying(false);
          setCurrentTime(clamp(t, 0, project.stage.duration));
        }}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onStepFrame={(delta) => {
          setIsPlaying(false);
          setCurrentTime((t) =>
            clamp(round4(t + delta / (project.stage.fps || 30)), 0, project.stage.duration)
          );
        }}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        onChangePreviewFps={(fps) => {
          commitProject((prev) => ({ ...prev, stage: { ...prev.stage, fps } }));
          showToast(`预览采样帧率已设为 ${fps}fps（已有格子 duration_s 未改变）`);
        }}
        onSelectObject={(id) => handleSelectObjectAndLockCell(id)}
        onToggleObjectVisible={(id) =>
          commitProject((prev) => ({
            ...prev,
            objects: prev.objects.map((o) => (o.id === id ? { ...o, visible: !o.visible } : o)),
          }))
        }
        onToggleObjectLock={(id) =>
          commitProject((prev) => ({
            ...prev,
            objects: prev.objects.map((o) => (o.id === id ? { ...o, locked: !o.locked } : o)),
          }))
        }
        onDeleteObject={handleDeleteObject}
        onSelectFx={(id) => {
          setSelectedFxId(id);
          if (id) {
            setSelectedObjectId(null);
            setSelectedEventId(null);
          }
        }}
        onSelectClip={(clipId, objId) => {
          setSelectedClipId(clipId);
          setSelectedFxId(null);
          setSelectedEventId(null);
          if (objId) setSelectedObjectId(objId);
        }}
        onSetSelectedClipIds={setSelectedClipIds}
        onSetSelectedCells={setSelectedCells}
        onSelectEvent={(evId) => {
          setSelectedEventId(evId);
          setSelectedFxId(null);
        }}
        onMoveClip={(clipId, newT0, newT1, commit) => {
          updateProjectWithCommit(
            (prev) => ({
              ...prev,
              clips: prev.clips.map((c) => (c.id === clipId ? { ...c, t0: newT0, t1: newT1 } : c)),
            }),
            commit
          );
        }}
        onMoveFxTiming={(fxId, newT0, newT1, commit) => {
          updateProjectWithCommit(
            (prev) => ({
              ...prev,
              fx: prev.fx.map((f) => (f.id === fxId ? { ...f, t0: newT0, t1: newT1 } : f)),
            }),
            commit
          );
        }}
        onMovePosKeyframe={(objId, keyIndex, newT, commit) => {
          updateProjectWithCommit((prev) => {
            const track = prev.tracks[objId];
            if (!track || !track.pos[keyIndex]) return prev;
            const nextPos = track.pos.map((k, i) => (i === keyIndex ? { ...k, t: newT } : k));
            if (commit) nextPos.sort((a, b) => a.t - b.t);
            return { ...prev, tracks: { ...prev.tracks, [objId]: { ...track, pos: nextPos } } };
          }, commit);
        }}
        onAddEventAtCurrent={() => {
          const ev: TimelineEvent = {
            id: `ev_${Date.now()}`,
            t: round4(snapEnabled ? snapTimeToFrame(currentTime, project.stage.fps || 30) : currentTime),
            type: 'hit',
            duration: 0.12,
            intensity: 8,
            space: 'target',
            note: '事件',
          };
          commitProject((prev) => ({ ...prev, events: [...prev.events, ev] }));
          setSelectedEventId(ev.id);
          showToast(`已在 ${ev.t.toFixed(2)}s 添加事件标记`);
        }}
        onCopySelection={handleCopySelection}
        onPasteSelection={handlePasteSelection}
        onDeleteSelection={handleDeleteSelection}
        onSelectAllClips={handleSelectAllClips}
        onUndo={handleUndo}
        onDropActionToTimeline={handleDropActionToTimeline}
        clipboardHint={clipboardHint}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-[284px] left-1/2 -translate-x-1/2 px-3.5 py-2 rounded-md text-[11px] font-medium shadow-xl border z-50 pointer-events-none ${
            toast.tone === 'error'
              ? 'bg-rose-950/95 border-rose-500/50 text-rose-100'
              : 'bg-[#1c212c]/95 border-sky-400/40 text-slate-100'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* PR-Style Start / Project Hub Modal */}
      <ProjectHubModal
        open={hubOpen}
        allowClose={hasLoadedProject}
        initialMode={hubMode}
        recentProjects={recentProjects}
        onClose={() => setHubOpen(false)}
        onCreateProject={handleCreateProject}
        onOpenRecent={handleOpenRecent}
        onDeleteRecent={handleDeleteRecent}
        onOpenProjectFile={handleOpenProjectFile}
        onOpenDemo={handleOpenDemo}
      />

      {/* Pixel Frame Viewer Modal */}
      <PixelViewerModal
        open={pixelViewer.open}
        title={pixelViewer.title}
        frames={pixelViewer.frames}
        index={pixelViewer.index}
        onChangeIndex={(nextIndex) => setPixelViewer((prev) => ({ ...prev, index: nextIndex }))}
        onClose={() => setPixelViewer((prev) => ({ ...prev, open: false }))}
      />

      {/* Import Modal */}
      <ImportModal
        open={importOpen}
        onClose={() => {
          setImportOpen(false);
          setImportTargetAsset(null);
        }}
        targetAssetId={importTargetAsset?.id ?? null}
        targetAssetName={importTargetAsset?.name ?? null}
        onImportAsset={handleImportAsset}
        onImportBackground={(filename, dataUrl) => {
          commitProject((prev) => ({
            ...prev,
            stage: { ...prev.stage, background: filename, backgroundDataUrl: dataUrl },
          }));
          showToast(`已导入背景：${filename}`);
        }}
        onImportGuides={(guides) => {
          commitProject((prev) => ({
            ...prev,
            guides: { ...prev.guides, auto: { ...prev.guides.auto, ...guides } },
          }));
          showToast('已导入辅助坐标 JSON');
        }}
        onImportProject={handleOpenProjectFile}
      />

      {/* Export Modal */}
      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        project={project}
        imageCache={imageCacheRef.current}
      />
    </div>
  );
}
