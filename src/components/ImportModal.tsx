import React, { useEffect, useState } from 'react';
import { FolderOpen, Upload, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { AssetDefinition, GuidePointsMap, WorkshopProject } from '../types/project';
import {
  type DurationUnitOption,
  createSequenceAsset,
  parseAssetAtlasJson,
  parseGuidePointsJson,
  validateImportedProject,
} from '../core/importer';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  /** When set, newly imported actions merge directly into this existing character/monster asset */
  targetAssetId?: string | null;
  targetAssetName?: string | null;
  onImportAsset: (asset: AssetDefinition, autoGuides: GuidePointsMap, mergeIntoAssetId?: string) => void;
  onImportBackground: (filename: string, dataUrl: string) => void;
  onImportGuides: (guides: GuidePointsMap) => void;
  onImportProject: (project: WorkshopProject) => void;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(file, 'utf-8');
  });
}

function getImageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({ width: 1280, height: 320 });
    img.src = dataUrl;
  });
}

function dedupeWarnings(warnings: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of warnings) {
    const trimmed = w.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= 4) break;
  }
  return out;
}

function formatUnitLabel(unit?: string): string {
  if (unit === 'ms') return '毫秒';
  if (unit === 'seconds') return '秒';
  if (unit === 'fps_fallback') return '按默认帧率';
  return '兼容帧率';
}

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  onClose,
  targetAssetId,
  targetAssetName,
  onImportAsset,
  onImportBackground,
  onImportGuides,
  onImportProject,
}) => {
  const [mode, setMode] = useState<'atlas' | 'sequence' | 'bg' | 'guides' | 'project'>('atlas');
  const [assetId, setAssetId] = useState('unit_custom');
  const [assetName, setAssetName] = useState('导入素材');
  const [category, setCategory] = useState<AssetDefinition['category']>('character');
  const [actionName, setActionName] = useState('action1');
  const [fps, setFps] = useState(30);
  const [durationUnit, setDurationUnit] = useState<DurationUnitOption>('auto');
  const [atlasPng, setAtlasPng] = useState<File | null>(null);
  const [atlasJson, setAtlasJson] = useState<File | null>(null);
  const [seqFiles, setSeqFiles] = useState<File[]>([]);
  const [seqJson, setSeqJson] = useState<File | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    type: 'ok' | 'err';
    title: string;
    details?: string[];
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setStatusMsg(null);
    if (targetAssetId) {
      setAssetId(targetAssetId);
      setAssetName(targetAssetName || targetAssetId);
      setMode('sequence');
    }
  }, [open, targetAssetId, targetAssetName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleAtlasSubmit = async () => {
    if (!atlasPng) {
      setStatusMsg({ type: 'err', title: '请选择图集图片' });
      return;
    }
    try {
      const dataUrl = await readAsDataUrl(atlasPng);
      const dims = await getImageSize(dataUrl);
      let rawJson: unknown = { fps, cellWidth: 320, cellHeight: 320 };
      if (atlasJson) {
        const text = await readAsText(atlasJson);
        rawJson = JSON.parse(text);
      }
      const id = assetId.trim() || atlasPng.name.replace(/\.[^.]+$/, '');
      const parsed = parseAssetAtlasJson(rawJson, id, dims.width, dims.height, durationUnit);
      const asset: AssetDefinition = {
        id,
        name: assetName.trim() || id,
        category,
        sourceType: 'imported',
        sourceLabel: '本地导入',
        atlasPath: `assets/${atlasPng.name}`,
        jsonPath: atlasJson ? `assets/${atlasJson.name}` : `assets/${id}.json`,
        atlasDataUrl: dataUrl,
        atlasWidth: dims.width,
        atlasHeight: dims.height,
        actions: parsed.actions,
      };
      onImportAsset(asset, parsed.autoGuides, targetAssetId || undefined);
      setStatusMsg({
        type: 'ok',
        title: `已导入「${asset.name}」（${Object.keys(parsed.actions).length} 个动作，${formatUnitLabel(parsed.detectedUnit)}）`,
        details: dedupeWarnings(parsed.warnings),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg({ type: 'err', title: '导入失败', details: [msg.slice(0, 240)] });
    }
  };

  const handleSequenceSubmit = async () => {
    if (seqFiles.length === 0) {
      setStatusMsg({ type: 'err', title: '请选择至少一张序列帧图片' });
      return;
    }
    try {
      const sorted = [...seqFiles].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }));
      const urls: string[] = [];
      for (const f of sorted) {
        urls.push(await readAsDataUrl(f));
      }
      const dims = await getImageSize(urls[0]);
      const id = assetId.trim() || 'seq_custom';
      const safeAction = actionName.trim() || 'default';

      let cellDurationsS: number[] | undefined;
      let anchor: { x: number; y: number } | undefined;
      let unit: AssetDefinition['actions'][string]['importedDurationUnit'] = 'fps_fallback';
      let warnings: string[] = [];
      let autoGuides: GuidePointsMap = {};

      if (seqJson) {
        const rawJson = JSON.parse(await readAsText(seqJson));
        const parsed = parseAssetAtlasJson(rawJson, id, dims.width, dims.height, durationUnit);
        const matched =
          parsed.actions[safeAction] || Object.values(parsed.actions)[0];
        if (matched) {
          cellDurationsS = matched.cells?.map((c) => c.duration_s) ?? matched.frames.map((f) => f.duration_s ?? 1 / Math.max(1, fps));
          anchor = matched.anchor;
          unit = parsed.detectedUnit ?? 'seconds';
        }
        warnings = dedupeWarnings(parsed.warnings);
        autoGuides = parsed.autoGuides;
      }

      const asset = createSequenceAsset(
        id,
        assetName.trim() || id,
        category,
        safeAction,
        fps,
        dims.width,
        dims.height,
        urls,
        anchor,
        cellDurationsS,
        unit
      );
      onImportAsset(asset, autoGuides, targetAssetId || undefined);
      setStatusMsg({
        type: 'ok',
        title: targetAssetId
          ? `已添加动作「${safeAction}」（${urls.length} 帧${seqJson ? `，${formatUnitLabel(unit)}` : ''}）`
          : `已导入「${asset.name}」（${urls.length} 帧${seqJson ? `，${formatUnitLabel(unit)}` : ''}）`,
        details: warnings.length ? warnings : undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg({ type: 'err', title: '导入失败', details: [msg.slice(0, 240)] });
    }
  };

  const handleSingleFile = async (file: File | null, target: 'bg' | 'guides' | 'project') => {
    if (!file) return;
    try {
      if (target === 'bg') {
        const url = await readAsDataUrl(file);
        onImportBackground(`assets/${file.name}`, url);
        setStatusMsg({ type: 'ok', title: `已更换背景：${file.name}` });
      } else if (target === 'guides') {
        const raw = JSON.parse(await readAsText(file));
        const parsed = parseGuidePointsJson(raw);
        onImportGuides(parsed);
        setStatusMsg({ type: 'ok', title: `已导入锚点：${file.name}` });
      } else {
        const raw = JSON.parse(await readAsText(file));
        const res = validateImportedProject(raw);
        if (res.error || !res.project) {
          setStatusMsg({ type: 'err', title: res.error || '工程文件解析失败' });
          return;
        }
        onImportProject(res.project);
        onClose();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg({ type: 'err', title: '读取文件失败', details: [msg.slice(0, 240)] });
    }
  };

  const showUnitSelect = mode === 'atlas' || (mode === 'sequence' && Boolean(seqJson));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="导入素材与工程"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl max-h-[82vh] flex flex-col bg-[#181c24] border border-[#2c3340] rounded-lg shadow-2xl overflow-hidden text-slate-200">
        {/* Pinned Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#262c38] shrink-0">
          <div className="flex items-center gap-2 font-medium text-sm truncate">
            <FolderOpen className="w-4 h-4 text-blue-400 shrink-0" />
            <span className="truncate">
              {targetAssetId ? `添加动作 · ${targetAssetName || targetAssetId}` : '导入素材 / 工程'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#262c38] text-slate-400 hover:text-white shrink-0"
            aria-label="关闭导入窗口"
            title="关闭 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-[#262c38] px-3 pt-2 gap-1 text-xs overflow-x-auto shrink-0">
          {(
            [
              ['atlas', '图集 PNG+JSON'],
              ['sequence', '序列帧 PNG+JSON'],
              ['bg', '背景图'],
              ['guides', '锚点 JSON'],
              ['project', '打开工程'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setMode(k);
                setStatusMsg(null);
              }}
              className={`px-3 py-1.5 rounded-t whitespace-nowrap border-b-2 transition-colors ${
                mode === k
                  ? 'border-blue-500 text-white bg-[#202632]'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs">
          {(mode === 'atlas' || mode === 'sequence') && (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-slate-400">素材 ID</span>
                <input
                  type="text"
                  value={assetId}
                  onChange={(e) => setAssetId(e.target.value)}
                  placeholder="如 unit0010"
                  className="w-full bg-[#101319] border border-[#2b3240] rounded px-2.5 py-1.5 font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">名称</span>
                <input
                  type="text"
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  className="w-full bg-[#101319] border border-[#2b3240] rounded px-2.5 py-1.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">分类</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AssetDefinition['category'])}
                  className="w-full bg-[#101319] border border-[#2b3240] rounded px-2.5 py-1.5"
                >
                  <option value="character">角色</option>
                  <option value="monster">怪物</option>
                  <option value="fx">特效</option>
                  <option value="weapon">武器</option>
                  <option value="hit">命中</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">默认帧率 (FPS)</span>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value) || 30)}
                  className="w-full bg-[#101319] border border-[#2b3240] rounded px-2.5 py-1.5 font-mono-num"
                />
              </label>
            </div>
          )}

          {mode === 'atlas' && (
            <div className="space-y-2.5">
              <label className="block p-3 border border-dashed border-[#343d4e] rounded bg-[#12161d] cursor-pointer hover:border-blue-500/60">
                <div className="flex items-center gap-2 text-slate-200 truncate">
                  <Upload className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="truncate">{atlasPng ? atlasPng.name : '选择图集 PNG（必填）'}</span>
                </div>
                <input
                  type="file"
                  accept="image/png,image/webp"
                  onChange={(e) => setAtlasPng(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>
              <label className="block p-3 border border-dashed border-[#343d4e] rounded bg-[#12161d] cursor-pointer hover:border-blue-500/60">
                <div className="flex items-center gap-2 text-slate-200 truncate">
                  <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="truncate">{atlasJson ? atlasJson.name : '选择 JSON（可选）'}</span>
                </div>
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => setAtlasJson(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {mode === 'sequence' && (
            <div className="space-y-2.5">
              <label className="space-y-1 block">
                <span className="text-slate-400">动作名称</span>
                <input
                  type="text"
                  value={actionName}
                  onChange={(e) => setActionName(e.target.value)}
                  className="w-full bg-[#101319] border border-[#2b3240] rounded px-2.5 py-1.5 font-mono-num"
                />
              </label>
              <label className="block p-3 border border-dashed border-[#343d4e] rounded bg-[#12161d] cursor-pointer hover:border-blue-500/60">
                <div className="flex items-center gap-2 text-slate-200 truncate">
                  <Upload className="w-4 h-4 text-blue-400 shrink-0" />
                  <span className="truncate">
                    {seqFiles.length > 0 ? `已选 ${seqFiles.length} 张图片` : '多选序列帧 PNG（必填）'}
                  </span>
                </div>
                <input
                  type="file"
                  multiple
                  accept="image/png,image/webp"
                  onChange={(e) => setSeqFiles(Array.from(e.target.files ?? []))}
                  className="hidden"
                />
              </label>
              <label className="block p-3 border border-dashed border-[#343d4e] rounded bg-[#12161d] cursor-pointer hover:border-blue-500/60">
                <div className="flex items-center gap-2 text-slate-200 truncate">
                  <Upload className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="truncate">{seqJson ? seqJson.name : '选择 JSON（可选，读取帧时长/锚点）'}</span>
                </div>
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => setSeqJson(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {showUnitSelect && (
            <label className="space-y-1 block">
              <span className="text-slate-400">JSON 时长单位</span>
              <select
                value={durationUnit}
                onChange={(e) => setDurationUnit(e.target.value as DurationUnitOption)}
                aria-label="JSON 帧时长单位"
                data-testid="import-duration-unit"
                className="w-full bg-[#101319] border border-[#2b3240] rounded px-2.5 py-1.5"
              >
                <option value="auto">自动识别</option>
                <option value="ms">毫秒</option>
                <option value="seconds">秒</option>
                <option value="fps_fallback">按默认帧率</option>
              </select>
            </label>
          )}

          {mode === 'atlas' && (
            <button
              type="button"
              onClick={handleAtlasSubmit}
              className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium"
            >
              导入
            </button>
          )}

          {mode === 'sequence' && (
            <button
              type="button"
              onClick={handleSequenceSubmit}
              className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium"
            >
              导入
            </button>
          )}

          {mode === 'bg' && (
            <label className="block p-6 border border-dashed border-[#343d4e] rounded bg-[#12161d] text-center cursor-pointer hover:border-blue-500/60">
              <Upload className="w-6 h-6 mx-auto mb-2 text-blue-400" />
              <div className="text-slate-200">选择舞台背景图（建议 1280×720）</div>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleSingleFile(e.target.files?.[0] ?? null, 'bg')}
                className="hidden"
              />
            </label>
          )}

          {mode === 'guides' && (
            <label className="block p-6 border border-dashed border-[#343d4e] rounded bg-[#12161d] text-center cursor-pointer hover:border-blue-500/60">
              <Upload className="w-6 h-6 mx-auto mb-2 text-cyan-400" />
              <div className="text-slate-200">选择锚点 JSON 文件</div>
              <input
                type="file"
                accept="application/json,.json"
                onChange={(e) => handleSingleFile(e.target.files?.[0] ?? null, 'guides')}
                className="hidden"
              />
            </label>
          )}

          {mode === 'project' && (
            <label className="block p-6 border border-dashed border-[#343d4e] rounded bg-[#12161d] text-center cursor-pointer hover:border-blue-500/60">
              <FolderOpen className="w-6 h-6 mx-auto mb-2 text-emerald-400" />
              <div className="text-slate-200">选择工程文件 (.json)</div>
              <input
                type="file"
                accept="application/json,.json"
                onChange={(e) => handleSingleFile(e.target.files?.[0] ?? null, 'project')}
                className="hidden"
              />
            </label>
          )}

          {statusMsg && (
            <div
              className={`flex items-start gap-2 p-2.5 rounded text-xs border max-h-28 overflow-y-auto ${
                statusMsg.type === 'ok'
                  ? 'bg-emerald-950/50 border-emerald-500/30 text-emerald-200'
                  : 'bg-red-950/50 border-red-500/30 text-red-200'
              }`}
            >
              {statusMsg.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 space-y-1 break-words">
                <div>{statusMsg.title}</div>
                {statusMsg.details && statusMsg.details.length > 0 && (
                  <ul className="space-y-0.5 text-[11px] opacity-90">
                    {statusMsg.details.map((line, i) => (
                      <li key={i}>• {line}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
