import React, { useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  Magnet,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import type { EvaluatedStageFrame, TimelineClip, TimelineEvent, WorkshopProject } from '../types/project';
import { formatTimecode, snapTimeToFrame } from '../core/evaluator';

interface TimelinePanelProps {
  project: WorkshopProject;
  frame: EvaluatedStageFrame;
  currentTime: number;
  isPlaying: boolean;
  snapEnabled: boolean;
  selectedObjectId: string | null;
  selectedClipId: string | null;
  selectedFxId: string | null;
  selectedEventId: string | null;
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onStepFrame: (delta: number) => void;
  onToggleSnap: () => void;
  onSelectClip: (clip: TimelineClip) => void;
  onSelectFx: (fxId: string) => void;
  onSelectEvent: (ev: TimelineEvent) => void;
  onMoveClip: (clipId: string, t0: number, t1: number, commit: boolean) => void;
  onMoveEvent: (evId: string, t: number, commit: boolean) => void;
  onMoveFxSpan: (fxId: string, t0: number, t1: number, commit: boolean) => void;
  onAddEventAtCurrent: () => void;
}

const PIXELS_PER_SEC_DEFAULT = 130;

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  project,
  frame,
  currentTime,
  isPlaying,
  snapEnabled,
  selectedObjectId,
  selectedClipId,
  selectedFxId,
  selectedEventId,
  onTogglePlay,
  onSeek,
  onStepFrame,
  onToggleSnap,
  onSelectClip,
  onSelectFx,
  onSelectEvent,
  onMoveClip,
  onMoveEvent,
  onMoveFxSpan,
  onAddEventAtCurrent,
}) => {
  const [zoom, setZoom] = useState(PIXELS_PER_SEC_DEFAULT);
  const trackScrollRef = useRef<HTMLDivElement | null>(null);
  const fps = project.stage.fps || 30;
  const duration = project.stage.duration || 10.5;
  const totalWidth = Math.max(960, Math.ceil(duration * zoom) + 80);

  const [dragState, setDragState] = useState<
    | null
    | {
        kind: 'clip_move' | 'clip_l' | 'clip_r';
        id: string;
        startX: number;
        origT0: number;
        origT1: number;
      }
    | {
        kind: 'fx_move';
        id: string;
        startX: number;
        origT0: number;
        origT1: number;
      }
    | {
        kind: 'event_move';
        id: string;
        startX: number;
        origT: number;
      }
    | { kind: 'scrub' }
  >(null);

  const maybeSnap = (t: number) => (snapEnabled ? snapTimeToFrame(t, fps) : Math.round(t * 1000) / 1000);

  const clientXToTime = (clientX: number): number => {
    const scroller = trackScrollRef.current;
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    const x = clientX - rect.left + scroller.scrollLeft;
    return Math.max(0, Math.min(duration, maybeSnap(x / zoom)));
  };

  const handleGlobalMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    if (dragState.kind === 'scrub') {
      onSeek(clientXToTime(e.clientX));
      return;
    }
    const dx = e.clientX - dragState.startX;
    const dt = dx / zoom;

    if (dragState.kind === 'clip_move') {
      const span = dragState.origT1 - dragState.origT0;
      const t0 = Math.max(0, Math.min(duration - span, maybeSnap(dragState.origT0 + dt)));
      onMoveClip(dragState.id, t0, Math.round((t0 + span) * 10000) / 10000, false);
    } else if (dragState.kind === 'clip_l') {
      const t0 = Math.max(0, Math.min(dragState.origT1 - 0.1, maybeSnap(dragState.origT0 + dt)));
      onMoveClip(dragState.id, t0, dragState.origT1, false);
    } else if (dragState.kind === 'clip_r') {
      const t1 = Math.min(duration, Math.max(dragState.origT0 + 0.1, maybeSnap(dragState.origT1 + dt)));
      onMoveClip(dragState.id, dragState.origT0, t1, false);
    } else if (dragState.kind === 'fx_move') {
      const span = dragState.origT1 - dragState.origT0;
      const t0 = Math.max(0, Math.min(duration - span, maybeSnap(dragState.origT0 + dt)));
      onMoveFxSpan(dragState.id, t0, Math.round((t0 + span) * 10000) / 10000, false);
    } else if (dragState.kind === 'event_move') {
      const t = Math.max(0, Math.min(duration, maybeSnap(dragState.origT + dt)));
      onMoveEvent(dragState.id, t, false);
    }
  };

  const handleGlobalUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    const dx = dragState.kind === 'scrub' ? 0 : e.clientX - dragState.startX;
    const dt = dx / zoom;

    if (dragState.kind === 'clip_move') {
      const span = dragState.origT1 - dragState.origT0;
      const t0 = Math.max(0, Math.min(duration - span, maybeSnap(dragState.origT0 + dt)));
      onMoveClip(dragState.id, t0, Math.round((t0 + span) * 10000) / 10000, true);
    } else if (dragState.kind === 'clip_l') {
      const t0 = Math.max(0, Math.min(dragState.origT1 - 0.1, maybeSnap(dragState.origT0 + dt)));
      onMoveClip(dragState.id, t0, dragState.origT1, true);
    } else if (dragState.kind === 'clip_r') {
      const t1 = Math.min(duration, Math.max(dragState.origT0 + 0.1, maybeSnap(dragState.origT1 + dt)));
      onMoveClip(dragState.id, dragState.origT0, t1, true);
    } else if (dragState.kind === 'fx_move') {
      const span = dragState.origT1 - dragState.origT0;
      const t0 = Math.max(0, Math.min(duration - span, maybeSnap(dragState.origT0 + dt)));
      onMoveFxSpan(dragState.id, t0, Math.round((t0 + span) * 10000) / 10000, true);
    } else if (dragState.kind === 'event_move') {
      const t = Math.max(0, Math.min(duration, maybeSnap(dragState.origT + dt)));
      onMoveEvent(dragState.id, t, true);
    }
    setDragState(null);
  };

  const sortedObjects = [...project.objects].sort((a, b) => b.z - a.z);
  const activeObj = frame.objects.find((o) => o.id === selectedObjectId) ?? frame.objects[0];
  const tickStep = zoom >= 120 ? 0.5 : 1;
  const ticks: number[] = [];
  for (let t = 0; t <= duration + 1e-6; t += tickStep) {
    ticks.push(Math.round(t * 100) / 100);
  }

  // Group simultaneous events within 0.08s so labels NEVER collide on the timeline lane
  const eventGroups: Array<{ t: number; events: TimelineEvent[] }> = [];
  for (const ev of [...project.events].sort((a, b) => a.t - b.t)) {
    const last = eventGroups[eventGroups.length - 1];
    if (last && Math.abs(ev.t - last.t) <= 0.08) {
      last.events.push(ev);
    } else {
      eventGroups.push({ t: ev.t, events: [ev] });
    }
  }

  return (
    <section
      className="flex flex-col bg-[#14171d] border-t border-[#262b35] h-[244px] shrink-0 select-none"
      onPointerMove={handleGlobalMove}
      onPointerUp={handleGlobalUp}
    >
      {/* Transport Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#181c24] border-b border-[#262b35] shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSeek(0)}
            className="p-1.5 rounded hover:bg-[#262c38] text-slate-300"
            aria-label="回到开头"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            className="p-1.5 rounded hover:bg-[#262c38] text-slate-300"
            aria-label="上一帧"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex items-center gap-1 px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium"
            aria-label={isPlaying ? '暂停预览' : '播放预览'}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? '暂停' : '播放'}</span>
          </button>
          <button
            type="button"
            onClick={() => onStepFrame(1)}
            className="p-1.5 rounded hover:bg-[#262c38] text-slate-300"
            aria-label="下一帧"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSeek(duration)}
            className="p-1.5 rounded hover:bg-[#262c38] text-slate-300"
            aria-label="跳到末尾"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <span className="h-4 w-px bg-[#2d3442] mx-1" />

          <div className="flex items-center gap-2 text-xs font-mono-num" data-testid="timecode-readout">
            <span className="text-slate-100">{formatTimecode(currentTime)}</span>
            <span className="text-slate-500">/</span>
            <span className="text-slate-400">{duration.toFixed(2)}s</span>
            <span className="text-cyan-300 ml-1">
              F {frame.outputFrame}/{frame.totalFrames} ({fps}fps)
            </span>
            {activeObj?.actionName && (
              <span className="text-slate-400 hidden md:inline">
                · 源帧 {activeObj.actionName} #{activeObj.sourceFrame} ({activeObj.sourceFps}fps)
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onAddEventAtCurrent}
            className="flex items-center gap-1 px-2 py-1 text-[11px] bg-[#222834] hover:bg-[#2d3544] rounded text-rose-200 whitespace-nowrap"
          >
            <Flag className="w-3 h-3" />
            <span>+ 事件标记</span>
          </button>
          <button
            type="button"
            onClick={onToggleSnap}
            className={`flex items-center gap-1 px-2 py-1 text-[11px] rounded whitespace-nowrap border ${
              snapEnabled
                ? 'bg-blue-600/20 border-blue-500/40 text-blue-300'
                : 'bg-[#1c212b] border-[#2d3442] text-slate-400'
            }`}
            aria-label="吸附到30fps帧"
          >
            <Magnet className="w-3 h-3" />
            <span>吸附帧</span>
          </button>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-400 hidden sm:flex">
            <span>缩放</span>
            <input
              type="range"
              min={60}
              max={220}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-20 accent-blue-500"
            />
          </label>
        </div>
      </div>

      {/* Tracks grid */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Track Headers */}
        <div className="w-[152px] shrink-0 bg-[#15181f] border-r border-[#262b35] flex flex-col">
          <div className="h-[34px] border-b border-[#262b35] px-2.5 flex items-center text-[10px] text-slate-400 shrink-0">
            时间尺 / 30fps 帧号
          </div>
          <div className="flex-1 overflow-y-hidden divide-y divide-[#20252f]">
            <div className="h-[28px] px-2.5 flex items-center gap-1.5 text-[11px] text-rose-300">
              <Flag className="w-3 h-3 shrink-0" />
              <span className="truncate">事件标记</span>
            </div>
            {sortedObjects.map((obj) => (
              <div
                key={obj.id}
                className={`h-[38px] px-2.5 flex flex-col justify-center text-[11px] ${
                  selectedObjectId === obj.id ? 'bg-blue-600/15 text-white' : 'text-slate-300'
                }`}
              >
                <span className="truncate font-medium">{obj.name}</span>
                <span className="text-[10px] text-slate-500 font-mono-num">
                  动作 / 关键帧
                </span>
              </div>
            ))}
            <div className="h-[34px] px-2.5 flex items-center gap-1.5 text-[11px] text-amber-300">
              <Sparkles className="w-3 h-3 shrink-0" />
              <span className="truncate">特效 / 投射物</span>
            </div>
          </div>
        </div>

        {/* Scrollable Lanes */}
        <div
          ref={trackScrollRef}
          className="flex-1 overflow-x-auto overflow-y-auto relative bg-[#111419]"
        >
          <div style={{ width: totalWidth }} className="relative min-h-full">
            {/* Ruler (click/drag to scrub) */}
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                onSeek(clientXToTime(e.clientX));
                setDragState({ kind: 'scrub' });
              }}
              className="h-[34px] border-b border-[#262b35] bg-[#161a22] relative cursor-ew-resize"
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  style={{ left: t * zoom }}
                  className="absolute top-0 bottom-0 border-l border-[#2e3545] pl-1 pt-0.5 pointer-events-none"
                >
                  <div className="text-[10px] font-mono-num text-slate-300 leading-tight">{t}s</div>
                  <div className="text-[9px] font-mono-num text-slate-500 leading-tight">
                    F{Math.round(t * fps)}
                  </div>
                </div>
              ))}
            </div>

            {/* Event Markers Track (grouped so simultaneous events never overlap) */}
            <div className="h-[28px] border-b border-[#20252f] relative bg-[#13161d]">
              {eventGroups.map((group) => {
                const selectedIdx = group.events.findIndex((e) => e.id === selectedEventId);
                const primary = selectedIdx >= 0 ? group.events[selectedIdx] : group.events[0];
                const isGroup = group.events.length > 1;
                const label = isGroup
                  ? `${primary.note || primary.type} +${group.events.length - 1}`
                  : primary.note || primary.type;
                const title = group.events
                  .map((ev) => `${ev.t.toFixed(2)}s · ${ev.note || ev.type}`)
                  .join('\n');
                return (
                  <button
                    key={`${group.t}_${primary.id}`}
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const nextEv =
                        isGroup && selectedIdx >= 0
                          ? group.events[(selectedIdx + 1) % group.events.length]
                          : primary;
                      onSelectEvent(nextEv);
                      setDragState({
                        kind: 'event_move',
                        id: nextEv.id,
                        startX: e.clientX,
                        origT: nextEv.t,
                      });
                    }}
                    style={{ left: group.t * zoom - 4 }}
                    className={`absolute top-1 h-5 max-w-[140px] px-1.5 rounded text-[10px] whitespace-nowrap flex items-center gap-1 cursor-grab active:cursor-grabbing border ${
                      selectedIdx >= 0
                        ? 'bg-rose-600 text-white border-rose-300 z-20'
                        : 'bg-rose-950/90 text-rose-200 border-rose-500/45 hover:bg-rose-800/85 z-10'
                    }`}
                    title={title}
                  >
                    <Flag className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Object Clip Tracks */}
            {sortedObjects.map((obj) => {
              const clips = project.clips.filter((c) => c.object === obj.id);
              const posKeys = project.tracks[obj.id]?.pos ?? [];
              return (
                <div
                  key={obj.id}
                  className="h-[38px] border-b border-[#20252f] relative"
                >
                  {clips.map((clip) => {
                    const left = clip.t0 * zoom;
                    const width = Math.max(18, (clip.t1 - clip.t0) * zoom);
                    const selected = selectedClipId === clip.id;
                    return (
                      <div
                        key={clip.id}
                        style={{ left, width }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onSelectClip(clip);
                          setDragState({
                            kind: 'clip_move',
                            id: clip.id,
                            startX: e.clientX,
                            origT0: clip.t0,
                            origT1: clip.t1,
                          });
                        }}
                        className={`absolute top-1 h-[24px] rounded border flex items-center overflow-hidden cursor-grab active:cursor-grabbing text-[10px] transition-colors ${
                          selected
                            ? 'bg-blue-600/80 border-blue-300 text-white z-20'
                            : obj.kind === 'monster'
                            ? 'bg-purple-900/65 border-purple-500/40 text-purple-100 hover:bg-purple-800/75 z-10'
                            : 'bg-blue-900/65 border-blue-500/40 text-blue-100 hover:bg-blue-800/75 z-10'
                        }`}
                      >
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onSelectClip(clip);
                            setDragState({
                              kind: 'clip_l',
                              id: clip.id,
                              startX: e.clientX,
                              origT0: clip.t0,
                              origT1: clip.t1,
                            });
                          }}
                          className="w-1.5 h-full cursor-ew-resize bg-white/10 hover:bg-white/40 shrink-0"
                        />
                        <span className="px-1 truncate flex-1 font-medium">
                          {clip.label ? `${clip.label} · ${clip.action}` : clip.action}
                        </span>
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onSelectClip(clip);
                            setDragState({
                              kind: 'clip_r',
                              id: clip.id,
                              startX: e.clientX,
                              origT0: clip.t0,
                              origT1: clip.t1,
                            });
                          }}
                          className="w-1.5 h-full cursor-ew-resize bg-white/10 hover:bg-white/40 shrink-0"
                        />
                      </div>
                    );
                  })}

                  {/* Position Keyframe Diamonds along bottom edge of lane */}
                  {posKeys.map((kp, i) => (
                    <button
                      key={kp.id ?? i}
                      type="button"
                      onClick={() => onSeek(kp.t)}
                      style={{ left: kp.t * zoom - 4 }}
                      title={`位置关键帧 ${kp.t.toFixed(2)}s (${kp.x}, ${kp.y})`}
                      className="absolute bottom-0.5 w-2 h-2 bg-cyan-400 rotate-45 border border-slate-900 hover:scale-125 z-20"
                    />
                  ))}
                </div>
              );
            })}

            {/* FX / Projectile Lane */}
            <div className="h-[34px] border-b border-[#20252f] relative bg-[#14171e]">
              {project.fx.map((fx) => {
                const left = fx.t0 * zoom;
                const width = Math.max(24, (fx.t1 - fx.t0) * zoom);
                const selected = selectedFxId === fx.id;
                return (
                  <div
                    key={fx.id}
                    style={{ left, width }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSelectFx(fx.id);
                      setDragState({
                        kind: 'fx_move',
                        id: fx.id,
                        startX: e.clientX,
                        origT0: fx.t0,
                        origT1: fx.t1,
                      });
                    }}
                    className={`absolute top-1.5 h-[22px] rounded border px-1.5 flex items-center text-[10px] overflow-hidden cursor-grab active:cursor-grabbing ${
                      selected
                        ? 'bg-amber-600/85 border-amber-300 text-white z-20'
                        : 'bg-amber-900/55 border-amber-500/40 text-amber-100 hover:bg-amber-800/70 z-10'
                    }`}
                    title={`${fx.name} (${fx.t0.toFixed(2)}s–${fx.t1.toFixed(2)}s)`}
                  >
                    <span className="truncate">{fx.name}</span>
                  </div>
                );
              })}
            </div>

            {/* Playhead vertical cursor */}
            <div
              style={{ left: currentTime * zoom }}
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-red-500 z-30"
            >
              <div className="absolute -top-0 -left-1.5 w-3 h-3 bg-red-500 rounded-b-sm" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
