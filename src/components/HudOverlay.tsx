import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudRain,
  Cpu,
  CreditCard,
  DoorClosed,
  DoorOpen,
  Eye,
  EyeOff,
  FastForward,
  Lamp,
  Lightbulb,
  ListChecks,
  Megaphone,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
  Sunset,
  Users,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { STATIONS } from '../game/mrtData';
import type {
  CameraMode,
  ControlMode,
  DirectionMode,
  HudSnapshot,
  NotchValue,
  RunResultSummary,
  StopEvaluation,
  WeatherPreset,
} from '../game/types';

interface HudOverlayProps {
  hud: HudSnapshot;
  walletTaka: number;
  controlMode: ControlMode;
  muted: boolean;
  hudHidden: boolean;
  stopToast: StopEvaluation | null;
  runResult: RunResultSummary | null;
  onSetNotch: (n: NotchValue) => void;
  onStepNotch: (delta: number) => void;
  onCasualThrottle: (v: number) => void;
  onToggleDirection: () => void;
  onSetDirection: (dir: DirectionMode) => void;
  onToggleAto: () => void;
  onSetEBrake: (active: boolean) => void;
  onToggleDoors: () => void;
  onEngageSand: () => void;
  onTriggerPa: () => void;
  onSetHorn: (active: boolean) => void;
  onSetCamera: (mode: CameraMode) => void;
  onResetCamera: () => void;
  onWalkCabin: (deltaZ: number) => void;
  onToggleHeadlights: () => void;
  onToggleCabinLights: () => void;
  onToggleWipers: () => void;
  onToggleHudHidden: () => void;
  onSelectWeather: (w: WeatherPreset) => void;
  onToggleMute: () => void;
  onPauseToggle: () => void;
  onReturnMenu: () => void;
  onRetryRun: () => void;
}

const NOTCH_LABELS: Array<{ val: NotchValue; label: string; group: 'power' | 'neutral' | 'brake' }> = [
  { val: 4, label: 'P4', group: 'power' },
  { val: 3, label: 'P3', group: 'power' },
  { val: 2, label: 'P2', group: 'power' },
  { val: 1, label: 'P1', group: 'power' },
  { val: 0, label: 'N', group: 'neutral' },
  { val: -1, label: 'B1', group: 'brake' },
  { val: -2, label: 'B2', group: 'brake' },
  { val: -3, label: 'B3', group: 'brake' },
  { val: -4, label: 'B4', group: 'brake' },
];

const CAMERA_MODES: Array<{ id: CameraMode; label: string }> = [
  { id: 'cab', label: 'Cab' },
  { id: 'desk', label: 'Desk' },
  { id: 'cabin', label: 'Cabin' },
  { id: 'chase', label: 'Chase' },
  { id: 'drone', label: 'Drone' },
  { id: 'platform', label: 'Plat' },
  { id: 'nose', label: 'Nose' },
];

