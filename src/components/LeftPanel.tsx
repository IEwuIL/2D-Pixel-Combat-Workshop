import React, { useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  FlipHorizontal2,
  FolderPlus,
  Layers,
  Package,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { AssetDefinition, ObjectKind, WorkshopProject } from '../types/project';

interface LeftPanelProps {
  project: WorkshopProject;
  selectedObjectId: string | null;
  selectedFxId: string | null;
  onSelectObject: (id: string | null) => void;
  onSelectFx: (id: string | null) => void;
  onAddClipFromAsset: (assetId: string, actionName: string) => void;
  onAddFxFromAsset: (assetId: string, actionName: string, asProjectile: boolean) => void;
  onToggleObjectVisible: (id: string) => void;
  onToggleObjectFlip: (id: string) => void;
  onDeleteObject: (id: string) => void;
  onDeleteFx: (id: string) => void;
  onAddObjectFromAsset: (assetId: string, kind: ObjectKind) => void;
  onOpenImportModal: () => void;
}

const KIND_LABELS: Record<ObjectKind, string> = {
  character: '角色',
  monster: '怪物',
  weapon: '武器',
  fx: '特效',
  projectile: '投射物',
  hit: '命中',
};

export const LeftPanel: React.FC<LeftPanelProps> = ({
  project,
  selectedObjectId,
  selectedFxId,
  onSelectObject,
  onSelectFx,
  onAddClipFromAsset,
  onAddFxFromAsset,
  onToggleObjectVisible,
  onToggleObjectFlip,
  onDeleteObject,
  onDeleteFx,
  onAddObjectFromAsset,
  onOpenImportModal,
}) => {
  const [tab, setTab] = useState<'objects' | 'assets'>('objects');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<'all' | 'character' | 'monster' | 'fx' | 'hit'>('all');
  const [previewActionKey, setPreviewActionKey] = useState<string | null>(null);

  const assetList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return Object.values(project.assets).filter((a) => {
      if (catFilter !== 'all') {
        if (catFilter === 'fx' && a.category !== 'fx' && a.category !== 'weapon') return false;
        if (catFilter !== 'fx' && a.category !== catFilter) return false;
      }
      if (!q) return true;
      if (a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q)) return true;
      return Object.keys(a.actions).some((k) => k.toLowerCase().includes(q));
    });
  }, [project.assets, search, catFilter]);

  const sortedObjects = useMemo(
    () => [...project.objects].sort((a, b) => b.z - a.z),
    [project.objects]
  );

  return (
    <aside className="flex flex-col h-full min-h-0 bg-[#15181e] border-r border-[#262b35] w-[264px] shrink-0">
      {/* Segmented tabs */}
      <div className="flex items-center border-b border-[#262b35] p-1.5 gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setTab('objects')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
            tab === 'objects' ? 'bg-[#252a35] text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>对象树</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('assets')}
          className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
            tab === 'assets' ? 'bg-[#252a35] text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          <span>素材库</span>
        </button>
      </div>

      {tab === 'objects' ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-4">
          {/* Scene Objects (Character / Monster / Weapon) */}
          <div>
            <div className="flex items-center justify-between px-1.5 mb-1.5">
              <span className="text-[11px] font-medium text-slate-400">
                舞台对象 · {project.objects.length}
              </span>
              <button
                type="button"
                onClick={() => setTab('assets')}
                className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-0.5"
              >
                <Plus className="w-3 h-3" />
                <span>从素材添加</span>
              </button>
            </div>
            <div className="space-y-1">
              {sortedObjects.map((obj) => {
                const selected = selectedObjectId === obj.id;
                return (
                  <div
                    key={obj.id}
                    className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded border text-xs transition-colors ${
                      selected
                        ? 'bg-blue-600/20 border-blue-500/60 text-white'
                        : 'bg-[#1a1e26] border-transparent hover:border-[#2e3440] text-slate-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectObject(obj.id);
                        onSelectFx(null);
                      }}
                      className="flex-1 min-w-0 text-left flex flex-col"
                    >
                      <span className="truncate font-medium">{obj.name}</span>
                      <span className="text-[10px] text-slate-400 font-mono-num">
                        {KIND_LABELS[obj.kind]} · Z:{obj.z} · {obj.asset}
                      </span>
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleObjectFlip(obj.id)}
                        className={`p-1 rounded hover:bg-[#2a303d] ${obj.flip ? 'text-blue-400' : 'text-slate-400'}`}
                        title="水平翻转"
                        aria-label={`翻转 ${obj.name}`}
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleObjectVisible(obj.id)}
                        className="p-1 rounded hover:bg-[#2a303d] text-slate-400"
                        title={obj.visible ? '隐藏对象' : '显示对象'}
                        aria-label={`${obj.visible ? '隐藏' : '显示'} ${obj.name}`}
                      >
                        {obj.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-slate-500" />}
                      </button>
                      {project.objects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteObject(obj.id)}
                          className="p-1 rounded hover:bg-red-900/40 text-slate-500 hover:text-red-300"
                          title="移除对象"
                          aria-label={`删除 ${obj.name}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Independent FX / Projectile / Hit Objects */}
          <div>
            <div className="flex items-center justify-between px-1.5 mb-1.5">
              <span className="text-[11px] font-medium text-slate-400">
                特效 / 投射物 / 命中 · {project.fx.length}
              </span>
            </div>
            {project.fx.length === 0 ? (
              <div className="px-2 py-3 text-[11px] text-slate-500 text-center border border-dashed border-[#2a303d] rounded">
                暂无特效，请到「素材库」点击添加到舞台
              </div>
            ) : (
              <div className="space-y-1">
                {project.fx.map((fx) => {
                  const selected = selectedFxId === fx.id;
                  return (
                    <div
                      key={fx.id}
                      className={`flex items-center justify-between gap-1 px-2 py-1.5 rounded border text-xs transition-colors ${
                        selected
                          ? 'bg-amber-600/20 border-amber-500/60 text-white'
                          : 'bg-[#1a1e26] border-transparent hover:border-[#2e3440] text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectFx(fx.id);
                          onSelectObject(null);
                        }}
                        className="flex-1 min-w-0 text-left flex flex-col"
                      >
                        <span className="truncate font-medium flex items-center gap-1">
                          <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />
                          {fx.name}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono-num">
                          {KIND_LABELS[fx.kind]} · {fx.space} · {fx.t0.toFixed(2)}s–{fx.t1.toFixed(2)}s
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteFx(fx.id)}
                        className="p-1 rounded hover:bg-red-900/40 text-slate-500 hover:text-red-300 shrink-0"
                        aria-label={`删除 ${fx.name}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Import button + Search + Filter */}
          <div className="p-2 border-b border-[#262b35] space-y-2 shrink-0">
            <button
              type="button"
              onClick={onOpenImportModal}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded transition-colors"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>导入本地原版素材 / JSON</span>
            </button>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索资产或动作名..."
                className="w-full pl-7 pr-2 py-1 text-xs bg-[#0f1217] border border-[#2a303d] rounded text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  ['all', '全部'],
                  ['character', '角色'],
                  ['monster', '怪物'],
                  ['fx', '特效'],
                  ['hit', '命中'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCatFilter(k)}
                  className={`px-2 py-0.5 text-[11px] rounded whitespace-nowrap shrink-0 ${
                    catFilter === k ? 'bg-[#2c3340] text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Asset list */}
          <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2.5">
            {assetList.map((asset: AssetDefinition) => (
              <div
                key={asset.id}
                className="bg-[#1a1e26] border border-[#262c38] rounded overflow-hidden"
              >
                <div className="px-2.5 py-2 border-b border-[#242a35] flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100 truncate">{asset.name}</div>
                    <div className="text-[10px] text-slate-400 font-mono-num">
                      {asset.id} · {asset.sourceType === 'placeholder' ? '占位示意' : asset.sourceType === 'imported' ? '本地导入' : '缺失'}
                    </div>
                  </div>
                  {(asset.category === 'character' || asset.category === 'monster') && (
                    <button
                      type="button"
                      onClick={() => onAddObjectFromAsset(asset.id, asset.category)}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-[#252c38] hover:bg-[#313a4a] text-slate-200 shrink-0"
                      title="新增到舞台"
                    >
                      + 对象
                    </button>
                  )}
                </div>

                {asset.sourceType === 'placeholder' && (
                  <div className="px-2.5 py-1 text-[10px] text-amber-300/90 bg-amber-950/35 border-b border-amber-500/20">
                    占位示意素材（非原版 FFRS）
                  </div>
                )}

                <div className="divide-y divide-[#222732]">
                  {Object.values(asset.actions).map((act) => {
                    const key = `${asset.id}::${act.name}`;
                    const isFxAsset = asset.category === 'fx' || asset.category === 'hit' || asset.category === 'weapon';
                    const isPreview = previewActionKey === key;
                    return (
                      <div key={key} className="px-2.5 py-1.5 hover:bg-[#202530] transition-colors">
                        <div className="flex items-center justify-between gap-1">
                          <div className="min-w-0">
                            <div className="text-[11px] text-slate-200 truncate">{act.name}</div>
                            <div className="text-[10px] text-slate-400 font-mono-num">
                              {act.frameCount}帧 · {act.fps}fps · {act.cellWidth}×{act.cellHeight}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewActionKey(isPreview ? null : key)}
                              className={`p-1 rounded hover:bg-[#2d3544] ${isPreview ? 'text-blue-400' : 'text-slate-400'}`}
                              title="预览帧序列"
                              aria-label={`预览 ${asset.id} ${act.name}`}
                            >
                              <Play className="w-3 h-3" />
                            </button>
                            {isFxAsset ? (
                              <button
                                type="button"
                                onClick={() => onAddFxFromAsset(asset.id, act.name, asset.category === 'fx')}
                                className="px-1.5 py-0.5 text-[10px] rounded bg-amber-600/25 hover:bg-amber-600/45 text-amber-200 whitespace-nowrap"
                              >
                                + 特效
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onAddClipFromAsset(asset.id, act.name)}
                                className="px-1.5 py-0.5 text-[10px] rounded bg-blue-600/25 hover:bg-blue-600/45 text-blue-200 whitespace-nowrap"
                              >
                                + 片段
                              </button>
                            )}
                          </div>
                        </div>
                        {isPreview && asset.atlasDataUrl && (
                          <div className="mt-1.5 sprite-checker rounded p-1 overflow-x-auto flex items-center gap-1 border border-[#2b3240]">
                            {Array.from({ length: Math.min(act.frameCount, 8) }, (_, fi) => {
                              const rect = act.frames[fi];
                              if (!rect) return null;
                              const thumbScale = 36 / Math.max(rect.w, rect.h);
                              return (
                                <div
                                  key={fi}
                                  className="shrink-0 relative overflow-hidden rounded-sm border border-slate-700/60"
                                  style={{
                                    width: Math.round(rect.w * thumbScale),
                                    height: Math.round(rect.h * thumbScale),
                                  }}
                                >
                                  <img
                                    src={asset.atlasDataUrl}
                                    alt={`${act.name} #${fi}`}
                                    className="max-w-none absolute"
                                    style={{
                                      width: (asset.atlasWidth ?? act.cellWidth * act.frameCount) * thumbScale,
                                      left: -rect.x * thumbScale,
                                      top: -rect.y * thumbScale,
                                    }}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {assetList.length === 0 && (
              <div className="text-center py-6 text-xs text-slate-500">没有匹配的素材</div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
