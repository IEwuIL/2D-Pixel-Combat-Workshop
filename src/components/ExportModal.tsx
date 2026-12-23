import React, { useEffect, useMemo, useState } from 'react';
import JSZip from 'jszip';
import {
  Download,
  FileJson,
  Film,
  Grid,
  Package,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { WorkshopProject } from '../types/project';
import { applyTime, formatTimecode } from '../core/evaluator';
import {
  buildContactSheetTimes,
  buildGodotSkillExport,
  buildPerformanceJson,
  buildReadmeMarkdown,
  buildSkillSchemaMarkdown,
  buildWindowsLauncherBat,
} from '../core/exporter';
import { type ImageCache, renderStageToCanvas } from '../core/stageRenderer';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  project: WorkshopProject;
  imageCache: ImageCache;
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Generate keyframe contact sheet PNG data URL with time, 30fps frame, and source action frame labels */
function renderContactSheetDataUrl(
  project: WorkshopProject,
  cache: ImageCache,
  includeGuides: boolean
): string {
  const times = buildContactSheetTimes(project, 12);
  const cols = 4;
  const rows = Math.ceil(times.length / cols);
  const tileW = 320;
  const tileH = 180;
  const labelH = 38;
  const pad = 12;

  const sheet = document.createElement('canvas');
  sheet.width = cols * tileW + (cols + 1) * pad;
  sheet.height = rows * (tileH + labelH) + (rows + 1) * pad + 44;
  const sctx = sheet.getContext('2d')!;
  sctx.fillStyle = '#0f131a';
  sctx.fillRect(0, 0, sheet.width, sheet.height);

  // Header
  sctx.fillStyle = '#e2e8f0';
  sctx.font = 'bold 16px sans-serif';
  sctx.fillText(
    `FFRS 2D 演出关键帧联系表 · ${project.name} · ${project.stage.width}×${project.stage.height} / ${project.stage.fps}fps / ${project.stage.duration}s`,
    pad,
    28
  );

  const scratch = document.createElement('canvas');
  scratch.width = project.stage.width;
  scratch.height = project.stage.height;
  const ctx = scratch.getContext('2d')!;

  times.forEach((t, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (tileW + pad);
    const y = 44 + pad + row * (tileH + labelH + pad);

    const frame = applyTime(project, t);
    renderStageToCanvas(ctx, project, frame, cache, {
      forceClean: !includeGuides,
      forceGuides: includeGuides,
    });

    sctx.drawImage(scratch, x, y, tileW, tileH);
    sctx.strokeStyle = '#334155';
    sctx.strokeRect(x, y, tileW, tileH);

    sctx.fillStyle = '#1b202b';
    sctx.fillRect(x, y + tileH, tileW, labelH);
    sctx.fillStyle = '#f8fafc';
    sctx.font = 'bold 11px monospace';
    sctx.fillText(
      `t=${formatTimecode(t)}  F${frame.outputFrame}/${frame.totalFrames}`,
      x + 8,
      y + tileH + 15
    );
    const summary = frame.objects
      .map((o) => `${o.id}:${o.actionName ?? '-'}#${o.sourceFrame}`)
      .join(' | ');
    sctx.fillStyle = '#94a3b8';
    sctx.font = '10px monospace';
    sctx.fillText(summary.slice(0, 48), x + 8, y + tileH + 30);
  });

  return sheet.toDataURL('image/png');
}

export const ExportModal: React.FC<ExportModalProps> = ({ open, onClose, project, imageCache }) => {
  const [hasFfmpeg, setHasFfmpeg] = useState<boolean | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [contactPreview, setContactPreview] = useState<string | null>(null);
  const [exportFps, setExportFps] = useState<number>(project.stage.fps || 30);
  const [embedAtlas, setEmbedAtlas] = useState<boolean>(false);
  const [previewTab, setPreviewTab] = useState<'skill' | 'perf'>('skill');

  useEffect(() => {
    if (open) {
      setExportFps(project.stage.fps || 30);
    }
  }, [open, project.stage.fps]);

  const perfJsonStr = useMemo(() => {
    if (!open) return '';
    return JSON.stringify(buildPerformanceJson(project), null, 2);
  }, [open, project]);

  const skillJsonStr = useMemo(() => {
    if (!open) return '';
    return JSON.stringify(
      buildGodotSkillExport(project, { embedAtlasDataUrls: embedAtlas }),
      null,
      2
    );
  }, [open, project, embedAtlas]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setProgress(null);
    setContactPreview(null);
    let cancelled = false;
    fetch('/api/capabilities')
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setHasFfmpeg(Boolean(d.ffmpeg));
      })
      .catch(() => {
        if (!cancelled) setHasFfmpeg(false);
      });
    const timer = setTimeout(() => {
      if (cancelled) return;
      try {
        setContactPreview(renderContactSheetDataUrl(project, imageCache, true));
      } catch {
        setContactPreview(null);
      }
    }, 30);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, project, imageCache]);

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

  const totalFrames = Math.round(project.stage.duration * exportFps);

  const handleDownloadJson = () => {
    triggerDownload(
      new Blob([perfJsonStr], { type: 'application/json;charset=utf-8' }),
      'performance.json'
    );
  };

  const handleDownloadSkillJson = () => {
    triggerDownload(
      new Blob([skillJsonStr], { type: 'application/json;charset=utf-8' }),
      embedAtlas ? 'skill_performance_embedded.json' : 'skill_performance.json'
    );
  };

  const handleDownloadProject = () => {
    const projectStr = JSON.stringify(
      { ...project, updatedAt: new Date().toISOString() },
      null,
      2
    );
    triggerDownload(
      new Blob([projectStr], { type: 'application/json;charset=utf-8' }),
      `${project.name}.ffrs-stage.json`
    );
  };

  const handleDownloadContactSheet = () => {
    const url = renderContactSheetDataUrl(project, imageCache, true);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name}_contact_sheet.png`;
    a.click();
  };

  const handleDownloadReadme = () => {
    triggerDownload(
      new Blob([buildReadmeMarkdown(project)], { type: 'text/markdown;charset=utf-8' }),
      'README_使用说明.md'
    );
  };

  /** Export 1280x720 real-time aligned H.264 MP4 via backend ffmpeg (or WebM fallback if offline) */
  const handleExportVideo = async (variant: 'clean' | 'annotated') => {
    setError(null);
    const fps = exportFps || 30;
    const width = project.stage.width || 1280;
    const height = project.stage.height || 720;
    const count = Math.round(project.stage.duration * fps);
    const outName = `performance_${variant === 'clean' ? 'clean' : 'guides'}_${fps}fps.mp4`;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;

    if (hasFfmpeg) {
      try {
        setProgress(`正在初始化 ${variant === 'clean' ? '干净版' : '带辅助版'} H.264 编码...`);
        const startRes = await fetch('/api/export-video/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fps, width, height }),
        });
        if (!startRes.ok) throw new Error('无法启动视频导出会话');
        const { sessionId } = (await startRes.json()) as { sessionId: string };

        const batchSize = 10;
        let batch: Array<{ index: number; dataUrl: string }> = [];

        for (let i = 0; i < count; i++) {
          const t = i / fps;
          const frame = applyTime(project, t);
          renderStageToCanvas(ctx, project, frame, imageCache, {
            forceClean: variant === 'clean',
            forceGuides: variant === 'annotated',
          });
          batch.push({ index: i, dataUrl: canvas.toDataURL('image/png') });

          if (batch.length >= batchSize || i === count - 1) {
            setProgress(
              `渲染${variant === 'clean' ? '干净版' : '带辅助版'}帧：${i + 1} / ${count} (${Math.round(
                ((i + 1) / count) * 100
              )}%)`
            );
            const frameRes = await fetch('/api/export-video/frame', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sessionId, frames: batch }),
            });
            if (!frameRes.ok) throw new Error('帧上传失败');
            batch = [];
          }
        }

        setProgress('正在调用 ffmpeg 封装 H.264 MP4...');
        const finishRes = await fetch('/api/export-video/finish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, filename: outName }),
        });
        if (!finishRes.ok) {
          const errText = await finishRes.text();
          throw new Error(errText || 'ffmpeg 封装失败');
        }
        const blob = await finishRes.blob();
        triggerDownload(blob, outName);
        setProgress(`已导出 ${outName}（${width}×${height} / ${fps}fps / ${count} 帧 / 无音频）`);
        return;
      } catch (err) {
        setError(`MP4 导出失败：${String(err)}`);
        setProgress(null);
        return;
      }
    }

    // Pure offline fallback: MediaRecorder WebM
    try {
      setProgress(`离线模式：正在录制 ${variant === 'clean' ? '干净版' : '带辅助版'} WebM...`);
      const stream = canvas.captureStream(fps);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
      });
      recorder.start();
      for (let i = 0; i < count; i++) {
        const t = i / fps;
        const frame = applyTime(project, t);
        renderStageToCanvas(ctx, project, frame, imageCache, {
          forceClean: variant === 'clean',
          forceGuides: variant === 'annotated',
        });
        if (i % 5 === 0) {
          setProgress(`录制帧 ${i + 1}/${count}`);
          await new Promise((r) => setTimeout(r, 1000 / fps));
        }
      }
      recorder.stop();
      const blob = await done;
      triggerDownload(blob, `performance_${variant}.webm`);
      setProgress('已导出 WebM 视频（离线模式未检测到 ffmpeg）');
    } catch (err) {
      setError(`视频录制失败：${String(err)}`);
      setProgress(null);
    }
  };

  /** Bundle performance.json + project + guide_points.json + contact sheet + README + 启动工坊.bat as ZIP */
  const handleDownloadPackageZip = async () => {
    setError(null);
    setProgress('正在打包完整演出交付包 ZIP...');
    try {
      const zip = new JSZip();
      zip.file('performance.json', perfJsonStr);
      zip.file(
        embedAtlas ? 'skill_performance_embedded.json' : 'skill_performance.json',
        skillJsonStr
      );
      zip.file('SCHEMA_技能演出协议.md', buildSkillSchemaMarkdown());
      zip.file(`${project.name}.ffrs-stage.json`, JSON.stringify(project, null, 2));
      zip.file('guide_points_auto.json', JSON.stringify(project.guides.auto, null, 2));
      zip.file('guides_manual.json', JSON.stringify(project.guides.manual, null, 2));
      zip.file('README_使用说明.md', buildReadmeMarkdown(project));
      zip.file('启动工坊.bat', buildWindowsLauncherBat());

      const sheetUrl = renderContactSheetDataUrl(project, imageCache, true);
      zip.file('contact_sheet_guides.png', sheetUrl.split(',')[1], { base64: true });
      const cleanSheetUrl = renderContactSheetDataUrl(project, imageCache, false);
      zip.file('contact_sheet_clean.png', cleanSheetUrl.split(',')[1], { base64: true });

      const blob = await zip.generateAsync({ type: 'blob' });
      triggerDownload(blob, `${project.name}_演出包.zip`);
      setProgress('已导出完整演出包 ZIP（不含视频，MP4 请点击上方单独导出）');
    } catch (err) {
      setError(`打包失败：${String(err)}`);
      setProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="导出演出包"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[85vh] flex flex-col bg-[#181c24] border border-[#2c3340] rounded-lg shadow-2xl overflow-hidden text-slate-200">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#262c38] shrink-0">
          <div className="flex items-center gap-2 font-medium text-sm">
            <Package className="w-4 h-4 text-blue-400" />
            <span>导出演出包（交付 MainAI / Godot）</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#262c38] text-slate-400 hover:text-white"
            aria-label="关闭导出窗口"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs">
          {/* Summary & Export FPS Control */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-slate-300 bg-[#12161d] border border-[#252c38] rounded px-3 py-2 font-mono-num">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>规格：{project.stage.width}×{project.stage.height}</span>
              <span>真实时长：{project.stage.duration}s（导出 {totalFrames} 帧）</span>
              <span>音频：无音频</span>
              <span className={hasFfmpeg ? 'text-emerald-400' : 'text-amber-300'}>
                {hasFfmpeg === null
                  ? '检测编码器...'
                  : hasFfmpeg
                  ? '已就绪：ffmpeg H.264 MP4'
                  : '离线模式：WebM 录制兜底'}
              </span>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-200">
              <span>导出帧率</span>
              <select
                value={exportFps}
                onChange={(e) => setExportFps(Number(e.target.value) || 30)}
                data-testid="export-fps-select"
                className="bg-[#0f1217] border border-[#2d3442] rounded px-2 py-0.5 text-cyan-300 font-mono-num"
              >
                {[6, 12, 24, 30, 60].map((v) => (
                  <option key={v} value={v}>
                    {v}fps ({Math.round(project.stage.duration * v)}帧)
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={embedAtlas}
              onChange={(e) => setEmbedAtlas(e.target.checked)}
              className="accent-cyan-500"
            />
            <span>skill_performance.json 内嵌图集 DataURL（适合单文件离线交接，体积会变大）</span>
          </label>

          {/* Primary Export Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleExportVideo('clean')}
              className="flex items-center gap-2.5 p-3 rounded border border-[#2c3442] bg-[#1e232e] hover:border-blue-500/60 hover:bg-[#232937] text-left transition-colors"
            >
              <Film className="w-5 h-5 text-blue-400 shrink-0" />
              <div>
                <div className="font-medium text-slate-100">导出干净版视频 (MP4 · {exportFps}fps)</div>
                <div className="text-[11px] text-slate-400">按真实秒对齐，共 {totalFrames} 帧 / 无音频</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleExportVideo('annotated')}
              className="flex items-center gap-2.5 p-3 rounded border border-[#2c3442] bg-[#1e232e] hover:border-cyan-500/60 hover:bg-[#232937] text-left transition-colors"
            >
              <Film className="w-5 h-5 text-cyan-400 shrink-0" />
              <div>
                <div className="font-medium text-slate-100">导出带辅助说明版视频 (MP4 · {exportFps}fps)</div>
                <div className="text-[11px] text-slate-400">含地线/高度尺/脚点/武器线/A-H-C/帧号</div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleDownloadSkillJson}
              data-testid="btn-download-skill-json"
              className="flex items-center gap-2.5 p-3 rounded border border-cyan-500/40 bg-[#1a2430] hover:border-cyan-400 text-left transition-colors"
            >
              <FileJson className="w-5 h-5 text-cyan-300 shrink-0" />
              <div>
                <div className="font-medium text-white">下载 skill_performance.json</div>
                <div className="text-[11px] text-cyan-200/80">Godot 4.7.2 · ffrs.skill_performance v1</div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleDownloadJson}
              className="flex items-center gap-2.5 p-3 rounded border border-[#2c3442] bg-[#1e232e] hover:border-emerald-500/60 text-left transition-colors"
            >
              <FileJson className="w-5 h-5 text-emerald-400 shrink-0" />
              <div>
                <div className="font-medium text-slate-100">下载 performance.json（兼容旧版）</div>
                <div className="text-[11px] text-slate-400">含逐格时长与锚点数据</div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleDownloadContactSheet}
              className="flex items-center gap-2.5 p-3 rounded border border-[#2c3442] bg-[#1e232e] hover:border-amber-500/60 text-left transition-colors sm:col-span-2"
            >
              <Grid className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <div className="font-medium text-slate-100">下载关键帧联系表 (PNG)</div>
                <div className="text-[11px] text-slate-400">附时间、成片帧与源动作帧号</div>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleDownloadPackageZip}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>一键打包 ZIP</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadProject}
              className="px-3 py-2 rounded bg-[#232936] hover:bg-[#2d3546] text-slate-200 border border-[#303848] whitespace-nowrap shrink-0"
            >
              保存工程 (.ffrs-stage.json)
            </button>
            <button
              type="button"
              onClick={handleDownloadReadme}
              className="px-3 py-2 rounded bg-[#232936] hover:bg-[#2d3546] text-slate-200 border border-[#303848] whitespace-nowrap shrink-0"
            >
              下载 README_使用说明.md
            </button>
          </div>

          {progress && (
            <div className="flex items-center gap-2 p-2.5 rounded bg-blue-950/50 border border-blue-500/30 text-blue-200">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{progress}</span>
            </div>
          )}
          {error && (
            <div className="flex items-start gap-2 p-2.5 rounded bg-red-950/50 border border-red-500/30 text-red-200 max-h-24 overflow-y-auto break-words">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="min-w-0">{error}</span>
            </div>
          )}

          {/* Contact Sheet Preview */}
          {contactPreview && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-400">关键帧联系表预览</div>
              <img
                src={contactPreview}
                alt="关键帧联系表预览"
                className="w-full rounded border border-[#2a3140]"
              />
            </div>
          )}

          {/* Schema Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewTab('skill')}
                  className={`px-2 py-0.5 rounded text-[11px] ${
                    previewTab === 'skill' ? 'bg-cyan-600/30 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  skill_performance.json
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('perf')}
                  className={`px-2 py-0.5 rounded text-[11px] ${
                    previewTab === 'perf' ? 'bg-emerald-600/30 text-emerald-200' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  performance.json
                </button>
              </div>
              <span className="text-[10px] text-slate-500">预览前 2400 字符</span>
            </div>
            <pre className="p-3 rounded bg-[#0f1217] border border-[#262c38] font-mono-num text-[11px] text-slate-300 overflow-x-auto max-h-48">
              {(previewTab === 'skill' ? skillJsonStr : perfJsonStr).slice(0, 2400)}
              {(previewTab === 'skill' ? skillJsonStr : perfJsonStr).length > 2400
                ? '\n... (完整内容请下载查看)'
                : ''}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