export function HudOverlay({
  hud,
  walletTaka,
  controlMode,
  muted,
  hudHidden,
  stopToast,
  runResult,
  onSetNotch,
  onStepNotch,
  onCasualThrottle,
  onSetDirection,
  onToggleAto,
  onSetEBrake,
  onToggleDoors,
  onEngageSand,
  onTriggerPa,
  onSetHorn,
  onSetCamera,
  onResetCamera,
  onWalkCabin,
  onToggleHeadlights,
  onToggleCabinLights,
  onToggleWipers,
  onToggleHudHidden,
  onSelectWeather,
  onToggleMute,
  onPauseToggle,
  onReturnMenu,
  onRetryRun,
}: HudOverlayProps) {
  const [tasksOpen, setTasksOpen] = useState(false);
  const leverTrackRef = useRef<HTMLDivElement | null>(null);
  const [leverDragging, setLeverDragging] = useState(false);
  const completedTasks = hud.driverTasks.filter((t) => t.completed).length;
  const totalTasks = hud.driverTasks.length;
  const nextSt = STATIONS[hud.nextStationIndex] ?? STATIONS[STATIONS.length - 1];
  const scheduleLabel =
    Math.abs(hud.scheduleDeltaSec) <= 15
      ? 'On Time'
      : hud.scheduleDeltaSec < 0
        ? `Early ${Math.abs(hud.scheduleDeltaSec)}s`
        : `Late +${hud.scheduleDeltaSec}s`;
  const scheduleColor =
    Math.abs(hud.scheduleDeltaSec) <= 15
      ? 'text-emerald-300'
      : hud.scheduleDeltaSec < 0
        ? 'text-sky-300'
        : 'text-amber-300';

  const distText =
    hud.distanceToNextM < 1000
      ? `${Math.max(0, Math.round(hud.distanceToNextM))} m`
      : `${(hud.distanceToNextM / 1000).toFixed(2)} km`;

  // Precision docking meter when approaching within 120 m of stop marker
  const showStopGuide = !hud.doorsOpen && hud.distanceToNextM > -18 && hud.distanceToNextM < 120;
  const markerPercent = Math.max(0, Math.min(100, ((120 - hud.distanceToNextM) / 138) * 100));

  const cycleWeather = () => {
    const order: WeatherPreset[] = ['morning', 'sunset', 'night', 'monsoon'];
    const idx = (order.indexOf(hud.weather) + 1) % order.length;
    onSelectWeather(order[idx]);
  };

  const WeatherIcon =
    hud.weather === 'morning'
      ? Sun
      : hud.weather === 'sunset'
        ? Sunset
        : hud.weather === 'night'
          ? Moon
          : CloudRain;

  const beamLabel = hud.headlightMode === 2 ? 'HIGH' : hud.headlightMode === 1 ? 'LOW' : 'OFF';

  const applyLeverClientY = (clientY: number) => {
    const el = leverTrackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
    // Top = P4 (+4), middle = N (0), bottom = B4 (-4)
    const rawNotch = Math.round(4 - frac * 8) as NotchValue;
    if (rawNotch !== hud.notch || hud.eBrakeActive) {
      onSetNotch(rawNotch);
    }
  };

  const handleLeverPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setLeverDragging(true);
    applyLeverClientY(e.clientY);
  };

  const handleLeverPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!leverDragging) return;
    e.stopPropagation();
    applyLeverClientY(e.clientY);
  };

  const handleLeverPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!leverDragging) return;
    e.stopPropagation();
    setLeverDragging(false);
  };

  const notchLabel = hud.eBrakeActive
    ? 'EB'
    : hud.notch > 0
      ? `P${hud.notch}`
      : hud.notch < 0
        ? `B${Math.abs(hud.notch)}`
        : 'N';

  const leverThumbTopPct = ((4 - (hud.eBrakeActive ? -4 : hud.notch)) / 8) * 100;

  // Photo / Clean View Mode
  if (hudHidden && hud.screen === 'playing') {
    return (
      <div className="fixed inset-0 z-10 pointer-events-none safe-pad flex justify-end items-start">
        <button
          type="button"
          onClick={onToggleHudHidden}
          className="pointer-events-auto h-9 px-3 rounded-lg bg-[#051410]/85 border border-emerald-500/35 text-emerald-100 hover:bg-emerald-900/70 flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
        >
          <Eye className="w-4 h-4" />
          <span>Show HUD</span>
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between safe-pad">
      {/* Top Perimeter HUD Bar + 16-Dot Route Tracker */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          {/* Top-Left: Digital Clock, Schedule, Wallet, Passengers & Comfort */}
          <div className="pointer-events-auto flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#051410]/86 border border-emerald-500/25 text-xs">
            <div className="flex items-center gap-1 font-mono-tab text-white font-bold">
              <Clock className="w-3.5 h-3.5 text-emerald-400" />
              <span>{hud.clockText}</span>
            </div>
            <span className="text-emerald-500/35">|</span>
            <span className={`font-mono-tab font-semibold whitespace-nowrap ${scheduleColor}`}>
              {scheduleLabel}
            </span>
            <span className="text-emerald-500/35 hidden md:inline">|</span>
            <span className="hidden md:flex items-center gap-1 font-mono-tab text-emerald-100">
              <Users className="w-3.5 h-3.5 text-emerald-400" />
              {hud.passengersOnboard}
            </span>
            <span className="text-emerald-500/35 hidden lg:inline">|</span>
            <span className="hidden lg:inline font-mono-tab text-emerald-200/90">
              Load ×{hud.passengerLoadFactor.toFixed(2)}
            </span>
            <span className="text-emerald-500/35 hidden xl:inline">|</span>
            <span className="hidden xl:inline font-mono-tab text-[10px] text-emerald-300/80 uppercase">
              {hud.activeQualityTier} · {hud.fpsEstimate}fps
            </span>
            <span className="text-emerald-500/35 hidden sm:inline">|</span>
            <span className="font-display font-bold text-amber-300 tabular-nums hidden sm:inline">
              ৳ {(walletTaka + hud.sessionTaka).toLocaleString()}
            </span>
          </div>

          {/* Top-Center: Next Station Banner (English + Bangla) + Express/Depot Tag + Distance */}
          <div className="pointer-events-auto px-3.5 py-1.5 rounded-lg bg-[#051410]/88 border border-emerald-500/30 flex items-center gap-3 min-w-0 max-w-[44vw]">
            <div className="min-w-0 text-center">
              <div className="flex items-center justify-center gap-2 text-xs sm:text-sm font-display font-bold text-white truncate">
                {hud.isExpressMode && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/50 text-[9px] font-mono-tab text-amber-200 shrink-0">
                    EXPRESS
                  </span>
                )}
                {hud.isShuntingMode && !hud.depotCleared && (
                  <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-[9px] font-mono-tab text-sky-200 shrink-0">
                    DEPOT
                  </span>
                )}
                <span className="truncate">{nextSt.nameEn}</span>
                <span className="font-bengali text-emerald-300 font-semibold shrink-0">{nextSt.nameBn}</span>
              </div>
              <div className="flex items-center justify-center gap-2 text-[11px] font-mono-tab text-emerald-200/85">
                <span>
                  {hud.isShuntingMode && !hud.depotCleared
                    ? `DEPOT EXIT → ${distText}`
                    : hud.inStationZone
                      ? 'IN PLATFORM ZONE'
                      : `NEXT: ${distText}`}
                </span>
                {hud.inStationZone && hud.stopErrorM !== null && (
                  <>
                    <span>·</span>
                    <span
                      className={
                        Math.abs(hud.stopErrorM) <= 0.5
                          ? 'text-amber-300 font-bold'
                          : Math.abs(hud.stopErrorM) <= 2.5
                            ? 'text-emerald-300 font-bold'
                            : 'text-red-300'
                      }
                    >
                      {hud.stopErrorM >= 0 ? '+' : ''}
                      {hud.stopErrorM.toFixed(1)} m
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Top-Right: Weather, Photo Mode, Mute, Pause */}
          <div className="pointer-events-auto flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={cycleWeather}
              className="h-9 px-2.5 rounded-lg bg-[#051410]/86 border border-emerald-500/25 text-emerald-100 hover:bg-emerald-900/70 flex items-center gap-1.5 text-xs font-medium cursor-pointer"
              title="Cycle time & weather"
            >
              <WeatherIcon className="w-3.5 h-3.5 text-amber-300" />
              <span className="hidden md:inline capitalize">{hud.weather}</span>
            </button>
            <button
              type="button"
              onClick={onToggleHudHidden}
              className="w-9 h-9 rounded-lg bg-[#051410]/86 border border-emerald-500/25 text-emerald-100 hover:bg-emerald-900/70 flex items-center justify-center cursor-pointer"
              title="Hide HUD (Photo Mode)"
              aria-label="Hide HUD"
            >
              <EyeOff className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="w-9 h-9 rounded-lg bg-[#051410]/86 border border-emerald-500/25 text-emerald-100 hover:bg-emerald-900/70 flex items-center justify-center cursor-pointer"
              aria-label="Toggle mute"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onPauseToggle}
              className="w-9 h-9 rounded-lg bg-[#051410]/86 border border-emerald-500/25 text-emerald-100 hover:bg-emerald-900/70 flex items-center justify-center cursor-pointer"
              aria-label="Pause simulation"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Compact 16-Dot Route Progress Strip (dims Express skipped stations) */}
        <div className="mx-auto flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#051410]/78 border border-emerald-500/20">
          {STATIONS.map((st) => {
            const served = hud.servedStations.includes(st.index);
            const isNext = st.index === hud.nextStationIndex;
            const inRange = st.index >= hud.startStationIndex && st.index <= hud.endStationIndex;
            const isScheduledStop = !hud.isExpressMode || hud.stoppingStations.includes(st.index);
            return (
              <div
                key={st.id}
                title={`${st.nameEn} (${st.nameBn})${!isScheduledStop && inRange ? ' · Express Skip' : ''}`}
                className={`rounded-full ${
                  isNext
                    ? 'w-2.5 h-2.5 bg-amber-300'
                    : served
                      ? 'w-2 h-2 bg-emerald-400'
                      : inRange && isScheduledStop
                        ? 'w-1.5 h-1.5 bg-white/40'
                        : inRange
                          ? 'w-1 h-1 bg-amber-300/25'
                          : 'w-1 h-1 bg-white/15'
                }`}
              />
            );
          })}
        </div>

        {/* Driver Tasks Toggle + Compact Panel */}
        <div className="flex items-start justify-between gap-2 relative">
          <div className="pointer-events-auto flex flex-col items-start gap-1">
            {totalTasks > 0 && (
              <button
                type="button"
                onClick={() => setTasksOpen((v) => !v)}
                className={`h-7 px-2.5 rounded-lg border flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                  tasksOpen
                    ? 'bg-emerald-700/90 border-emerald-300 text-white'
                    : 'bg-[#051410]/86 border-emerald-500/30 text-emerald-100 hover:bg-emerald-900/70'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5 text-amber-300" />
                <span className="font-mono-tab">
                  Tasks {completedTasks}/{totalTasks}
                </span>
              </button>
            )}

            {tasksOpen && totalTasks > 0 && (
              <div className="w-64 sm:w-72 p-2.5 rounded-xl bg-[#051410]/94 border border-emerald-500/35 space-y-1.5 shadow-lg">
                <div className="flex items-center justify-between text-[10px] font-mono-tab text-emerald-300 pb-1 border-b border-emerald-500/20">
                  <span>DRIVER TASKS</span>
                  <span className="text-amber-300">
                    {completedTasks}/{totalTasks} DONE
                  </span>
                </div>
                {hud.driverTasks.map((t) => {
                  const pct = Math.min(100, Math.round((t.progress / Math.max(1, t.target)) * 100));
                  return (
                    <div
                      key={t.id}
                      className={`p-1.5 rounded-lg border text-[11px] ${
                        t.completed
                          ? 'bg-emerald-950/70 border-emerald-400/40 text-emerald-200'
                          : 'bg-[#081d18]/80 border-emerald-500/15 text-emerald-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 leading-tight">
                          <div className="font-semibold flex items-center gap-1 truncate">
                            {t.completed && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            )}
                            <span className={t.completed ? 'line-through opacity-80' : ''}>
                              {t.title}
                            </span>
                          </div>
                          <div className="font-bengali text-[10px] text-emerald-300/85 truncate">
                            {t.titleBn}
                          </div>
                        </div>
                        <span className="font-mono-tab text-[10px] font-bold text-amber-300 shrink-0">
                          +৳{t.rewardTaka}
                        </span>
                      </div>
                      {!t.completed && t.target > 1 && (
                        <div className="mt-1 flex items-center gap-1.5">
                          <div className="flex-1 h-1 rounded-full bg-emerald-950 overflow-hidden">
                            <div
                              className="h-full bg-amber-300 transition-transform origin-left"
                              style={{ transform: `scaleX(${pct / 100})` }}
                            />
                          </div>
                          <span className="font-mono-tab text-[9px] text-emerald-200/80">
                            {Math.min(t.target, Math.floor(t.progress))}/{t.target}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Realistic Live Bilingual Bangla + English PA Announcement LED Display */}
          {hud.activeAnnouncement && (
            <div className="flex-1 max-w-xl mx-auto px-3.5 py-1.5 rounded-lg bg-[#04120E]/92 border border-amber-400/45 flex items-center gap-2.5">
              <Megaphone className="w-4 h-4 text-amber-300 shrink-0" />
              <div className="min-w-0 flex-1 leading-snug">
                <div className="font-bengali text-[12px] font-semibold text-amber-200 truncate">
                  {hud.activeAnnouncement.textBn}
                </div>
                <div className="text-[11px] text-emerald-100/90 truncate">
                  {hud.activeAnnouncement.textEn}
                </div>
              </div>
            </div>
          )}

          {/* Live Track Signal Aspect Pill */}
          <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#051410]/88 border border-emerald-500/25 shrink-0">
            <span
              className={`w-2.5 h-2.5 rounded-full ${
                hud.signalAspect === 'red'
                  ? 'bg-red-500 animate-pulse'
                  : hud.signalAspect === 'yellow'
                    ? 'bg-amber-400'
                    : 'bg-emerald-400'
              }`}
            />
            <span className="font-mono-tab text-[10px] font-bold text-white uppercase">
              {hud.signalAspect === 'red'
                ? 'STOP'
                : hud.signalAspect === 'yellow'
                  ? 'CAUTION'
                  : 'CLEAR'}
            </span>
            {hud.signalDistanceM !== null && (
              <span className="font-mono-tab text-[10px] text-amber-200">
                {Math.round(hud.signalDistanceM)}m
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Center Transient Notices (Task Toast / Precision stop bar / warning / boarding / toast) */}
      <div className="flex flex-col items-center gap-2 pointer-events-none">
        {hud.taskToast && (
          <div className="px-4 py-2 rounded-xl bg-[#062119]/95 border border-amber-400/70 flex items-center gap-2.5 shadow-lg">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="text-xs font-display font-bold text-white">
              TASK COMPLETE · <span className="text-emerald-200 font-semibold">{hud.taskToast.title}</span>
            </div>
            <span className="font-display text-xs font-extrabold text-amber-300 tabular-nums">
              +৳ {hud.taskToast.rewardTaka}
            </span>
          </div>
        )}

        {hud.cameraMode === 'cabin' && (
          <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#051410]/90 border border-emerald-400/40">
            <button
              type="button"
              onClick={() => onWalkCabin(-1.5)}
              disabled={hud.cabinWalkZ <= -7.6}
              className="h-8 px-2.5 rounded-lg bg-[#09241d] hover:bg-emerald-800/70 disabled:opacity-40 border border-emerald-500/30 text-emerald-100 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Walk Back</span>
            </button>
            <div className="px-2 text-center leading-tight">
              <div className="text-[10px] font-mono-tab font-bold text-emerald-300">
                COACH VIEW ({hud.cabinWalkZ >= 0 ? `+${hud.cabinWalkZ.toFixed(1)}` : hud.cabinWalkZ.toFixed(1)}m)
              </div>
              <div className="text-[9px] text-emerald-100/70">Drag anywhere 360°</div>
            </div>
            <button
              type="button"
              onClick={() => onWalkCabin(1.5)}
              disabled={hud.cabinWalkZ >= 7.6}
              className="h-8 px-2.5 rounded-lg bg-[#09241d] hover:bg-emerald-800/70 disabled:opacity-40 border border-emerald-500/30 text-emerald-100 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <span>Walk Front</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {hud.atpAlarm !== 'none' && (
          <div
            className={`px-3.5 py-1.5 rounded-lg border flex items-center gap-2 text-xs font-display font-bold shadow-lg ${
              hud.atpAlarm === 'red_signal' || hud.atpAlarm === 'ebrake'
                ? 'bg-red-950/95 border-red-400 text-red-100 animate-pulse'
                : hud.atpAlarm === 'wheel_slip'
                  ? 'bg-amber-950/95 border-amber-400 text-amber-100'
                  : 'bg-orange-950/95 border-orange-400 text-orange-100'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {hud.atpAlarm === 'red_signal'
                ? `ATP: RED SIGNAL HOLD${hud.signalDistanceM !== null ? ` (${Math.round(hud.signalDistanceM)}m)` : ''} — STOP`
                : hud.atpAlarm === 'wheel_slip'
                  ? 'MONSOON WHEEL SLIP — TAP SAND (F)'
                  : hud.atpAlarm === 'ebrake'
                    ? 'ATP EMERGENCY BRAKE APPLIED'
                    : `OVERSPEED WARNING (MAX ${hud.speedLimitKmh} KM/H)`}
            </span>
          </div>
        )}

        {hud.cabSwitchNotice && (
          <div className="px-3 py-1 rounded-lg bg-[#062119]/92 border border-emerald-400/50 text-emerald-100 text-[11px] font-mono-tab flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>{hud.cabSwitchNotice}</span>
          </div>
        )}

        {hud.errorBanner && (
          <div className="px-4 py-1.5 rounded-lg bg-[#0a231c]/95 border border-emerald-400/50 text-emerald-100 text-xs font-semibold flex items-center gap-1.5">
            {hud.isExpressMode && <FastForward className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
            <span>{hud.errorBanner}</span>
          </div>
        )}

        {/* Precision Docking Bar within 120 m of Station */}
        {showStopGuide && (
          <div
            className={`w-68 sm:w-84 px-3 py-1.5 rounded-lg bg-[#051410]/92 border ${
              Math.abs(hud.distanceToNextM) <= 0.55
                ? 'border-emerald-400 shadow-lg shadow-emerald-500/20'
                : hud.distanceToNextM < -1.8
                  ? 'border-red-400/80'
                  : 'border-amber-400/50'
            }`}
          >
            <div className="flex items-center justify-between text-[10px] font-mono-tab text-emerald-200 mb-1">
              <span>
                STOP TARGET · <span className="font-bengali text-amber-300">এখানে থামুন</span>
              </span>
              <span
                className={
                  Math.abs(hud.distanceToNextM) <= 0.55
                    ? 'text-emerald-300 font-bold'
                    : hud.distanceToNextM < -1.8
                      ? 'text-red-300 font-bold'
                      : 'text-white'
                }
              >
                {Math.abs(hud.distanceToNextM) <= 0.55
                  ? 'PERFECT ZONE!'
                  : hud.distanceToNextM >= 0
                    ? `${hud.distanceToNextM.toFixed(1)} m ahead`
                    : `${Math.abs(hud.distanceToNextM).toFixed(1)} m past`}
              </span>
            </div>
            <div className="relative h-2.5 rounded-full bg-emerald-950 overflow-hidden border border-white/10">
              {/* Target Stop Zone (120 / 138 = 86.96% = exact 0m alignment) */}
              <div
                className={`absolute top-0 bottom-0 w-3 -ml-1.5 ${
                  Math.abs(hud.distanceToNextM) <= 0.55 ? 'bg-emerald-400' : 'bg-amber-400/90'
                }`}
                style={{ left: `${(120 / 138) * 100}%` }}
              />
              {/* Train Nose Marker */}
              <div
                className="absolute top-0 bottom-0 w-2 -ml-1 bg-white rounded-full"
                style={{ left: `${markerPercent}%` }}
              />
            </div>
          </div>
        )}

        {hud.doorsOpen && hud.inStationZone && (
          <div className="px-4 py-2 rounded-lg bg-[#051410]/92 border border-emerald-400/45 flex items-center gap-3">
            <CreditCard className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="text-xs text-white font-medium whitespace-nowrap">
              {hud.boardingProgress >= 1
                ? 'Boarding done — close doors'
                : 'AFC Gates: Rapid Pass / SJT tapping...'}
            </div>
            <div className="w-24 sm:w-28 h-2 bg-emerald-950 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-transform origin-left"
                style={{ transform: `scaleX(${hud.boardingProgress})` }}
              />
            </div>
          </div>
        )}

        {stopToast && (
          <div className="px-5 py-2.5 rounded-xl bg-[#051612]/95 border border-amber-400/55 text-center shadow-lg">
            <div className="text-xs text-emerald-300 font-medium">
              {stopToast.stationNameEn} · <span className="font-bengali">{stopToast.stationNameBn}</span>
            </div>
            <div className="flex items-center justify-center gap-3 mt-0.5">
              <span
                className={`font-display text-lg font-extrabold ${
                  stopToast.grade === 'PERFECT'
                    ? 'text-amber-300'
                    : stopToast.grade === 'GOOD'
                      ? 'text-emerald-300'
                      : 'text-white'
                }`}
              >
                {stopToast.grade} STOP (±{stopToast.errorM.toFixed(2)} m)
              </span>
              <span className="font-display text-base font-bold text-amber-300 tabular-nums">
                +৳ {stopToast.bonusTaka}
              </span>
            </div>
            {hud.lastCardTapEvent && hud.lastCardTapEvent.stationNameEn === stopToast.stationNameEn && (
              <div className="flex items-center justify-center gap-2 text-[11px] font-mono-tab text-emerald-100/85 mt-1">
                <span className="text-emerald-300">Rapid Pass: {hud.lastCardTapEvent.rapidPassCount}</span>
                <span>·</span>
                <span className="text-sky-300">SJT: {hud.lastCardTapEvent.sjtCount}</span>
                <span>·</span>
                <span>Fare +৳{hud.lastCardTapEvent.fareRevenueTaka}</span>
                <span>·</span>
                <span className="text-amber-200">Shop/Ad +৳{hud.lastCardTapEvent.ancillaryTaka}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Control Deck */}
      <div className="flex items-end justify-between gap-2">
        {/* Bottom-Left: Camera Switcher, Lights (Off/Low/High), Cabin Lights, Wipers, PA, Horn, Doors */}
        <div className="pointer-events-auto flex flex-col gap-1.5">
          <div className="flex items-center gap-1 flex-wrap">
            <div className="flex items-center gap-0.5 p-1 rounded-lg bg-[#051410]/86 border border-emerald-500/25">
              <Camera className="w-3.5 h-3.5 text-emerald-400 mx-1 shrink-0" />
              {CAMERA_MODES.map((cm) => (
                <button
                  key={cm.id}
                  type="button"
                  onClick={() => onSetCamera(cm.id)}
                  className={`px-1.5 sm:px-2 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                    hud.cameraMode === cm.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-emerald-200/80 hover:text-white'
                  }`}
                >
                  {cm.label}
                </button>
              ))}
              <button
                type="button"
                onClick={onToggleAto}
                className={`ml-1 px-2 py-1 rounded text-[11px] font-display font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  hud.atoEnabled
                    ? 'bg-sky-500 text-[#041014]'
                    : 'bg-[#09211b] text-sky-300 hover:bg-sky-900/40'
                }`}
                title="Toggle ATO Autopilot (G)"
              >
                <Cpu className="w-3 h-3" />
                <span>ATO</span>
              </button>
            </div>

            {hud.cameraLookOffsetActive && (
              <button
                type="button"
                onClick={onResetCamera}
                className="h-8 px-2.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-300/60 text-amber-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                title="Reset camera angle & zoom"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset View</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={onToggleHeadlights}
              className={`h-10 px-2.5 rounded-lg border flex items-center gap-1 text-[11px] font-bold cursor-pointer transition-colors ${
                hud.headlightMode === 2
                  ? 'bg-amber-400/35 border-amber-300 text-amber-100'
                  : hud.headlightMode === 1
                    ? 'bg-amber-400/20 border-amber-400/50 text-amber-200'
                    : 'bg-[#051410]/86 border-emerald-500/25 text-emerald-200/70'
              }`}
              title="Headlights: Off / Low / High (L)"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{beamLabel}</span>
            </button>

            <button
              type="button"
              onClick={onToggleCabinLights}
              className={`h-10 px-2.5 rounded-lg border flex items-center gap-1 text-[11px] font-bold cursor-pointer transition-colors ${
                hud.cabinLightsOn
                  ? 'bg-emerald-500/25 border-emerald-400/55 text-emerald-100'
                  : 'bg-[#051410]/86 border-emerald-500/25 text-emerald-200/60'
              }`}
              title="Cabin Interior Lights (I)"
            >
              <Lamp className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleWipers}
              className={`h-10 px-2.5 rounded-lg border flex items-center gap-1 text-[11px] font-bold cursor-pointer transition-colors ${
                hud.wipersOn || hud.weather === 'monsoon'
                  ? 'bg-sky-500/25 border-sky-400/60 text-sky-200'
                  : 'bg-[#051410]/86 border-emerald-500/25 text-emerald-200/75'
              }`}
              title="Windshield Wipers (R)"
            >
              <Wind className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={onTriggerPa}
              className="h-10 px-2.5 rounded-lg border border-emerald-400/45 bg-[#051410]/88 hover:bg-emerald-900/60 text-emerald-200 flex items-center gap-1 text-[11px] font-display font-bold cursor-pointer"
              title="Play Bilingual PA Announcement (A)"
            >
              <Megaphone className="w-3.5 h-3.5" />
              <span>PA</span>
            </button>

            <button
              type="button"
              onPointerDown={() => onSetHorn(true)}
              onPointerUp={() => onSetHorn(false)}
              onPointerLeave={() => onSetHorn(false)}
              className={`h-10 px-3 rounded-lg border text-[11px] font-display font-bold tracking-wide cursor-pointer select-none transition-colors ${
                hud.hornActive
                  ? 'bg-amber-400 text-[#05110E] border-white'
                  : 'bg-[#051410]/86 border-amber-400/40 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              HORN
            </button>

            <button
              type="button"
              onClick={onToggleDoors}
              className={`h-10 px-3 rounded-lg border flex items-center gap-1 text-[11px] font-display font-bold cursor-pointer transition-colors ${
                hud.doorsOpen
                  ? 'bg-amber-400 text-[#05110E] border-white'
                  : hud.inStationZone && hud.speedKmh < 1
                    ? 'bg-emerald-600 text-white border-emerald-300'
                    : 'bg-[#051410]/86 border-emerald-500/25 text-emerald-200'
              }`}
            >
              {hud.doorsOpen ? <DoorOpen className="w-4 h-4" /> : <DoorClosed className="w-4 h-4" />}
              <span>{hud.doorsOpen ? 'OPEN' : 'DOORS'}</span>
            </button>
          </div>
        </div>

        {/* Bottom-Right: Speedometer + Limit + Master Controller + E-BRAKE */}
        <div className="pointer-events-auto flex items-end gap-2">
          <div className="px-3.5 py-2 rounded-xl bg-[#051410]/90 border border-emerald-500/30 flex items-center gap-3">
            <div className="text-right">
              <div
                className={`font-display text-3xl sm:text-4xl font-extrabold leading-none tabular-nums ${
                  hud.isOverspeeding ? 'text-red-400' : 'text-white'
                }`}
              >
                {Math.round(hud.speedKmh)}
              </div>
              <div className="text-[10px] font-mono-tab text-emerald-300 tracking-wider mt-0.5">
                KM/H {hud.atoEnabled ? '· ATO' : hud.isOverspeeding ? '· LIMIT!' : ''}
              </div>
            </div>

            <div className="w-11 h-11 rounded-full bg-white border-4 border-red-600 flex items-center justify-center shrink-0">
              <span className="font-display text-sm font-extrabold text-slate-900 tabular-nums">
                {hud.speedLimitKmh}
              </span>
            </div>
          </div>

          {controlMode === 'pro' ? (
            <div className="p-1.5 rounded-xl bg-[#051410]/90 border border-emerald-500/30 flex items-stretch gap-2">
              <div className="flex flex-col justify-between gap-1">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onSetDirection('FWD')}
                      className={`px-2 py-0.5 rounded text-[10px] font-display font-bold flex items-center gap-0.5 border cursor-pointer transition-colors ${
                        hud.direction === 'FWD'
                          ? 'bg-emerald-600 text-white border-emerald-300'
                          : 'bg-[#09211b] text-emerald-300/75 border-emerald-500/20 hover:text-white'
                      }`}
                      title="Forward (সামনে)"
                    >
                      <ArrowUp className="w-3 h-3" />
                      <span>FWD</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetDirection('REV')}
                      className={`px-2 py-0.5 rounded text-[10px] font-display font-bold flex items-center gap-0.5 border cursor-pointer transition-colors ${
                        hud.direction === 'REV'
                          ? 'bg-amber-500 text-[#05110E] border-amber-200'
                          : 'bg-[#1a180f] text-amber-300/75 border-amber-500/20 hover:text-amber-200'
                      }`}
                      title="Reverse (পিছনে)"
                    >
                      <ArrowDown className="w-3 h-3" />
                      <span>REV</span>
                    </button>
                  </div>

                  <span className="text-[10px] font-mono-tab font-bold text-emerald-200">
                    GEAR:{' '}
                    <strong
                      className={
                        hud.eBrakeActive
                          ? 'text-red-400'
                          : hud.notch > 0
                            ? 'text-emerald-300'
                            : hud.notch < 0
                              ? 'text-amber-300'
                              : 'text-white'
                      }
                    >
                      {notchLabel}
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onStepNotch(-1)}
                    className="h-9 px-2 rounded bg-[#23190f] hover:bg-amber-800/50 border border-amber-500/35 text-amber-200 text-xs font-display font-extrabold cursor-pointer"
                    title="Brake / Gear Down"
                  >
                    −
                  </button>
                  {NOTCH_LABELS.map((item) => {
                    const active = hud.notch === item.val && !hud.eBrakeActive;
                    const baseColor =
                      item.group === 'power'
                        ? active
                          ? 'bg-emerald-500 text-white border-emerald-300'
                          : 'bg-[#09211b] text-emerald-300 border-emerald-500/20 hover:bg-emerald-900/60'
                        : item.group === 'neutral'
                          ? active
                            ? 'bg-slate-200 text-slate-900 border-white'
                            : 'bg-[#0d1f1c] text-white/80 border-white/15'
                          : active
                            ? 'bg-amber-500 text-[#05110E] border-amber-200'
                            : 'bg-[#1a180f] text-amber-300 border-amber-500/20 hover:bg-amber-900/40';
                    return (
                      <button
                        key={item.val}
                        type="button"
                        onClick={() => onSetNotch(item.val)}
                        className={`w-5.5 sm:w-6.5 md:w-7.5 h-9 rounded text-[10px] font-display font-bold border cursor-pointer transition-colors ${baseColor}`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => onStepNotch(1)}
                    className="h-9 px-2 rounded bg-[#0c2921] hover:bg-emerald-700/60 border border-emerald-500/40 text-emerald-200 text-xs font-display font-extrabold cursor-pointer"
                    title="Power / Gear Up"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Tactile Vertical Slide Master Controller Lever */}
              <div
                ref={leverTrackRef}
                onPointerDown={handleLeverPointerDown}
                onPointerMove={handleLeverPointerMove}
                onPointerUp={handleLeverPointerUp}
                onPointerCancel={handleLeverPointerUp}
                className="lever-track relative w-10 h-16 sm:h-20 rounded-lg bg-[#040f0c] border border-emerald-500/35 flex flex-col justify-between py-1 px-1 cursor-ns-resize shrink-0"
                title="Slide Master Controller Lever vertically (P4 top · N mid · B4 bottom)"
              >
                <span className="text-[8px] font-mono-tab text-emerald-300/80 text-center leading-none">
                  P4
                </span>
                <div className="absolute left-1.5 right-1.5 top-1/2 h-px bg-white/25 pointer-events-none" />
                <span className="text-[8px] font-mono-tab text-amber-300/80 text-center leading-none">
                  B4
                </span>
                <div
                  className={`absolute left-0.5 right-0.5 h-4 -mt-2 rounded border shadow flex items-center justify-center text-[9px] font-display font-extrabold pointer-events-none ${
                    hud.eBrakeActive
                      ? 'bg-red-500 border-white text-white'
                      : hud.notch > 0
                        ? 'bg-emerald-500 border-emerald-200 text-white'
                        : hud.notch < 0
                          ? 'bg-amber-400 border-amber-100 text-[#05110E]'
                          : 'bg-slate-200 border-white text-slate-900'
                  }`}
                  style={{ top: `calc(10px + ${(leverThumbTopPct / 100)} * (100% - 20px))` }}
                >
                  {notchLabel}
                </div>
              </div>
            </div>
          ) : (
            <div className="px-3 py-2 rounded-xl bg-[#051410]/90 border border-emerald-500/30 w-52 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono-tab">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onSetDirection('FWD')}
                    className={`px-1.5 py-0.5 rounded font-bold border cursor-pointer ${
                      hud.direction === 'FWD'
                        ? 'bg-emerald-600 text-white border-emerald-300'
                        : 'bg-[#09211b] text-emerald-300/75 border-emerald-500/20'
                    }`}
                  >
                    FWD
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetDirection('REV')}
                    className={`px-1.5 py-0.5 rounded font-bold border cursor-pointer ${
                      hud.direction === 'REV'
                        ? 'bg-amber-500 text-[#05110E] border-amber-200'
                        : 'bg-[#1a180f] text-amber-300/75 border-amber-500/20'
                    }`}
                  >
                    REV
                  </button>
                </div>
                <span className="text-emerald-200">
                  {hud.casualThrottle > 0.05
                    ? `PWR ${Math.round(hud.casualThrottle * 100)}%`
                    : hud.casualThrottle < -0.05
                      ? `BRK ${Math.round(Math.abs(hud.casualThrottle) * 100)}%`
                      : 'COAST'}
                </span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={hud.casualThrottle}
                onChange={(e) => onCasualThrottle(Number(e.target.value))}
                className="w-full metro-slider"
              />
            </div>
          )}

          <button
            type="button"
            onClick={onEngageSand}
            disabled={hud.sandRemaining <= 0}
            className={`h-14 px-2.5 sm:px-3 rounded-xl border font-display text-[10px] font-extrabold tracking-wide select-none cursor-pointer transition-colors shrink-0 flex flex-col items-center justify-center leading-tight ${
              hud.wheelSlipActive
                ? 'bg-amber-400 text-[#05110E] border-white animate-pulse'
                : hud.sandActive
                  ? 'bg-amber-500 text-[#05110E] border-amber-200'
                  : 'bg-[#19150b]/90 hover:bg-amber-900/40 text-amber-300 border-amber-400/45 disabled:opacity-40'
            }`}
            title="Apply rail anti-slip sand (F)"
          >
            <span>SAND</span>
            <span className="font-mono-tab text-[9px] opacity-90">{Math.round(hud.sandRemaining)}%</span>
          </button>

          <button
            type="button"
            onPointerDown={() => onSetEBrake(true)}
            onPointerUp={() => onSetEBrake(false)}
            onPointerLeave={() => onSetEBrake(false)}
            className={`h-14 px-3.5 sm:px-4 rounded-xl border-2 font-display text-xs font-extrabold tracking-wider select-none cursor-pointer transition-colors shrink-0 ${
              hud.eBrakeActive
                ? 'bg-red-500 text-white border-white'
                : 'bg-red-700/90 hover:bg-red-600 text-white border-red-400/70'
            }`}
          >
            E-BRAKE
          </button>
        </div>
      </div>

      {/* Pause Modal */}
      {hud.screen === 'paused' && (
        <div className="fixed inset-0 z-30 pointer-events-auto bg-black/65 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#061813] border border-emerald-500/35 p-6 text-center space-y-4">
            <h2 className="font-display text-2xl font-bold text-white">Simulation Paused</h2>
            <p className="text-xs text-emerald-200/80">
              {hud.missionTitleEn} · <span className="font-bengali">{hud.missionTitleBn}</span>
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={onPauseToggle}
                className="w-full py-2.5 rounded-lg bg-[#00A651] hover:bg-emerald-500 text-white font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" /> Resume Drive
              </button>
              <button
                type="button"
                onClick={onRetryRun}
                className="w-full py-2.5 rounded-lg bg-[#0B2620] hover:bg-emerald-900/70 border border-emerald-500/30 text-emerald-100 text-sm font-semibold cursor-pointer"
              >
                Restart Run
              </button>
              <button
                type="button"
                onClick={onReturnMenu}
                className="w-full py-2.5 rounded-lg bg-transparent hover:bg-white/5 text-emerald-300/80 text-sm font-medium cursor-pointer"
              >
                Return to Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mission Complete / Results Modal */}
      {hud.screen === 'results' && runResult && (
        <div className="fixed inset-0 z-30 pointer-events-auto bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#061813] border border-emerald-400/45 p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-emerald-300 font-medium">Run Complete</div>
                <h2 className="font-display text-xl font-bold text-white mt-0.5">
                  {runResult.missionTitleEn}
                </h2>
                <div className="font-bengali text-sm text-emerald-300">{runResult.missionTitleBn}</div>
              </div>
              <div className="w-14 h-14 rounded-xl bg-amber-400 text-[#05110E] flex items-center justify-center font-display text-3xl font-extrabold shrink-0">
                {runResult.rating}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center py-2 border-y border-emerald-500/20">
              <div>
                <div className="text-[10px] text-emerald-300/75">Distance</div>
                <div className="font-display text-sm font-bold text-white tabular-nums">
                  {runResult.distanceKm.toFixed(1)} km
                </div>
              </div>
              <div>
                <div className="text-[10px] text-emerald-300/75">Stop Err</div>
                <div className="font-display text-sm font-bold text-white tabular-nums">
                  ±{runResult.avgStopErrorM.toFixed(2)}m
                </div>
              </div>
              <div>
                <div className="text-[10px] text-emerald-300/75">Comfort</div>
                <div className="font-display text-sm font-bold text-emerald-300 tabular-nums">
                  {runResult.comfortPercent}%
                </div>
              </div>
              <div>
                <div className="text-[10px] text-emerald-300/75">Passengers</div>
                <div className="font-display text-sm font-bold text-amber-300 tabular-nums">
                  {runResult.passengersCarried}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono-tab px-2.5 py-1.5 rounded-lg bg-[#09201a] border border-emerald-500/20 text-emerald-200/90">
              <span>Rapid Pass taps: <strong className="text-emerald-300">{runResult.rapidPassUsed}</strong></span>
              <span>SJT tickets: <strong className="text-sky-300">{runResult.sjtUsed}</strong></span>
            </div>

            <div className="space-y-1.5 text-xs">
              {runResult.bonusBreakdown.map((b) => (
                <div key={b.label} className="flex items-center justify-between text-emerald-100/85">
                  <span>{b.label}</span>
                  <span className={`font-mono-tab ${b.amount < 0 ? 'text-red-300' : 'text-amber-300'}`}>
                    {b.amount < 0
                      ? `-৳ ${Math.abs(b.amount).toLocaleString()}`
                      : `+৳ ${b.amount.toLocaleString()}`}
                  </span>
                </div>
              ))}
              <div className="flex items-center justify-between pt-2 border-t border-emerald-500/20 text-sm font-bold text-white">
                <span>Net Profit (+{runResult.earnedXp} XP)</span>
                <span className="font-display text-lg text-amber-300 tabular-nums">
                  ৳ {runResult.earnedTaka.toLocaleString()}
                </span>
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={onRetryRun}
                className="flex-1 py-2.5 rounded-lg bg-[#0B2620] hover:bg-emerald-900/70 border border-emerald-500/30 text-white text-sm font-semibold cursor-pointer"
              >
                Drive Again
              </button>
              <button
                type="button"
                onClick={onReturnMenu}
                className="flex-1 py-2.5 rounded-lg bg-[#00A651] hover:bg-emerald-500 text-white font-display font-bold text-sm cursor-pointer"
              >
                Main Menu
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
