import React, { useState } from 'react';
import { Copy, Eye, Plus, Sliders, Sparkles, Trash2 } from 'lucide-react';
import type {
  EasingMode,
  EvaluatedStageFrame,
  EventType,
  FxItem,
  FxSpace,
  PosSpace,
  SkillConfig,
  TimelineClip,
  TimelineEvent,
  WorkshopProject,
} from '../types/project';
import { computeParabolaBallistics, round4 } from '../core/evaluator';
import { getActionTotalDurationS, normalizeActionCells } from '../core/timeModel';
import { NumericInput } from './NumericInput';

interface InspectorPanelProps {
  project: WorkshopProject;
  frame: EvaluatedStageFrame;
  width: number;
  currentTime: number;
  selectedObjectId: string | null;
  selectedFxId: string | null;
  selectedClipId: string | null;
  selectedEventId: string | null;
  onUpdateStage: (patch: Partial<WorkshopProject['stage']>) => void;
  onUpdateObject: (id: string, patch: Partial<WorkshopProject['objects'][number]>) => void;
  onUpsertPosKeyframe: (
    objId: string,
    t: number,
    x: number,
    y: number,
    easing?: EasingMode,
    apexOffset?: number
  ) => void;
  onUpdatePosKeyframeByIndex: (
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
  ) => void;
  onDeletePosKeyframe: (objId: string, index: number) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onDeleteClip: (clipId: string) => void;
  onUpdateClipCellDuration: (clipId: string, cellIndex: number, durationS: number) => void;
  onDuplicateClipCell: (clipId: string, cellIndex: number) => void;
  onDeleteClipCell: (clipId: string, cellIndex: number) => void;
  onRecalcClipCellsToFps: (clipId: string, targetFps: number, selectedIndices?: number[]) => void;
  onUpdateSkill: (patch: Partial<SkillConfig>) => void;
  onUpdateFx: (fxId: string, patch: Partial<FxItem>) => void;
  onUpdateEvent: (evId: string, patch: Partial<TimelineEvent>) => void;
  onDeleteEvent: (evId: string) => void;
  onUpdateGuideConfig: (patch: Partial<WorkshopProject['guides']['config']>) => void;
  onJumpToTime: (t: number, objectId?: string) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  frame,
  width,
  currentTime,
  selectedObjectId,
  selectedFxId,
  selectedClipId,
  selectedEventId,
  onUpdateStage,
  onUpdateObject,
  onUpsertPosKeyframe,
  onUpdatePosKeyframeByIndex,
  onDeletePosKeyframe,
  onUpdateClip,
  onDeleteClip,
  onUpdateClipCellDuration,
  onDuplicateClipCell,
  onDeleteClipCell,
  onRecalcClipCellsToFps,
  onUpdateSkill,
  onUpdateFx,
  onUpdateEvent,
  onDeleteEvent,
  onUpdateGuideConfig,
  onJumpToTime,
}) => {
  const [tab, setTab] = useState<'props' | 'fx_ev' | 'guides'>('props');
  const [selectedCellIdx, setSelectedCellIdx] = useState<number>(0);
  // Double-click inline editors for position keyframe time & (x, y)
  const [editingKp, setEditingKp] = useState<{ idx: number; field: 't' | 'xy' } | null>(null);

  const selObjDef = project.objects.find((o) => o.id === selectedObjectId) ?? null;
  const selObjState = frame.objects.find((o) => o.id === selectedObjectId) ?? null;
  const selClip = project.clips.find((c) => c.id === selectedClipId) ?? null;
  const selFx = project.fx.find((f) => f.id === selectedFxId) ?? null;
  const selEvent = project.events.find((e) => e.id === selectedEventId) ?? null;

  return (
    <aside
      style={{ width }}
      className="flex flex-col h-full min-h-0 bg-[#15181e] border-l border-[#262b35] shrink-0 overflow-hidden"
    >
      {/* Tabs */}
      <div className="flex items-center border-b border-[#262b35] p-1.5 gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setTab('props')}
          className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
            tab === 'props' ? 'bg-[#252a35] text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>属性</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('fx_ev')}
          className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
            tab === 'fx_ev' ? 'bg-[#252a35] text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>特效/事件</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('guides')}
          className={`flex-1 flex items-center justify-center gap-1 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
            tab === 'guides' ? 'bg-[#252a35] text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>辅助功能</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4 text-xs">
        {tab === 'props' && (
          <>
            {/* Selected Object Settings */}
            {selObjDef && selObjState && (
              <section className="space-y-2 pb-3 border-b border-[#262b35]">
                <h3 className="font-medium text-slate-100">对象属性 · {selObjDef.name}</h3>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">当前 X</span>
                    <NumericInput
                      value={Math.round(selObjState.x)}
                      step={1}
                      decimals={0}
                      allowNegative={true}
                      ariaLabel="当前 X"
                      onCommit={(xVal) =>
                        onUpsertPosKeyframe(
                          selObjDef.id,
                          currentTime,
                          xVal,
                          Math.round(selObjState.y)
                        )
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">当前 Y</span>
                    <NumericInput
                      value={Math.round(selObjState.y)}
                      step={1}
                      decimals={0}
                      allowNegative={true}
                      ariaLabel="当前 Y"
                      onCommit={(yVal) =>
                        onUpsertPosKeyframe(
                          selObjDef.id,
                          currentTime,
                          Math.round(selObjState.x),
                          yVal
                        )
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">层级 Z</span>
                    <NumericInput
                      value={selObjDef.z}
                      step={1}
                      decimals={0}
                      allowNegative={true}
                      ariaLabel="层级 Z"
                      onCommit={(v) => onUpdateObject(selObjDef.id, { z: v })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">等比缩放</span>
                    <NumericInput
                      value={selObjDef.scale}
                      min={0.1}
                      max={8}
                      step={0.1}
                      decimals={2}
                      allowNegative={false}
                      ariaLabel="等比缩放"
                      onCommit={(v) => onUpdateObject(selObjDef.id, { scale: v })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">宽 (px · 锁比例)</span>
                    <NumericInput
                      value={Math.round((selObjState.cellWidth || 320) * selObjDef.scale)}
                      min={10}
                      max={4000}
                      step={4}
                      decimals={0}
                      allowNegative={false}
                      ariaLabel="对象宽度"
                      onCommit={(wVal) => {
                        const baseW = Math.max(1, selObjState.cellWidth || 320);
                        onUpdateObject(selObjDef.id, { scale: Math.max(0.1, Math.min(8, Math.round((wVal / baseW) * 1000) / 1000)) });
                      }}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">高 (px · 锁比例)</span>
                    <NumericInput
                      value={Math.round((selObjState.cellHeight || 320) * selObjDef.scale)}
                      min={10}
                      max={4000}
                      step={4}
                      decimals={0}
                      allowNegative={false}
                      ariaLabel="对象高度"
                      onCommit={(hVal) => {
                        const baseH = Math.max(1, selObjState.cellHeight || 320);
                        onUpdateObject(selObjDef.id, { scale: Math.max(0.1, Math.min(8, Math.round((hVal / baseH) * 1000) / 1000)) });
                      }}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1 col-span-2">
                    <span className="text-[11px] text-slate-400">旋转角度 (°)</span>
                    <NumericInput
                      value={selObjDef.rotationDeg ?? 0}
                      min={0}
                      max={360}
                      step={5}
                      decimals={0}
                      allowNegative={true}
                      ariaLabel="旋转角度"
                      onCommit={(deg) => {
                        const normalized = ((deg % 360) + 360) % 360;
                        onUpdateObject(selObjDef.id, { rotationDeg: normalized });
                      }}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(selObjDef.flipY)}
                      onChange={(e) => onUpdateObject(selObjDef.id, { flipY: e.target.checked })}
                      className="accent-blue-500"
                    />
                    <span>垂直反转</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selObjDef.flip}
                      onChange={(e) => onUpdateObject(selObjDef.id, { flip: e.target.checked })}
                      className="accent-blue-500"
                    />
                    <span>水平翻转</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selObjDef.visible}
                      onChange={(e) => onUpdateObject(selObjDef.id, { visible: e.target.checked })}
                      className="accent-blue-500"
                    />
                    <span>可见</span>
                  </label>
                </div>

                {/* Position Keyframes List (Double-click time or XY to edit directly!) */}
                <div className="pt-2 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-400">
                      位置关键帧 <span className="text-slate-500">(双击改时间/坐标)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpsertPosKeyframe(
                          selObjDef.id,
                          currentTime,
                          Math.round(selObjState.x),
                          Math.round(selObjState.y),
                          'linear'
                        )
                      }
                      className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-0.5"
                    >
                      <Plus className="w-3 h-3" />
                      <span>打关键帧</span>
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {(project.tracks[selObjDef.id]?.pos ?? []).map((kp, idx) => {
                      const isEditingT = editingKp?.idx === idx && editingKp.field === 't';
                      const isEditingXY = editingKp?.idx === idx && editingKp.field === 'xy';
                      return (
                        <div
                          key={kp.id ?? idx}
                          className="bg-[#1b1f28] px-2 py-1 rounded text-[11px] space-y-1"
                        >
                          <div className="flex items-center justify-between gap-1 flex-wrap">
                            {isEditingT ? (
                              <NumericInput
                                value={kp.t}
                                min={0}
                                max={project.stage.duration}
                                step={0.05}
                                decimals={4}
                                allowNegative={false}
                                autoFocus
                                ariaLabel={`编辑关键帧 ${idx} 时间`}
                                onCommit={(nextT) =>
                                  onUpdatePosKeyframeByIndex(selObjDef.id, idx, { t: nextT })
                                }
                                onBlurAfterCommit={() => setEditingKp(null)}
                                onCancel={() => setEditingKp(null)}
                                className="w-16 bg-[#0f1217] border border-blue-500 rounded px-1 py-0.5 font-mono-num text-[11px] text-blue-200"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => onJumpToTime(kp.t, selObjDef.id)}
                                onDoubleClick={() => setEditingKp({ idx, field: 't' })}
                                title="单击跳转 · 双击直接修改时间"
                                className="font-mono-num text-blue-300 hover:underline shrink-0"
                              >
                                {kp.t.toFixed(2)}s
                              </button>
                            )}

                            {isEditingXY ? (
                              <div className="flex items-center gap-1">
                                <NumericInput
                                  value={Math.round(kp.x)}
                                  step={1}
                                  decimals={0}
                                  allowNegative={true}
                                  autoFocus
                                  ariaLabel={`编辑关键帧 ${idx} X`}
                                  onCommit={(nextX) =>
                                    onUpdatePosKeyframeByIndex(selObjDef.id, idx, { x: nextX })
                                  }
                                  className="w-12 bg-[#0f1217] border border-cyan-500 rounded px-1 py-0.5 font-mono-num text-[10px] text-cyan-200"
                                />
                                <NumericInput
                                  value={Math.round(kp.y)}
                                  step={1}
                                  decimals={0}
                                  allowNegative={true}
                                  ariaLabel={`编辑关键帧 ${idx} Y`}
                                  onCommit={(nextY) =>
                                    onUpdatePosKeyframeByIndex(selObjDef.id, idx, { y: nextY })
                                  }
                                  onBlurAfterCommit={() => setEditingKp(null)}
                                  onCancel={() => setEditingKp(null)}
                                  className="w-12 bg-[#0f1217] border border-cyan-500 rounded px-1 py-0.5 font-mono-num text-[10px] text-cyan-200"
                                />
                                <button
                                  type="button"
                                  onClick={() => setEditingKp(null)}
                                  className="text-[10px] text-emerald-300 hover:underline px-0.5"
                                >
                                  完成
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onDoubleClick={() => setEditingKp({ idx, field: 'xy' })}
                                title="双击直接修改 (X, Y)"
                                className="font-mono-num text-slate-300 hover:text-cyan-200 shrink-0"
                              >
                                ({Math.round(kp.x)}, {Math.round(kp.y)})
                              </button>
                            )}

                            <select
                              value={kp.easing ?? 'linear'}
                              onChange={(e) =>
                                onUpdatePosKeyframeByIndex(selObjDef.id, idx, {
                                  easing: e.target.value as EasingMode,
                                })
                              }
                              className="bg-[#0f1217] border border-[#2a303d] rounded px-1 py-0.5 text-[10px] text-slate-200"
                            >
                              <option value="linear">线性</option>
                              <option value="easeInOut">缓入缓出</option>
                              <option value="easeOut">缓出</option>
                              <option value="easeIn">缓入</option>
                              <option value="parabola">抛物线</option>
                              <option value="step">阶跃</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => onDeletePosKeyframe(selObjDef.id, idx)}
                              className="text-slate-500 hover:text-red-300"
                              aria-label="删除关键帧"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <span className="text-slate-500 shrink-0">坐标空间</span>
                            <select
                              value={kp.space ?? 'absolute'}
                              onChange={(e) =>
                                onUpdatePosKeyframeByIndex(selObjDef.id, idx, {
                                  space: e.target.value as PosSpace,
                                })
                              }
                              className="flex-1 bg-[#0f1217] border border-[#2a303d] rounded px-1 py-0.5 text-slate-200"
                            >
                              <option value="absolute">绝对</option>
                              <option value="caster_home">施法起点</option>
                              <option value="target_relative">相对目标</option>
                              <option value="attack_end">攻击结束点</option>
                            </select>
                            {kp.space === 'target_relative' && (
                              <NumericInput
                                value={kp.approachDistance ?? project.skill?.dashStopDistance ?? 220}
                                min={0}
                                max={1000}
                                step={10}
                                decimals={0}
                                allowNegative={false}
                                title="距离目标的停距(px)"
                                ariaLabel="停距(px)"
                                onCommit={(v) =>
                                  onUpdatePosKeyframeByIndex(selObjDef.id, idx, {
                                    approachDistance: v,
                                  })
                                }
                                className="w-12 bg-[#0f1217] border border-[#2a303d] rounded px-1 py-0.5 font-mono-num text-right"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}


            {/* Selected Clip Settings */}
            {selClip && (
              <section className="space-y-2 pb-3 border-b border-[#262b35]">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium text-blue-300">当前动作片段</h3>
                  <button
                    type="button"
                    onClick={() => onDeleteClip(selClip.id)}
                    className="text-slate-400 hover:text-red-300 p-1"
                    title="删除片段"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">动作</span>
                    <select
                      value={selClip.action}
                      onChange={(e) => onUpdateClip(selClip.id, { action: e.target.value })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 text-xs text-slate-100"
                    >
                      {Object.keys(
                        project.assets[
                          project.objects.find((o) => o.id === selClip.object)?.asset ?? ''
                        ]?.actions ?? {}
                      ).map((act) => (
                        <option key={act} value={act}>
                          {act}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">采样模式</span>
                    <select
                      value={selClip.frame_mode}
                      onChange={(e) =>
                        onUpdateClip(selClip.id, {
                          frame_mode: e.target.value as TimelineClip['frame_mode'],
                        })
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 text-xs text-slate-100"
                    >
                      <option value="cell_durations">按逐格时长</option>
                      <option value="source_fps">按源帧率 (兼容)</option>
                      <option value="fit_clip">拉伸填满</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">开始 (秒)</span>
                    <NumericInput
                      value={selClip.t0}
                      min={0}
                      max={Math.max(0, selClip.t1 - 0.01)}
                      step={0.05}
                      decimals={4}
                      allowNegative={false}
                      ariaLabel="片段开始时间(秒)"
                      onCommit={(v) => onUpdateClip(selClip.id, { t0: v })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">结束 (秒)</span>
                    <NumericInput
                      value={selClip.t1}
                      min={Math.min(project.stage.duration, selClip.t0 + 0.01)}
                      max={project.stage.duration}
                      step={0.05}
                      decimals={4}
                      allowNegative={false}
                      ariaLabel="片段结束时间(秒)"
                      onCommit={(v) => onUpdateClip(selClip.id, { t1: v })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">源 FPS</span>
                    <NumericInput
                      value={selClip.fps}
                      min={1}
                      max={120}
                      step={1}
                      decimals={0}
                      allowNegative={false}
                      ariaLabel="片段源FPS"
                      onCommit={(v) => onUpdateClip(selClip.id, { fps: v })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">播放速度</span>
                    <NumericInput
                      value={selClip.speed}
                      min={0.1}
                      max={10}
                      step={0.05}
                      decimals={2}
                      allowNegative={false}
                      ariaLabel="片段播放速度"
                      onCommit={(v) => onUpdateClip(selClip.id, { speed: v })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                </div>
                <div className="flex items-center gap-4 pt-1">
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selClip.loop}
                      onChange={(e) => onUpdateClip(selClip.id, { loop: e.target.checked })}
                      className="accent-blue-500"
                    />
                    <span>循环播放</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selClip.holdLastFrame}
                      onChange={(e) =>
                        onUpdateClip(selClip.id, { holdLastFrame: e.target.checked })
                      }
                      className="accent-blue-500"
                    />
                    <span>末帧定格</span>
                  </label>
                </div>

                {/* Per-Cell Real-Time Duration Editor */}
                {(() => {
                  const clipObj = project.objects.find((o) => o.id === selClip.object);
                  const clipAssetId = clipObj?.asset ?? '';
                  const clipActDef = project.assets[clipAssetId]?.actions[selClip.action];
                  const cells =
                    selClip.cells && selClip.cells.length > 0
                      ? selClip.cells
                      : normalizeActionCells(clipActDef);
                  if (cells.length === 0) return null;
                  const totalS =
                    selClip.cells && selClip.cells.length > 0
                      ? selClip.cells.reduce((acc, c) => acc + c.duration_s, 0)
                      : getActionTotalDurationS(clipActDef);
                  const previewFps = project.stage.fps || 30;
                  const activeCellIdx =
                    selObjState?.actionName === selClip.action
                      ? selObjState.sourceCellIndex ?? 0
                      : selectedCellIdx;
                  const defaultDur = Math.round((1 / Math.max(1, previewFps)) * 10000) / 10000;
                  return (
                    <div
                      className="mt-2 pt-2 border-t border-[#262b35] space-y-1.5"
                      data-testid="cell-duration-editor"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-medium text-emerald-300">
                          逐格时长 ({cells.length} 格)
                        </span>
                        <span
                          className="text-[10px] font-mono-num text-emerald-200"
                          data-testid="action-total-seconds"
                        >
                          总长 {totalS.toFixed(4)}s
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        切换预览 FPS 不改已有时长；回车或失焦生效。
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onRecalcClipCellsToFps(selClip.id, previewFps, [
                              Math.min(cells.length - 1, Math.max(0, selectedCellIdx)),
                            ])
                          }
                          className="flex-1 py-1 px-1.5 rounded bg-[#1f2530] hover:bg-[#2a3342] text-[10px] text-slate-200 border border-[#2d3646]"
                          title={`将选中格 #${selectedCellIdx} 设为 ${defaultDur}s (1/${previewFps})`}
                        >
                          选中格设为 1/{previewFps}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRecalcClipCellsToFps(selClip.id, previewFps)}
                          className="flex-1 py-1 px-1.5 rounded bg-[#1f2530] hover:bg-amber-900/40 text-[10px] text-amber-200 border border-[#3a3642]"
                          title={`显式重置全部格时长为 ${defaultDur}s (1/${previewFps})`}
                        >
                          全部按 {previewFps}fps 重算
                        </button>
                      </div>
                      <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                        {cells.map((cell, idx) => {
                          const isCurrent = idx === activeCellIdx;
                          const isSelected = idx === selectedCellIdx;
                          return (
                            <div
                              key={cell.id}
                              onClick={() => setSelectedCellIdx(idx)}
                              className={`flex items-center gap-1 px-1.5 py-1 rounded text-[10px] border cursor-pointer ${
                                isSelected
                                  ? 'bg-emerald-950/50 border-emerald-500/50 text-white'
                                  : isCurrent
                                  ? 'bg-blue-950/40 border-blue-500/40 text-blue-100'
                                  : 'bg-[#191d26] border-transparent text-slate-300'
                              }`}
                            >
                              <span className="font-mono-num w-12 shrink-0">
                                #{idx}·{cell.frame}
                              </span>
                              <NumericInput
                                value={cell.duration_s}
                                min={0.001}
                                step={0.01}
                                decimals={6}
                                allowNegative={false}
                                ariaLabel={`第 ${idx} 格时长(秒)`}
                                onCommit={(v) => onUpdateClipCellDuration(selClip.id, idx, v)}
                                className="flex-1 min-w-[84px] bg-[#0f1217] border border-[#2a303d] rounded px-1.5 py-0.5 font-mono-num text-right text-emerald-200"
                              />
                              <span className="text-slate-400 font-mono-num shrink-0">s</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDuplicateClipCell(selClip.id, idx);
                                  setSelectedCellIdx(idx + 1);
                                }}
                                className="p-0.5 text-slate-400 hover:text-cyan-300 ml-auto"
                                title="复制此格（含画面引用与时长）"
                                aria-label={`复制第 ${idx} 格`}
                              >
                                <Copy className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={cells.length <= 1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteClipCell(selClip.id, idx);
                                  setSelectedCellIdx(Math.max(0, idx - 1));
                                }}
                                className="p-0.5 text-slate-500 hover:text-red-300 disabled:opacity-30"
                                title="删除此格"
                                aria-label={`删除第 ${idx} 格`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
              </section>
            )}

          </>
        )}

        {tab === 'fx_ev' && (
          <>
            {/* Selected FX / Projectile */}
            {selFx ? (
              <section className="space-y-2 pb-3 border-b border-[#262b35]">
                <h3 className="font-medium text-amber-300">特效 / 投射物 · {selFx.name}</h3>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 col-span-2">
                    <span className="text-[11px] text-slate-400">绑定空间</span>
                    <select
                      value={selFx.space}
                      onChange={(e) => {
                        const space = e.target.value as FxSpace;
                        onUpdateFx(selFx.id, {
                          space,
                          trajectory:
                            space === 'projectile' && !selFx.trajectory
                              ? {
                                  a: [400, 356],
                                  h: [640, 230],
                                  c: [880, 360],
                                  tf: round4(Math.max(0.2, selFx.t1 - selFx.t0)),
                                }
                              : selFx.trajectory,
                        });
                      }}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 text-slate-100"
                    >
                      <option value="world">世界坐标 (world · 绝对)</option>
                      <option value="caster">施法者位置 (caster)</option>
                      <option value="hit_point">命中点 (hit_point)</option>
                      <option value="target">目标位置 (target)</option>
                      <option value="object">跟随对象 (object)</option>
                      <option value="projectile">抛物线投射 (projectile)</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">起始时间 (s)</span>
                    <NumericInput
                      value={selFx.t0}
                      min={0}
                      max={Math.max(0, selFx.t1 - 0.05)}
                      step={0.05}
                      decimals={4}
                      allowNegative={false}
                      ariaLabel="特效起始时间"
                      onCommit={(t0) =>
                        onUpdateFx(selFx.id, {
                          t0,
                          trajectory: selFx.trajectory
                            ? { ...selFx.trajectory, tf: round4(Math.max(0.05, selFx.t1 - t0)) }
                            : undefined,
                        })
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">消失时间 (s)</span>
                    <NumericInput
                      value={selFx.t1}
                      min={selFx.t0 + 0.05}
                      max={project.stage.duration}
                      step={0.05}
                      decimals={4}
                      allowNegative={false}
                      ariaLabel="特效消失时间"
                      onCommit={(t1) =>
                        onUpdateFx(selFx.id, {
                          t1,
                          trajectory: selFx.trajectory
                            ? { ...selFx.trajectory, tf: round4(Math.max(0.05, t1 - selFx.t0)) }
                            : undefined,
                        })
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                </div>

                <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={Boolean(selFx.detachOnSpawn)}
                    onChange={(e) => onUpdateFx(selFx.id, { detachOnSpawn: e.target.checked })}
                    className="accent-amber-500"
                  />
                  <span>生成后脱离源角色</span>
                </label>

                {selFx.space === 'projectile' &&
                  selFx.trajectory &&
                  (() => {
                    const traj = selFx.trajectory;
                    const ball = computeParabolaBallistics(traj);
                    return (
                      <div className="mt-2 pt-2 border-t border-[#262b35] space-y-2">
                        <div className="text-[11px] text-amber-300">
                          A-H-C 抛物线参数（可在舞台直接拖点）
                        </div>
                        {(['a', 'h', 'c'] as const).map((ptKey) => (
                          <div key={ptKey} className="grid grid-cols-3 gap-1.5 items-center">
                            <span className="text-[11px] text-slate-400">
                              {ptKey === 'a' ? 'A 起点' : ptKey === 'h' ? 'H 顶点' : 'C 终点'}
                            </span>
                            <NumericInput
                              value={traj[ptKey][0]}
                              step={1}
                              decimals={0}
                              allowNegative={true}
                              ariaLabel={`${ptKey} X`}
                              onCommit={(vx) =>
                                onUpdateFx(selFx.id, {
                                  trajectory: { ...traj, [ptKey]: [vx, traj[ptKey][1]] },
                                })
                              }
                              className="bg-[#0f1217] border border-[#2a303d] rounded px-1.5 py-0.5 font-mono-num text-[11px]"
                            />
                            <NumericInput
                              value={traj[ptKey][1]}
                              step={1}
                              decimals={0}
                              allowNegative={true}
                              ariaLabel={`${ptKey} Y`}
                              onCommit={(vy) =>
                                onUpdateFx(selFx.id, {
                                  trajectory: { ...traj, [ptKey]: [traj[ptKey][0], vy] },
                                })
                              }
                              className="bg-[#0f1217] border border-[#2a303d] rounded px-1.5 py-0.5 font-mono-num text-[11px]"
                            />
                          </div>
                        ))}
                        <div className="bg-[#11141a] border border-[#242a35] rounded p-2 text-[10px] font-mono-num text-slate-300 space-y-0.5">
                          <div>tf: {traj.tf.toFixed(3)}s</div>
                          <div>
                            vx: {ball.vx} px/s · vy: {ball.vy} px/s
                          </div>
                          <div>g: {ball.g} px/s²</div>
                        </div>
                      </div>
                    );
                  })()}
              </section>
            ) : (
              <div className="text-[11px] text-slate-500 border border-dashed border-[#2a303d] rounded p-2.5">
                在左侧对象面板或舞台点击特效 / 投射物，即可编辑绑定空间与抛物线参数。
              </div>
            )}

            {/* Selected Event Marker */}
            {selEvent && (
              <section className="space-y-2 pb-3 border-b border-[#262b35]">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium text-rose-300">事件标记</h3>
                  <button
                    type="button"
                    onClick={() => onDeleteEvent(selEvent.id)}
                    className="text-slate-400 hover:text-red-300 p-1"
                    title="删除事件"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">类型</span>
                    <select
                      value={selEvent.type}
                      onChange={(e) =>
                        onUpdateEvent(selEvent.id, { type: e.target.value as EventType })
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 text-slate-100"
                    >
                      <option value="hit">命中 (hit)</option>
                      <option value="hurt">受击 (hurt)</option>
                      <option value="fx_trigger">特效触发</option>
                      <option value="camera_shake">镜头振动</option>
                      <option value="hitstop">停帧 (hitstop)</option>
                      <option value="flash">受击闪白</option>
                      <option value="note">备注标记</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">时间 (s)</span>
                    <NumericInput
                      value={selEvent.t}
                      min={0}
                      max={project.stage.duration}
                      step={0.033}
                      decimals={4}
                      allowNegative={false}
                      ariaLabel="事件时间(s)"
                      onCommit={(t) => onUpdateEvent(selEvent.id, { t })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">持续时长 (s)</span>
                    <NumericInput
                      value={selEvent.duration ?? 0.15}
                      min={0}
                      max={10}
                      step={0.02}
                      decimals={3}
                      allowNegative={false}
                      ariaLabel="事件持续时长"
                      onCommit={(d) => onUpdateEvent(selEvent.id, { duration: d })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">强度</span>
                    <NumericInput
                      value={selEvent.intensity ?? 8}
                      step={1}
                      decimals={0}
                      allowNegative={false}
                      ariaLabel="事件强度"
                      onCommit={(v) => onUpdateEvent(selEvent.id, { intensity: v })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1 col-span-2">
                    <span className="text-[11px] text-slate-400">说明</span>
                    <input
                      type="text"
                      value={selEvent.note ?? ''}
                      onChange={(e) => onUpdateEvent(selEvent.id, { note: e.target.value })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1"
                    />
                  </label>
                </div>
              </section>
            )}

            {/* Complete Event List */}
            <section className="space-y-1.5 pb-3 border-b border-[#262b35]">
              <h3 className="font-medium text-slate-300">全部事件 ({project.events.length})</h3>
              <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                {[...project.events]
                  .sort((a, b) => a.t - b.t)
                  .map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => onJumpToTime(ev.t, ev.target)}
                      className={`w-full text-left px-2 py-1 rounded border text-[11px] flex items-center justify-between gap-2 transition-colors ${
                        selectedEventId === ev.id
                          ? 'bg-rose-600/20 border-rose-500/50 text-white'
                          : 'bg-[#1a1f28] border-transparent hover:border-[#2d3544] text-slate-300'
                      }`}
                    >
                      <span className="truncate">{ev.note || ev.type}</span>
                      <span className="font-mono-num text-rose-300 shrink-0">
                        {ev.t.toFixed(2)}s
                      </span>
                    </button>
                  ))}
              </div>
            </section>

            {/* Skill & Relative Target Config */}
            {project.skill && (
              <section className="space-y-2" data-testid="skill-config-panel">
                <h3 className="font-medium text-cyan-300">技能与相对目标（Godot 协议）</h3>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 col-span-2">
                    <span className="text-[11px] text-slate-400">技能名称</span>
                    <input
                      type="text"
                      value={project.skill.name}
                      onChange={(e) => onUpdateSkill({ name: e.target.value })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 text-[11px]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">施法者 (caster)</span>
                    <select
                      value={project.skill.casterObjectId}
                      onChange={(e) => onUpdateSkill({ casterObjectId: e.target.value })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-1.5 py-1 text-[11px]"
                    >
                      {project.objects.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">目标 (target)</span>
                    <select
                      value={project.skill.targetObjectId}
                      onChange={(e) => onUpdateSkill({ targetObjectId: e.target.value })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-1.5 py-1 text-[11px]"
                    >
                      {project.objects.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">冲刺停距 (px)</span>
                    <NumericInput
                      value={project.skill.dashStopDistance}
                      min={0}
                      max={800}
                      step={10}
                      decimals={0}
                      allowNegative={false}
                      ariaLabel="冲刺停距(px)"
                      onCommit={(v) => onUpdateSkill({ dashStopDistance: v })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num text-[11px]"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">回位曲线</span>
                    <select
                      value={project.skill.returnConfig.easing}
                      onChange={(e) =>
                        onUpdateSkill({
                          returnConfig: {
                            ...project.skill!.returnConfig,
                            easing: e.target.value as EasingMode,
                          },
                        })
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-1.5 py-1 text-[11px]"
                    >
                      <option value="parabola">抛物线跳回</option>
                      <option value="linear">直线走回</option>
                      <option value="easeInOut">缓入缓出</option>
                    </select>
                  </label>
                </div>
                <div className="bg-[#11141a] border border-[#242a35] rounded p-2 text-[10px] font-mono-num text-slate-300 space-y-0.5">
                  <div>
                    回位规则：{project.skill.returnConfig.from} → {project.skill.returnConfig.to}
                  </div>
                  <div>
                    时间：{project.skill.returnConfig.t0.toFixed(2)}s –{' '}
                    {project.skill.returnConfig.t1.toFixed(2)}s
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-[10px] text-slate-400">
                    技能阶段 ({project.skill.phases.length})
                  </div>
                  {project.skill.phases.map((ph) => (
                    <button
                      key={ph.id}
                      type="button"
                      onClick={() => onJumpToTime(ph.t0)}
                      className="w-full flex items-center justify-between px-2 py-1 rounded bg-[#191d26] hover:bg-[#232938] text-[10px]"
                    >
                      <span className="text-slate-200">{ph.name}</span>
                      <span className="font-mono-num text-cyan-300">
                        {ph.t0.toFixed(2)}–{ph.t1.toFixed(2)}s
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {tab === 'guides' && (
          <div className="space-y-4">
            {/* Stage Global Config (moved into 辅助功能) */}
            <section className="space-y-2 pb-3 border-b border-[#262b35]">
              <h3 className="font-medium text-slate-200">
                舞台参数 ({project.stage.width}×{project.stage.height})
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">总时长 (秒)</span>
                  <NumericInput
                    value={project.stage.duration}
                    min={1}
                    max={120}
                    step={0.5}
                    decimals={2}
                    allowNegative={false}
                    ariaLabel="舞台总时长(秒)"
                    onCommit={(v) => onUpdateStage({ duration: v })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">中心 CENTER_X</span>
                  <NumericInput
                    value={project.stage.center_x}
                    step={1}
                    decimals={0}
                    allowNegative={true}
                    ariaLabel="中心 X"
                    onCommit={(v) => onUpdateStage({ center_x: v })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">前排地线 Y1</span>
                  <NumericInput
                    value={project.stage.ground_y}
                    step={1}
                    decimals={0}
                    allowNegative={true}
                    ariaLabel="前排地线 Y1"
                    onCommit={(v) => onUpdateStage({ ground_y: v })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">后排地线 Y2</span>
                  <NumericInput
                    value={project.stage.ground_y_2 ?? 500}
                    step={1}
                    decimals={0}
                    allowNegative={true}
                    ariaLabel="后排地线 Y2"
                    onCommit={(v) => onUpdateStage({ ground_y_2: v })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                  />
                </label>
                <label className="space-y-1 col-span-2">
                  <span className="text-[11px] text-slate-400">预览/默认 FPS</span>
                  <select
                    value={project.stage.fps}
                    onChange={(e) => onUpdateStage({ fps: Number(e.target.value) || 30 })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num text-slate-100"
                  >
                    {[6, 12, 24, 30, 60].map((v) => (
                      <option key={v} value={v}>
                        {v} fps
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="text-[10px] text-slate-500 leading-relaxed">
                默认前排 620、后排 500；修改预览帧率不影响已有格时长。
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="font-medium text-slate-200">舞台辅助线开关</h3>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-300">
                {(
                  [
                    ['showGround', `双地线 (${project.stage.ground_y}/${project.stage.ground_y_2 ?? 500})`],
                    ['showCenterLine', `中心线 (x=${project.stage.center_x})`],
                    ['showRuler', '高度尺'],
                    ['showRangeLine', '初始点位'],
                    ['showParabola', 'A-H-C 抛物线'],
                    ['showLabels', '文字标注'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={project.guides.config[key]}
                      onChange={(e) => onUpdateGuideConfig({ [key]: e.target.checked })}
                      className="accent-blue-500"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
              <label className="block space-y-1 pt-1">
                <span className="text-[11px] text-slate-400">线宽 (px)</span>
                <NumericInput
                  value={project.guides.config.lineWidth}
                  min={1}
                  max={6}
                  step={0.5}
                  decimals={1}
                  allowNegative={false}
                  ariaLabel="辅助线线宽"
                  onCommit={(v) => onUpdateGuideConfig({ lineWidth: v })}
                  className="w-28 bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num text-[11px]"
                />
              </label>
            </section>
          </div>
        )}
      </div>
    </aside>
  );
};
