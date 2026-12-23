import React, { useState } from 'react';
import { FolderOpen, Upload, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import type { AssetDefinition, GuidePointsMap, WorkshopProject } from '../types/project';
import {
  createSequenceAsset,
  parseAssetAtlasJson,
  parseGuidePointsJson,
  validateImportedProject,
} from '../core/importer';

interface ImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportAsset: (asset: AssetDefinition, autoGuides: GuidePointsMap) => void;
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

export const ImportModal: React.FC<ImportModalProps> = ({
  open,
  onClose,
  onImportAsset,
  onImportBackground,
  onImportGuides,
  onImportProject,
}) => {
  const [mode, setMode] = useState<'atlas' | 'sequence' | 'bg' | 'guides' | 'project'>('atlas');
  const [assetId, setAssetId] = useState('unit_custom');
  const [assetName, setAssetName] = useState('原版导入素材');
  const [category, setCategory] = useState<AssetDefinition['category']>('character');
  const [actionName, setActionName] = useState('action1');
  const [fps, setFps] = useState(30);
  const [atlasPng, setAtlasPng] = useState<File | null>(null);
  const [atlasJson, setAtlasJson] = useState<File | null>(null);
  const [seqFiles, setSeqFiles] = useState<File[]>([]);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!open) return null;

  const handleAtlasSubmit = async () => {
    if (!atlasPng) {
      setStatusMsg({ type: 'err', text: '请选择动作图集 PNG 文件' });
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
      const parsed = parseAssetAtlasJson(rawJson, id, dims.width, dims.height);
      const asset: AssetDefinition = {
        id,
        name: assetName.trim() || id,
        category,
        sourceType: 'imported',
        sourceLabel: '本地原版导入',
        atlasPath: `assets/${atlasPng.name}`,
        jsonPath: atlasJson ? `assets/${atlasJson.name}` : `assets/${id}.json`,
        atlasDataUrl: dataUrl,
        atlasWidth: dims.width,
        atlasHeight: dims.height,
        actions: parsed.actions,
      };
      onImportAsset(asset, parsed.autoGuides);
      setStatusMsg({
        type: 'ok',
        text: `已导入「${asset.name}」（${Object.keys(parsed.actions).length} 个动作）。${
          parsed.warnings.length ? `提示：${parsed.warnings[0]}` : ''
        }`,
      });
    } catch (err) {
      setStatusMsg({ type: 'err', text: `导入失败：${String(err)}` });
    }
  };

  const handleSequenceSubmit = async () => {
    if (seqFiles.length === 0) {
      setStatusMsg({ type: 'err', text: '请选择至少一张序列帧 PNG' });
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
      const asset = createSequenceAsset(
        id,
        assetName.trim() || id,
        category,
        actionName.trim() || 'default',
        fps,
        dims.width,
        dims.height,
        urls
      );
      onImportAsset(asset, {});
      setStatusMsg({ type: 'ok', text: `已导入序列帧「${asset.name}」（共 ${urls.length} 帧）` });
    } catch (err) {
      setStatusMsg({ type: 'err', text: `序列帧导入失败：${String(err)}` });
    }
  };

  const handleSingleFile = async (file: File | null, target: 'bg' | 'guides' | 'project') => {
    if (!file) return;
    try {
      if (target === 'bg') {
        const url = await readAsDataUrl(file);
        onImportBackground(`assets/${file.name}`, url);
        setStatusMsg({ type: 'ok', text: `已更换舞台背景：${file.name}` });
      } else if (target === 'guides') {
        const raw = JSON.parse(await readAsText(file));
        const parsed = parseGuidePointsJson(raw);
        onImportGuides(parsed);
        setStatusMsg({ type: 'ok', text: `已导入自动锚点数据：${file.name}（不会覆盖手工补点）` });
      } else {
        const raw = JSON.parse(await readAsText(file));
        const res = validateImportedProject(raw);
        if (res.error || !res.project) {
          setStatusMsg({ type: 'err', text: res.error || '工程文件解析失败' });
          return;
        }
        onImportProject(res.project);
        setStatusMsg({ type: 'ok', text: `已打开工程：${res.project.name}` });
        onClose();
      }
    } catch (err) {
      setStatusMsg({ type: 'err', text: `读取文件失败：${String(err)}` });
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="导入素材与工程">
      <div className="w-full max-w-xl bg-[#181c24] border border-[#2c3340] rounded-lg shadow-2xl overflow-hidden text-slate-200">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#262c38]">
          <div className="flex items-center gap-2 font-medium text-sm">
            <FolderOpen className="w-4 h-4 text-blue-400" />
            <span>导入本地原版素材 / 工程文件</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#262c38] text-slate-400 hover:text-white"
            aria-label="关闭导入窗口"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-[#262c38] px-3 pt-2 gap-1 text-xs overflow-x-auto">
          {(
            [
              ['atlas', '图集 PNG+JSON'],
              ['sequence', '序列帧 PNG'],
              ['bg', '舞台背景图'],
              ['guides', 'guide_points.json'],
              ['project', '重新打开工程'],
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

        <div className="p-4 space-y-3 text-xs">
          {(mode === 'atlas' || mode === 'sequence') && (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-slate-400">资产 ID (如 unit0010)</span>
                <input
                  type="text"
                  value={assetId}
                  onChange={(e) => setAssetId(e.target.value)}
                  className="w-full bg-[#101319] border border-[#2b3240] rounded px-2.5 py-1.5 font-mono-num"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">显示名称</span>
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
                  <option value="character">角色 (character)</option>
                  <option value="monster">怪物 (monster)</option>
                  <option value="fx">特效/投射物 (fx)</option>
                  <option value="weapon">武器图层 (weapon)</option>
                  <option value="hit">命中火花 (hit)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">默认原版 FPS</span>
                <input
                  type="number"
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
                <div className="flex items-center gap-2 text-slate-200">
                  <Upload className="w-4 h-4 text-blue-400" />
                  <span>{atlasPng ? atlasPng.name : '选择动作图集 PNG（必填）'}</span>
                </div>
                <input
                  type="file"
                  accept="image/png,image/webp"
                  onChange={(e) => setAtlasPng(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>
              <label className="block p-3 border border-dashed border-[#343d4e] rounded bg-[#12161d] cursor-pointer hover:border-blue-500/60">
                <div className="flex items-center gap-2 text-slate-200">
                  <Upload className="w-4 h-4 text-slate-400" />
                  <span>{atlasJson ? atlasJson.name : '选择动作描述 JSON（可选，自动读取帧表/锚点/fps）'}</span>
                </div>
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => setAtlasJson(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={handleAtlasSubmit}
                className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium"
              >
                导入图集到素材库
              </button>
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
                <div className="flex items-center gap-2 text-slate-200">
                  <Upload className="w-4 h-4 text-blue-400" />
                  <span>
                    {seqFiles.length > 0 ? `已选 ${seqFiles.length} 张 PNG 帧` : '多选序列帧 PNG（按文件名排序）'}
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
              <button
                type="button"
                onClick={handleSequenceSubmit}
                className="w-full py-2 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium"
              >
                导入序列帧到素材库
              </button>
            </div>
          )}

          {mode === 'bg' && (
            <label className="block p-6 border border-dashed border-[#343d4e] rounded bg-[#12161d] text-center cursor-pointer hover:border-blue-500/60">
              <Upload className="w-6 h-6 mx-auto mb-2 text-blue-400" />
              <div className="text-slate-200">点击选择舞台背景图（建议 1280×720 PNG/JPG）</div>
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
              <div className="text-slate-200">点击导入只读自动锚点文件 guide_points.json</div>
              <div className="text-[11px] text-slate-400 mt-1">不会覆盖已手工修补的 guides.manual 数据</div>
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
              <div className="text-slate-200">点击选择工坊工程文件（.ffrs-stage.json / .json）</div>
              <div className="text-[11px] text-slate-400 mt-1">完全恢复关键帧、事件、手工锚点与素材位置</div>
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
              className={`flex items-start gap-2 p-2.5 rounded text-xs border ${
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
              <span>{statusMsg.text}</span>
            </div>
          )}

          <div className="text-[11px] text-slate-400 pt-1">
            说明：原版素材仅在浏览器本地只读加载，不会上传服务器，也不会修改您的原版文件目录。
          </div>
        </div>
      </div>
    </div>
  );
};
