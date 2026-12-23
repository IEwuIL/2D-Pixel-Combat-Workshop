import React from 'react';
import { BookOpen, X } from 'lucide-react';
import type { WorkshopProject } from '../types/project';
import { buildReadmeMarkdown } from '../core/exporter';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
  project: WorkshopProject;
}

export const HelpModal: React.FC<HelpModalProps> = ({ open, onClose, project }) => {
  React.useEffect(() => {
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
  const readme = buildReadmeMarkdown(project);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="使用说明与验收清单"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col bg-[#181c24] border border-[#2c3340] rounded-lg shadow-2xl overflow-hidden text-slate-200">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#262c38] shrink-0">
          <div className="flex items-center gap-2 font-medium text-sm">
            <BookOpen className="w-4 h-4 text-blue-400" />
            <span>使用说明 · 字段协议 · 已实现与限制清单</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#262c38] text-slate-400 hover:text-white"
            aria-label="关闭说明窗口"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs leading-relaxed">
          <pre className="whitespace-pre-wrap font-sans text-slate-200 bg-[#12161d] border border-[#252c38] rounded p-3.5">
            {readme}
          </pre>
        </div>
      </div>
    </div>
  );
};
