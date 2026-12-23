import React, { useRef, useState } from 'react';
import { Clock, FilePlus2, FolderOpen, Trash2, X } from 'lucide-react';
import { validateImportedProject } from '../core/importer';
import type { WorkshopProject } from '../types/project';

export interface RecentProjectMeta {
  id: string;
  name: string;
  savePath: string;
  updatedAt: string;
  /** Optional demo flag for honest labeling */
  isDemo?: boolean;
}

interface ProjectHubModalProps {
  open: boolean;
  /** When false, hub behaves as the initial PR start screen (no close button unless project exists) */
  allowClose: boolean;
  initialMode?: 'hub' | 'create';
  recentProjects: RecentProjectMeta[];
  onClose: () => void;
  onCreateProject: (name: string, savePath: string) => void;
  onOpenRecent: (id: string) => void;
  onDeleteRecent: (id: string) => void;
  onOpenProjectFile: (project: WorkshopProject) => void;
  onOpenDemo: () => void;
}

export const ProjectHubModal: React.FC<ProjectHubModalProps> = ({
  open,
  allowClose,
  initialMode = 'hub',
  recentProjects,
  onClose,
  onCreateProject,
  onOpenRecent,
  onDeleteRecent,
  onOpenProjectFile,
  onOpenDemo,
}) => {
  const [creating, setCreating] = useState(initialMode === 'create');
  const [newName, setNewName] = useState('未命名演出工程');

  React.useEffect(() => {
    if (open) {
      setCreating(initialMode === 'create');
    }
  }, [open, initialMode]);
  const [newPath, setNewPath] = useState('本地工坊库 / 未命名演出工程.ffrs-stage.json');
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!open || !allowClose || creating) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, allowClose, creating, onClose]);

  if (!open) return null;

  const handleOpenFile = async (file: File | null) => {
    if (!file) return;
    setErr(null);
    try {
      const text = await file.text();
      const raw = JSON.parse(text);
      const res = validateImportedProject(raw);
      if (!res.project || res.error) {
        setErr(res.error || '无法解析工程文件');
        return;
      }
      onOpenProjectFile(res.project);
    } catch (e) {
      setErr(`打开失败：${String(e)}`);
    }
  };

  const handleConfirmCreate = () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      setErr('请输入项目名称');
      return;
    }
    const path = newPath.trim() || `本地工坊库 / ${trimmed}.ffrs-stage.json`;
    setErr(null);
    setCreating(false);
    onCreateProject(trimmed, path);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0c0e12]/95 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="工程选择窗口"
      data-testid="project-hub-modal"
      onClick={(e) => {
        if (allowClose && e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-[#161920] border border-[#2a303c] rounded-lg shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#252b36] shrink-0">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-white">
              FFRS 2D 战斗演出工坊
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              选择新建空白工程、打开本地工程文件，或继续编辑最近打开的项目
            </p>
          </div>
          {allowClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded hover:bg-[#242a36] text-slate-400 hover:text-white"
              aria-label="返回当前工程"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* New / Open Action Row */}
        {!creating ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                data-testid="hub-btn-new"
                onClick={() => {
                  const defaultName = `演出工程_${new Date().toISOString().slice(5, 10).replace('-', '')}`;
                  setNewName(defaultName);
                  setNewPath(`本地工坊库 / ${defaultName}.ffrs-stage.json`);
                  setErr(null);
                  setCreating(true);
                }}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>新建</span>
              </button>
              <button
                type="button"
                data-testid="hub-btn-open"
                onClick={() => fileRef.current?.click()}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 px-4 rounded bg-[#222733] hover:bg-[#2c3342] text-slate-100 border border-[#323a4b] text-sm font-medium transition-colors"
              >
                <FolderOpen className="w-4 h-4" />
                <span>打开</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  handleOpenFile(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
              />
            </div>

            {err && (
              <div className="px-3 py-2 rounded bg-red-950/60 border border-red-500/40 text-xs text-red-200 max-h-24 overflow-y-auto break-words">
                {err}
              </div>
            )}

            {/* Recent Projects */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="flex items-center gap-1.5 font-medium">
                  <Clock className="w-3.5 h-3.5" />
                  <span>最近打开的工程</span>
                </span>
                <button
                  type="button"
                  onClick={onOpenDemo}
                  className="text-[11px] text-cyan-300 hover:text-cyan-200 hover:underline"
                >
                  打开示例工程（占位素材）
                </button>
              </div>

              <div className="border border-[#252b36] rounded bg-[#111419] divide-y divide-[#1f242e] max-h-72 overflow-y-auto">
                {recentProjects.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500">
                    暂无最近打开的工程，请点击上方「新建」创建空白工程
                  </div>
                ) : (
                  recentProjects.map((item) => (
                    <div
                      key={item.id}
                      className="group flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-[#1a1f29] transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenRecent(item.id)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-100 truncate">
                            {item.name}
                          </span>
                          {item.isDemo && (
                            <span className="text-[10px] text-amber-300/90 font-mono-num shrink-0">
                              [示例]
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate font-mono-num mt-0.5">
                          {item.savePath}
                        </div>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] text-slate-500 font-mono-num">
                          {new Date(item.updatedAt).toLocaleString('zh-CN', {
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteRecent(item.id)}
                          className="p-1 rounded opacity-60 group-hover:opacity-100 hover:bg-red-900/40 text-slate-400 hover:text-red-300"
                          title="从最近列表移除"
                          aria-label={`移除 ${item.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : (
          /* New Project Form */
          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 text-xs" data-testid="new-project-form">
            <h3 className="text-sm font-semibold text-white">新建空白工程</h3>
            <label className="block space-y-1.5">
              <span className="text-slate-300">项目名称</span>
              <input
                type="text"
                autoFocus
                data-testid="new-project-name"
                value={newName}
                onChange={(e) => {
                  const v = e.target.value;
                  setNewName(v);
                  setNewPath(`本地工坊库 / ${v || '未命名'}.ffrs-stage.json`);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleConfirmCreate();
                  if (e.key === 'Escape') setCreating(false);
                }}
                className="w-full px-3 py-2 rounded bg-[#0f1217] border border-[#303847] text-slate-100 text-sm focus:outline-none focus:border-blue-500"
                placeholder="请输入项目名称"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-slate-300">默认保存位置</span>
              <input
                type="text"
                value={newPath}
                onChange={(e) => setNewPath(e.target.value)}
                className="w-full px-3 py-2 rounded bg-[#0f1217] border border-[#303847] text-slate-300 font-mono-num focus:outline-none focus:border-blue-500"
              />
              <span className="text-[11px] text-slate-500 block">
                进度会通过 Ctrl+S 保存到本地浏览器缓存，也可随时导出为 .ffrs-stage.json 文件备份。
              </span>
            </label>

            {err && (
              <div className="px-3 py-2 rounded bg-red-950/60 border border-red-500/40 text-xs text-red-200 max-h-24 overflow-y-auto break-words">
                {err}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCreating(false);
                  setErr(null);
                }}
                className="px-4 py-2 rounded bg-[#232834] hover:bg-[#2e3545] text-slate-200 text-xs font-medium"
              >
                取消
              </button>
              <button
                type="button"
                data-testid="new-project-confirm"
                onClick={handleConfirmCreate}
                className="px-4 py-2 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
              >
                确定
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
