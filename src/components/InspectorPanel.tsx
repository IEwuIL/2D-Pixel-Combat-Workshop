import React, { useState } from 'react';
import {
  AlertTriangle,
  Copy,
  RotateCcw,
  Plus,
  Trash2,
  Crosshair,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type {
  EasingMode,
  EvaluatedStageFrame,
  EventType,
  FxItem,
  FxSpace,
  TimelineClip,
  TimelineEvent,
  WorkshopProject,
} from '../types/project';
import { computeParabolaBallistics, round4 } from '../core/evaluator';

interface InspectorPanelProps {
  project: WorkshopProject;
  frame: EvaluatedStageFrame;
  currentTime: number;
  selectedObjectId: string | null;
  selectedFxId: string | null;
  selectedClipId: string | null;
  selectedEventId: string | null;
  anchorIssues: Array<{
    key: string;
    objectId: string;
    objectName: string;
    assetId: string;
    actionName: string;
    sourceFrame: number;
    firstTime: number;
    status: 'missing' | 'suspect' | 'fallback';
    reason: string;
  }>;
  onUpdateStage: (patch: Partial<WorkshopProject['stage']>) => void;
  onUpdateObject: (id: string, patch: Partial<WorkshopProject['objects'][number]>) => void;
  onUpsertPosKeyframe: (objId: string, t: number, x: number, y: number, easing?: EasingMode, apexOffset?: number) => void;
  onDeletePosKeyframe: (objId: string, index: number) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onDeleteClip: (clipId: string) => void;
  onUpdateFx: (fxId: string, patch: Partial<FxItem>) => void;
  onUpdateEvent: (evId: string, patch: Partial<TimelineEvent>) => void;
  onDeleteEvent: (evId: string) => void;
  onUpdateGuideConfig: (patch: Partial<WorkshopProject['guides']['config']>) => void;
  onUpdateManualYFix: (assetId: string, actionName: string, frameIdx: number, yFix: number) => void;
  onResetManualFrame: (assetId: string, actionName: string, frameIdx: number) => void;
  onCopyManualToNeighbor: (scope: 'next' | 'all') => void;
  onJumpToTime: (t: number, objectId?: string) => void;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  frame,
  currentTime,
  selectedObjectId,
  selectedFxId,
  selectedClipId,
  selectedEventId,
  anchorIssues,
  onUpdateStage,
  onUpdateObject,
  onUpsertPosKeyframe,
  onDeletePosKeyframe,
  onUpdateClip,
  onDeleteClip,
  onUpdateFx,
  onUpdateEvent,
  onDeleteEvent,
  onUpdateGuideConfig,
  onUpdateManualYFix,
  onResetManualFrame,
  onCopyManualToNeighbor,
  onJumpToTime,
}) => {
  const [tab, setTab] = useState<'props' | 'fx_ev' | 'guides'>('props');

  const selObjDef = project.objects.find((o) => o.id === selectedObjectId) ?? null;
  const selObjState = frame.objects.find((o) => o.id === selectedObjectId) ?? null;
  const selClip = project.clips.find((c) => c.id === selectedClipId) ?? null;
  const selFx = project.fx.find((f) => f.id === selectedFxId) ?? null;
  const selEvent = project.events.find((e) => e.id === selectedEventId) ?? null;

  const manualEntry =
    selObjState && selObjState.actionName
      ? project.guides.manual[selObjState.assetId]?.[selObjState.actionName]?.[String(selObjState.sourceFrame)]
      : undefined;

  return (
    <aside className="flex flex-col h-full min-h-0 bg-[#15181e] border-l border-[#262b35] w-[296px] shrink-0">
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
          <Crosshair className="w-3.5 h-3.5" />
          <span>锚点/辅助</span>
          {anchorIssues.length > 0 && (
            <span className="text-[10px] font-mono-num text-amber-400">({anchorIssues.length})</span>
          )}
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4 text-xs">
        {tab === 'props' && (
          <>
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
                      <option value="source_fps">按源 fps (推荐)</option>
                      <option value="fit_clip">拉伸填满片段</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">开始 (秒)</span>
                    <input
                      type="number"
                      step={0.05}
                      value={selClip.t0}
                      onChange={(e) =>
                        onUpdateClip(selClip.id, {
                          t0: Math.max(0, Math.min(selClip.t1 - 0.05, Number(e.target.value))),
                        })
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">结束 (秒)</span>
                    <input
                      type="number"
                      step={0.05}
                      value={selClip.t1}
                      onChange={(e) =>
                        onUpdateClip(selClip.id, {
                          t1: Math.min(
                            project.stage.duration,
                            Math.max(selClip.t0 + 0.05, Number(e.target.value))
                          ),
                        })
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">源 FPS</span>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={selClip.fps}
                      onChange={(e) => onUpdateClip(selClip.id, { fps: Number(e.target.value) || 30 })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">播放速度</span>
                    <input
                      type="number"
                      step={0.05}
                      min={0.1}
                      max={4}
                      value={selClip.speed}
                      onChange={(e) => onUpdateClip(selClip.id, { speed: Math.max(0.1, Number(e.target.value) || 1) })}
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
                      onChange={(e) => onUpdateClip(selClip.id, { holdLastFrame: e.target.checked })}
                      className="accent-blue-500"
                    />
                    <span>末帧定格</span>
                  </label>
                </div>
              </section>
            )}

            {/* Selected Object Settings */}
            {selObjDef && selObjState && (
              <section className="space-y-2 pb-3 border-b border-[#262b35]">
                <h3 className="font-medium text-slate-100">对象属性 · {selObjDef.name}</h3>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">当前 X</span>
                    <input
                      type="number"
                      value={Math.round(selObjState.x)}
                      onChange={(e) =>
                        onUpsertPosKeyframe(selObjDef.id, currentTime, Number(e.target.value), Math.round(selObjState.y))
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">当前 Y</span>
                    <input
                      type="number"
                      value={Math.round(selObjState.y)}
                      onChange={(e) =>
                        onUpsertPosKeyframe(selObjDef.id, currentTime, Math.round(selObjState.x), Number(e.target.value))
                      }
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">层级 Z</span>
                    <input
                      type="number"
                      value={selObjDef.z}
                      onChange={(e) => onUpdateObject(selObjDef.id, { z: Number(e.target.value) })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">等比缩放</span>
                    <input
                      type="number"
                      step={0.5}
                      min={0.5}
                      max={3}
                      value={selObjDef.scale}
                      onChange={(e) => onUpdateObject(selObjDef.id, { scale: Math.max(0.5, Number(e.target.value) || 1) })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                </div>
                <div className="flex items-center gap-4 pt-1">
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selObjDef.flip}
                      onChange={(e) => onUpdateObject(selObjDef.id, { flip: e.target.checked })}
                      className="accent-blue-500"
                    />
                    <span>默认翻转</span>
                  </label>
                  <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selObjDef.visible}
                      onChange={(e) => onUpdateObject(selObjDef.id, { visible: e.target.checked })}
                      className="accent-blue-500"
                    />
                    <span>初始可见</span>
                  </label>
                </div>

                {/* Position Keyframes List */}
                <div className="pt-2 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-400">位置关键帧</span>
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
                      <span>在 {currentTime.toFixed(2)}s 打关键帧</span>
                    </button>
                  </div>
                  <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                    {(project.tracks[selObjDef.id]?.pos ?? []).map((kp, idx) => (
                      <div
                        key={kp.id ?? idx}
                        className="flex items-center justify-between gap-1 bg-[#1b1f28] px-2 py-1 rounded text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => onJumpToTime(kp.t, selObjDef.id)}
                          className="font-mono-num text-blue-300 hover:underline shrink-0"
                        >
                          {kp.t.toFixed(2)}s
                        </button>
                        <span className="font-mono-num text-slate-300 shrink-0">
                          ({Math.round(kp.x)}, {Math.round(kp.y)})
                        </span>
                        <select
                          value={kp.easing ?? 'linear'}
                          onChange={(e) =>
                            onUpsertPosKeyframe(
                              selObjDef.id,
                              kp.t,
                              kp.x,
                              kp.y,
                              e.target.value as EasingMode,
                              kp.apexOffset
                            )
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
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* Stage Global Config */}
            <section className="space-y-2">
              <h3 className="font-medium text-slate-200">舞台参数 (1280×720 / 30fps)</h3>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">总时长 (秒)</span>
                  <input
                    type="number"
                    step={0.5}
                    min={2}
                    max={60}
                    value={project.stage.duration}
                    onChange={(e) => onUpdateStage({ duration: Math.max(2, Math.min(60, Number(e.target.value) || 10.5)) })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">地线 GROUND_Y</span>
                  <input
                    type="number"
                    value={project.stage.ground_y}
                    onChange={(e) => onUpdateStage({ ground_y: Number(e.target.value) || 452 })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">中心 CENTER_X</span>
                  <input
                    type="number"
                    value={project.stage.center_x}
                    onChange={(e) => onUpdateStage({ center_x: Number(e.target.value) || 640 })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">成片 FPS</span>
                  <input
                    type="number"
                    value={project.stage.fps}
                    onChange={(e) => onUpdateStage({ fps: Math.max(15, Math.min(60, Number(e.target.value) || 30)) })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                  />
                </label>
              </div>
            </section>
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
                    <span className="text-[11px] text-slate-400">绑定空间（防特效跟着后撤角色走）</span>
                    <select
                      value={selFx.space}
                      onChange={(e) => {
                        const space = e.target.value as FxSpace;
                        onUpdateFx(selFx.id, {
                          space,
                          trajectory:
                            space === 'projectile' && !selFx.trajectory
                              ? { a: [400, 356], h: [640, 230], c: [880, 360], tf: round4(Math.max(0.2, selFx.t1 - selFx.t0)) }
                              : selFx.trajectory,
                        });
                      }}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 text-slate-100"
                    >
                      <option value="world">世界坐标 (world)</option>
                      <option value="hit_point">命中点 (hit_point)</option>
                      <option value="target">目标位置 (target)</option>
                      <option value="object">跟随对象 (object)</option>
                      <option value="projectile">抛物线投射 (projectile)</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">起始时间 (s)</span>
                    <input
                      type="number"
                      step={0.05}
                      value={selFx.t0}
                      onChange={(e) => {
                        const t0 = Math.max(0, Number(e.target.value));
                        onUpdateFx(selFx.id, {
                          t0,
                          trajectory: selFx.trajectory
                            ? { ...selFx.trajectory, tf: round4(Math.max(0.05, selFx.t1 - t0)) }
                            : undefined,
                        });
                      }}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">消失时间 (s)</span>
                    <input
                      type="number"
                      step={0.05}
                      value={selFx.t1}
                      onChange={(e) => {
                        const t1 = Math.max(selFx.t0 + 0.05, Number(e.target.value));
                        onUpdateFx(selFx.id, {
                          t1,
                          trajectory: selFx.trajectory
                            ? { ...selFx.trajectory, tf: round4(Math.max(0.05, t1 - selFx.t0)) }
                            : undefined,
                        });
                      }}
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
                  <span>生成后脱离源角色（推荐）</span>
                </label>

                {selFx.space === 'projectile' && selFx.trajectory && (() => {
                  const traj = selFx.trajectory;
                  const ball = computeParabolaBallistics(traj);
                  return (
                    <div className="mt-2 pt-2 border-t border-[#262b35] space-y-2">
                      <div className="text-[11px] text-amber-300">A-H-C 抛物线参数（可在舞台直接拖点）</div>
                      {(['a', 'h', 'c'] as const).map((ptKey) => (
                        <div key={ptKey} className="grid grid-cols-3 gap-1.5 items-center">
                          <span className="text-[11px] text-slate-400">
                            {ptKey === 'a' ? 'A 起点' : ptKey === 'h' ? 'H 顶点' : 'C 终点'}
                          </span>
                          <input
                            type="number"
                            value={traj[ptKey][0]}
                            onChange={(e) =>
                              onUpdateFx(selFx.id, {
                                trajectory: { ...traj, [ptKey]: [Number(e.target.value), traj[ptKey][1]] },
                              })
                            }
                            className="bg-[#0f1217] border border-[#2a303d] rounded px-1.5 py-0.5 font-mono-num text-[11px]"
                          />
                          <input
                            type="number"
                            value={traj[ptKey][1]}
                            onChange={(e) =>
                              onUpdateFx(selFx.id, {
                                trajectory: { ...traj, [ptKey]: [traj[ptKey][0], Number(e.target.value)] },
                              })
                            }
                            className="bg-[#0f1217] border border-[#2a303d] rounded px-1.5 py-0.5 font-mono-num text-[11px]"
                          />
                        </div>
                      ))}
                      <div className="bg-[#11141a] border border-[#242a35] rounded p-2 text-[10px] font-mono-num text-slate-300 space-y-0.5">
                        <div>tf: {traj.tf.toFixed(3)}s</div>
                        <div>vx: {ball.vx} px/s · vy: {ball.vy} px/s</div>
                        <div>g: {ball.g} px/s²</div>
                      </div>
                    </div>
                  );
                })()}
              </section>
            ) : (
              <div className="text-[11px] text-slate-500 border border-dashed border-[#2a303d] rounded p-2.5">
                在左侧对象树或舞台点击一个特效 / 投射物，即可编辑绑定空间与 A-H-C 抛物线参数。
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
                      onChange={(e) => onUpdateEvent(selEvent.id, { type: e.target.value as EventType })}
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
                    <input
                      type="number"
                      step={0.033}
                      value={selEvent.t}
                      onChange={(e) => onUpdateEvent(selEvent.id, { t: Math.max(0, Number(e.target.value)) })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">持续时长 (s)</span>
                    <input
                      type="number"
                      step={0.02}
                      value={selEvent.duration ?? 0.15}
                      onChange={(e) => onUpdateEvent(selEvent.id, { duration: Math.max(0, Number(e.target.value)) })}
                      className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[11px] text-slate-400">强度</span>
                    <input
                      type="number"
                      step={1}
                      value={selEvent.intensity ?? 8}
                      onChange={(e) => onUpdateEvent(selEvent.id, { intensity: Number(e.target.value) })}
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

            {/* Complete Event List (ensures simultaneous events are always individually selectable) */}
            <section className="space-y-1.5">
              <h3 className="font-medium text-slate-300">全部事件 ({project.events.length})</h3>
              <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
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
                      <span className="font-mono-num text-rose-300 shrink-0">{ev.t.toFixed(2)}s</span>
                    </button>
                  ))}
              </div>
            </section>
          </>
        )}

        {tab === 'guides' && (
          <>
            {/* Selected Object Frame Anchor Patching Status */}
            {selObjState && selObjState.actionName && (
              <section className="space-y-2 pb-3 border-b border-[#262b35]">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium text-cyan-300">当前帧锚点状态</h3>
                  <span
                    className={`text-[10px] font-mono-num ${
                      selObjState.guideStatus === 'manual'
                        ? 'text-emerald-400'
                        : selObjState.guideStatus === 'ok'
                        ? 'text-cyan-300'
                        : 'text-amber-400'
                    }`}
                  >
                    {selObjState.guideStatus === 'manual'
                      ? '已手补'
                      : selObjState.guideStatus === 'ok'
                      ? '自动正常'
                      : '需人工补点'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 font-mono-num">
                  {selObjState.assetId} / {selObjState.actionName} · 源帧 #{selObjState.sourceFrame}
                </div>
                {selObjState.guideReason && (
                  <div className="p-2 rounded bg-amber-950/40 border border-amber-500/25 text-[11px] text-amber-200">
                    {selObjState.guideReason}
                  </div>
                )}

                <label className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">单帧 Y 修正 (y_fix)</span>
                  <input
                    type="number"
                    value={manualEntry?.y_fix ?? selObjState.yFix}
                    onChange={(e) =>
                      onUpdateManualYFix(
                        selObjState.assetId,
                        selObjState.actionName!,
                        selObjState.sourceFrame,
                        Number(e.target.value) || 0
                      )
                    }
                    className="w-24 bg-[#0f1217] border border-[#2a303d] rounded px-2 py-0.5 font-mono-num text-right"
                  />
                </label>

                <div className="flex items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onCopyManualToNeighbor('next')}
                    className="flex-1 flex items-center justify-center gap-1 py-1 text-[11px] bg-[#222834] hover:bg-[#2c3444] rounded text-slate-200"
                  >
                    <Copy className="w-3 h-3" />
                    <span>复制到下帧</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopyManualToNeighbor('all')}
                    className="flex-1 py-1 text-[11px] bg-[#222834] hover:bg-[#2c3444] rounded text-slate-200"
                  >
                    复制到整段
                  </button>
                  {manualEntry && (
                    <button
                      type="button"
                      onClick={() =>
                        onResetManualFrame(selObjState.assetId, selObjState.actionName!, selObjState.sourceFrame)
                      }
                      className="p-1.5 bg-[#222834] hover:bg-red-900/40 rounded text-slate-300"
                      title="清除本帧手补（恢复自动数据）"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Missing/Suspect anchor queue */}
            <section className="space-y-1.5 pb-3 border-b border-[#262b35]">
              <h3 className="font-medium text-slate-200 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                <span>待补锚点列表 ({anchorIssues.length})</span>
              </h3>
              {anchorIssues.length === 0 ? (
                <div className="text-[11px] text-emerald-400/90">整段演出所有帧均有可靠锚点。</div>
              ) : (
                <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                  {anchorIssues.map((iss) => (
                    <button
                      key={iss.key}
                      type="button"
                      onClick={() => onJumpToTime(iss.firstTime, iss.objectId)}
                      className="w-full text-left px-2 py-1.5 rounded bg-amber-950/30 hover:bg-amber-900/40 border border-amber-500/25 transition-colors"
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono-num">
                        <span className="text-amber-200">
                          {iss.actionName} #{iss.sourceFrame}
                        </span>
                        <span className="text-amber-400">{iss.firstTime.toFixed(2)}s</span>
                      </div>
                      <div className="text-[10px] text-slate-300 truncate">{iss.reason}</div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Guide Display Switches & Style */}
            <section className="space-y-2">
              <h3 className="font-medium text-slate-200">辅助层开关与配色</h3>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                {(
                  [
                    ['showGround', '地线 (y=452)'],
                    ['showCenterLine', '中心线 (x=640)'],
                    ['showRuler', '高度尺'],
                    ['showFootPoints', '青色脚点'],
                    ['showWeaponLine', '品红武器线'],
                    ['showParabola', 'A-H-C 抛物线'],
                    ['showRangeLine', '站位/攻击点'],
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
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">缺失兜底策略</span>
                  <select
                    value={project.guides.config.fallbackPolicy}
                    onChange={(e) =>
                      onUpdateGuideConfig({
                        fallbackPolicy: e.target.value as 'interpolate' | 'last_known' | 'anchor',
                      })
                    }
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-1.5 py-1 text-[11px]"
                  >
                    <option value="interpolate">邻近帧插值 (不消失)</option>
                    <option value="last_known">延续上一帧</option>
                    <option value="anchor">退回资产原点</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">线宽 (px)</span>
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={project.guides.config.lineWidth}
                    onChange={(e) => onUpdateGuideConfig({ lineWidth: Math.max(1, Number(e.target.value) || 2) })}
                    className="w-full bg-[#0f1217] border border-[#2a303d] rounded px-2 py-1 font-mono-num text-[11px]"
                  />
                </label>
              </div>
            </section>
          </>
        )}
      </div>
    </aside>
  );
};
