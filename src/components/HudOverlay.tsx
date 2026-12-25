import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudFog,
  CloudRain,
  Cpu,
  CreditCard,
  DoorClosed,
  DoorOpen,
  Eye,
  EyeOff,
  FastForward,
  Gauge,
  Lamp,
  Lightbulb,
  ListChecks,
  Megaphone,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Sparkles,
  Sun,
  Sunset,
  TrainFront,
  TriangleAlert,
  Users,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import { STATIONS, TOTAL_LINE_LENGTH_M } from '../game/mrtData';
import type {
  CameraMode,
  ControlMode,
  DirectionMode,
  HudSnapshot,
  NotchValue,
  PlayerSave,
  RunResultSummary,
  StopEvaluation,
  TimeOfDayPreset,
  WeatherCondition,
  WeatherPreset,
} from '../game/types';
import { ProSettingsModal } from './ProSettingsModal';

interface HudOverlayProps {
  hud: HudSnapshot;
  save: PlayerSave;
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
  onTogglePantograph: () => void;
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
  onApplyEnvironment: (tod: TimeOfDayPreset, cond: WeatherCondition) => void;
  onUpdateSettings: (patch: Partial<PlayerSave['settings']>) => void;
  onPreviewClip: (clipKey: string) => void;
  onInvalidateCustomAudio: (clipKey?: string) => void;
  onResetSave: () => void;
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
  save,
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
  onTogglePantograph,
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
  onApplyEnvironment,
  onUpdateSettings,
  onPreviewClip,
  onInvalidateCustomAudio,
  onResetSave,
  onToggleMute,
  onPauseToggle,
  onReturnMenu,
  onRetryRun,
}: HudOverlayProps) {
  const [tasksOpen, setTasksOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const leverTrackRef = useRef<HTMLDivElement | null>(null);
  const [leverDragging, setLeverDragging] = useState(false);
  const [bstClock, setBstClock] = useState<{ time: string; date: string }>({ time: '--:--:--', date: 'Dhaka' });

  useEffect(() => {
    const updateBst = () => {
      try {
        const now = new Date();
        const time = new Intl.DateTimeFormat('en-US', {
          timeZone: 'Asia/Dhaka',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }).format(now);
        const date = new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Dhaka',
          day: '2-digit',
          month: 'short',
        }).format(now);
        setBstClock({ time, date });
      } catch {
        setBstClock({ time: hud.clockText, date: 'BST' });
      }
    };
    updateBst();
    const id = window.setInterval(updateBst, 1000);
    return () => window.clearInterval(id);
  }, [hud.clockText]);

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
        ? 'text-cyan-300'
        : 'text-amber-300';

  const distText =
    hud.distanceToNextM < 1000
      ? `${Math.max(0, Math.round(hud.distanceToNextM))} m`
      : `${(hud.distanceToNextM / 1000).toFixed(2)} km`;

  const etaMin = Math.floor(hud.etaSeconds / 60);
  const etaSec = hud.etaSeconds % 60;
  const etaText = hud.etaSeconds > 0 ? `${etaMin}:${String(etaSec).padStart(2, '0')}` : '--:--';
  const lineProgressPct = Math.max(0, Math.min(100, (hud.zMeters / TOTAL_LINE_LENGTH_M) * 100));

  const showSpeedGuide = save.settings.showSpeedGuide ?? true;
  const showEnergyMonitor = save.settings.showEnergyMonitor ?? true;
  const showStopGuide = showSpeedGuide && !hud.doorsOpen && hud.distanceToNextM > -18 && hud.distanceToNextM < 140;
  const markerPercent = Math.max(0, Math.min(100, ((140 - hud.distanceToNextM) / 158) * 100));

  const cycleWeather = () => {
    const order: WeatherPreset[] = ['morning', 'sunset', 'night', 'monsoon'];
    const idx = (order.indexOf(hud.weather) + 1) % order.length;
    onSelectWeather(order[idx]);
  };

  const WeatherIcon =
    hud.weatherCondition === 'fog'
      ? CloudFog
      : hud.weather === 'morning'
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

  const recNotchLabel =
    hud.recommendedNotch > 0
      ? `P${hud.recommendedNotch}`
      : hud.recommendedNotch < 0
        ? `B${Math.abs(hud.recommendedNotch)}`
        : 'N';

  const leverThumbTopPct = ((4 - (hud.eBrakeActive ? -4 : hud.notch)) / 8) * 100;
  const speedMaxScale = Math.max(100, hud.speedLimitKmh + 10);
  const speedFrac = Math.min(1, hud.speedKmh / speedMaxScale);
  const speedArcDash = 113; // ~180 deg arc for r=36

  const doorSideBadge =
    hud.stationSide === 'left'
      ? 'LEFT DOORS'
      : hud.stationSide === 'right'
        ? 'RIGHT DOORS'
        : 'ISLAND DOORS';

  // Clean Photo Mode
  if (hudHidden && hud.screen === 'playing') {
    return (
      <div className="fixed inset-0 z-10 pointer-events-none safe-pad flex justify-end items-start">
        <button
          type="button"
          onClick={onToggleHudHidden}
          className="pointer-events-auto min-h-[44px] px-3.5 rounded-xl cockpit-panel text-cyan-100 hover:text-white flex items-center gap-2 text-xs font-bold cursor-pointer"
        >
          <Eye className="w-4 h-4 text-cyan-300" />
          <span>Show Cockpit HUD</span>
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between safe-pad">
      {/* TOP TELEMETRY PERIMETER & HORIZONTAL LCD ROUTE MAP */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-2">
          {/* Top-Left: Live Dhaka BST Clock & Telemetry */}
          <div
            data-accent={hud.hudAccent}
            className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-xl cockpit-panel text-xs"
          >
            <div className="flex items-center gap-1.5 font-mono-tab text-white font-bold">
              <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span>{bstClock.time}</span>
              <span className="hidden sm:inline text-[10px] text-cyan-300/80 font-normal">
                BST · {bstClock.date}
              </span>
            </div>
            <span className="text-cyan-500/35">|</span>
            <span className={`font-mono-tab font-semibold whitespace-nowrap ${scheduleColor}`}>
              {scheduleLabel}
            </span>
            <span className="text-cyan-500/35 hidden md:inline">|</span>
            <span className="hidden md:flex items-center gap-1 font-mono-tab text-cyan-100">
              <Users className="w-3.5 h-3.5 text-emerald-400" />
              {hud.passengersOnboard}
            </span>
            {showEnergyMonitor && (
              <>
                <span className="text-cyan-500/35 hidden lg:inline">|</span>
                <span className="hidden lg:flex items-center gap-1 font-mono-tab text-[11px] text-cyan-200">
                  <Zap className="w-3.5 h-3.5 text-cyan-400" />
                  {hud.energyUsedKwh.toFixed(1)}
                  <span className="text-emerald-300">+{hud.energyRegenKwh.toFixed(1)}kWh</span>
                </span>
              </>
            )}
            <span className="text-cyan-500/35 hidden sm:inline">|</span>
            <span className="font-display font-bold text-amber-300 tabular-nums hidden sm:inline">
              ৳ {(walletTaka + hud.sessionTaka).toLocaleString()}
            </span>
          </div>

          {/* Top-Center: Next Station Header + ETA + Door Side */}
          <div
            data-accent={hud.hudAccent}
            className="pointer-events-auto px-3.5 py-1.5 rounded-xl cockpit-panel-emerald flex items-center gap-3 min-w-0 max-w-[46vw]"
          >
            <div className="min-w-0 text-center">
              <div className="flex items-center justify-center gap-2 text-xs sm:text-sm font-display font-bold text-white truncate">
                {hud.isExpressMode && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/50 text-[9px] font-mono-tab text-amber-200 shrink-0">
                    EXPRESS
                  </span>
                )}
                {hud.isShuntingMode && !hud.depotCleared && (
                  <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-[9px] font-mono-tab text-cyan-200 shrink-0">
                    DEPOT
                  </span>
                )}
                <span className="truncate">{nextSt.nameEn}</span>
                <span className="font-bengali text-emerald-300 font-semibold shrink-0">{nextSt.nameBn}</span>
              </div>
              <div className="flex items-center justify-center gap-2 text-[11px] font-mono-tab text-cyan-100/90 mt-0.5">
                <span>
                  {hud.isShuntingMode && !hud.depotCleared
                    ? `DEPOT EXIT → ${distText}`
                    : hud.inStationZone
                      ? 'IN PLATFORM ZONE'
                      : `NEXT: ${distText}`}
                </span>
                <span className="hidden md:inline text-cyan-300/85">ETA {etaText}</span>
                <span className="hidden sm:inline px-1.5 rounded bg-cyan-500/15 border border-cyan-400/35 text-[9px] text-cyan-200">
                  {doorSideBadge}
                </span>
                {hud.inStationZone && hud.stopErrorM !== null && (
                  <span
                    className={
                      Math.abs(hud.stopErrorM) <= 0.5
                        ? 'text-amber-300 font-bold'
                        : Math.abs(hud.stopErrorM) <= 2.5
                          ? 'text-emerald-300 font-bold'
                          : 'text-red-300 font-bold'
                    }
                  >
                    {hud.stopErrorM >= 0 ? '+' : ''}
                    {hud.stopErrorM.toFixed(1)}m
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Top-Right: Environment, Pro Settings, Photo Mode, Mute, Pause */}
          <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={cycleWeather}
              className="min-h-[44px] px-2.5 rounded-xl cockpit-panel text-cyan-100 hover:text-white flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
              title="Cycle time & weather"
            >
              <WeatherIcon className="w-4 h-4 text-amber-300" />
              <span className="hidden md:inline capitalize">{hud.timeOfDay}</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-w-[44px] min-h-[44px] rounded-xl cockpit-panel text-cyan-200 hover:text-white flex items-center justify-center cursor-pointer"
              title="Pro Settings (Graphics, Controls, Female PA Audio)"
              aria-label="Open settings"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleHudHidden}
              className="min-w-[44px] min-h-[44px] rounded-xl cockpit-panel text-cyan-100 hover:text-white flex items-center justify-center cursor-pointer"
              title="Hide HUD (Photo Mode)"
              aria-label="Hide HUD"
            >
              <EyeOff className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="min-w-[44px] min-h-[44px] rounded-xl cockpit-panel text-cyan-100 hover:text-white flex items-center justify-center cursor-pointer"
              aria-label="Toggle mute"
            >
              {muted ? <VolumeX className="w-4 h-4 text-red-300" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onPauseToggle}
              className="min-w-[44px] min-h-[44px] rounded-xl cockpit-panel text-cyan-100 hover:text-white flex items-center justify-center cursor-pointer"
              aria-label="Pause simulation"
            >
              <Pause className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Authentic Horizontal MRT-06 Overhead LCD Route Map with Live Train Marker */}
        <div
          data-accent={hud.hudAccent}
          className="w-full max-w-5xl mx-auto px-3 py-1.5 rounded-xl cockpit-panel"
        >
          <div className="relative flex items-center justify-between gap-0.5">
            {/* Base track line + live progress fill */}
            <div className="absolute left-3 right-3 top-[6px] h-[3px] rounded-full bg-cyan-950/90 pointer-events-none">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-[width] duration-200"
                style={{ width: `${lineProgressPct}%` }}
              />
            </div>
            {/* Live moving MRT train dot */}
            <div
              className="absolute top-[1px] -ml-2 z-20 pointer-events-none transition-[left] duration-200"
              style={{ left: `calc(12px + ${lineProgressPct / 100} * (100% - 24px))` }}
              title="Live Train Position"
            >
              <div className="w-3.5 h-3.5 rounded-full bg-amber-300 border-2 border-[#031016] flex items-center justify-center">
                <TrainFront className="w-2 h-2 text-[#031016]" />
              </div>
            </div>

            {STATIONS.map((st) => {
              const served = hud.servedStations.includes(st.index);
              const isNext = st.index === hud.nextStationIndex;
              const inRange = st.index >= hud.startStationIndex && st.index <= hud.endStationIndex;
              const isScheduledStop = !hud.isExpressMode || hud.stoppingStations.includes(st.index);
              return (
                <div
                  key={st.id}
                  title={`${st.nameEn} (${st.nameBn})${!isScheduledStop && inRange ? ' · Express Skip' : ''}`}
                  className="relative z-10 flex flex-col items-center min-w-0 flex-1"
                >
                  <div
                    className={`w-2.5 h-2.5 rounded-full border ${
                      isNext
                        ? 'bg-cyan-300 border-white scale-110'
                        : served
                          ? 'bg-emerald-400 border-emerald-100'
                          : inRange && isScheduledStop
                            ? 'bg-[#08222e] border-cyan-300/60'
                            : 'bg-[#041016] border-white/20 opacity-50'
                    }`}
                  />
                  <span
                    className={`mt-0.5 text-[8px] sm:text-[9px] font-mono-tab leading-none truncate ${
                      isNext
                        ? 'text-cyan-200 font-bold'
                        : served
                          ? 'text-emerald-300'
                          : inRange
                            ? 'text-white/70'
                            : 'text-white/30'
                    }`}
                  >
                    {st.code}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Second Row (Top-Left & Top-Right Perimeter Badges Only — Center Screen Stays 100% Clear!) */}
        <div className="flex items-start justify-between gap-2 relative">
          {/* Top-Left Perimeter Stack: Tasks + Stop Grade + Task Complete + Notice */}
          <div className="pointer-events-auto flex flex-col items-start gap-1.5 max-w-[44vw]">
            <div className="flex items-center gap-1.5 flex-wrap">
              {totalTasks > 0 && (
                <button
                  type="button"
                  onClick={() => setTasksOpen((v) => !v)}
                  className={`min-h-[36px] px-3 rounded-xl border flex items-center gap-1.5 text-xs font-bold cursor-pointer transition-colors ${
                    tasksOpen
                      ? 'bg-cyan-500 border-cyan-200 text-[#031016]'
                      : 'cockpit-panel text-cyan-100 hover:text-white'
                  }`}
                >
                  <ListChecks className="w-4 h-4 text-amber-300 shrink-0" />
                  <span className="font-mono-tab">
                    Tasks {completedTasks}/{totalTasks}
                  </span>
                </button>
              )}

              {hud.taskToast && (
                <div className="pointer-events-none px-3 py-1.5 rounded-xl cockpit-panel border-amber-400/75 flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-[11px] font-display font-bold text-white truncate">
                    {hud.taskToast.title}
                  </span>
                  <span className="font-display text-[11px] font-extrabold text-amber-300 tabular-nums shrink-0">
                    +৳{hud.taskToast.rewardTaka}
                  </span>
                </div>
              )}
            </div>

            {tasksOpen && totalTasks > 0 && (
              <div className="w-68 sm:w-76 p-2.5 rounded-xl cockpit-panel space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono-tab text-cyan-300 pb-1 border-b border-cyan-500/20">
                  <span>DRIVER MISSIONS</span>
                  <span className="text-amber-300">
                    {completedTasks}/{totalTasks} DONE
                  </span>
                </div>
                {hud.driverTasks.map((t) => {
                  const pct = Math.min(100, Math.round((t.progress / Math.max(1, t.target)) * 100));
                  return (
                    <div
                      key={t.id}
                      className={`p-2 rounded-lg border text-[11px] ${
                        t.completed
                          ? 'bg-emerald-950/75 border-emerald-400/45 text-emerald-200'
                          : 'bg-[#071b27] border-cyan-500/20 text-cyan-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 leading-tight">
                          <div className="font-semibold flex items-center gap-1 truncate">
                            {t.completed && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                            <span className={t.completed ? 'line-through opacity-80' : ''}>{t.title}</span>
                          </div>
                          <div className="font-bengali text-[10px] text-cyan-300/85 truncate">{t.titleBn}</div>
                        </div>
                        <span className="font-mono-tab text-[10px] font-bold text-amber-300 shrink-0">
                          +৳{t.rewardTaka}
                        </span>
                      </div>
                      {!t.completed && t.target > 1 && (
                        <div className="mt-1 flex items-center gap-1.5">
                          <div className="flex-1 h-1.5 rounded-full bg-cyan-950 overflow-hidden">
                            <div
                              className="h-full bg-cyan-400 transition-transform origin-left"
                              style={{ transform: `scaleX(${pct / 100})` }}
                            />
                          </div>
                          <span className="font-mono-tab text-[9px] text-cyan-200/80">
                            {Math.min(t.target, Math.floor(t.progress))}/{t.target}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {stopToast && (
              <div className="pointer-events-none px-3.5 py-2 rounded-xl cockpit-panel border-amber-400/60">
                <div className="flex items-center gap-2">
                  <span
                    className={`font-display text-sm font-extrabold ${
                      stopToast.grade === 'PERFECT'
                        ? 'text-amber-300'
                        : stopToast.grade === 'GOOD'
                          ? 'text-emerald-300'
                          : 'text-white'
                    }`}
                  >
                    {stopToast.grade} (±{stopToast.errorM.toFixed(2)}m)
                  </span>
                  <span className="font-display text-xs font-bold text-amber-300 tabular-nums">
                    +৳{stopToast.bonusTaka}
                  </span>
                </div>
                {hud.lastCardTapEvent && hud.lastCardTapEvent.stationNameEn === stopToast.stationNameEn && (
                  <div className="flex items-center gap-2 text-[10px] font-mono-tab text-cyan-100/85 mt-0.5">
                    <span className="text-emerald-300">RP:{hud.lastCardTapEvent.rapidPassCount}</span>
                    <span className="text-cyan-300">SJT:{hud.lastCardTapEvent.sjtCount}</span>
                    <span>Fare:+৳{hud.lastCardTapEvent.fareRevenueTaka}</span>
                  </div>
                )}
              </div>
            )}

            {hud.cabSwitchNotice && (
              <div className="pointer-events-none px-3 py-1 rounded-xl cockpit-panel text-cyan-100 text-[11px] font-mono-tab flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>{hud.cabSwitchNotice}</span>
              </div>
            )}

            {hud.errorBanner && (
              <div className="pointer-events-none px-3 py-1.5 rounded-xl cockpit-panel-emerald text-emerald-100 text-[11px] font-semibold flex items-center gap-1.5">
                {hud.isExpressMode && <FastForward className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                <span>{hud.errorBanner}</span>
              </div>
            )}
          </div>

          {/* Top-Center Compact PA Ticker (stays tucked at very top edge) */}
          {hud.activeAnnouncement && (
            <div className="hidden sm:flex flex-1 max-w-md mx-auto px-3 py-1.5 rounded-xl cockpit-panel border-amber-400/50 items-center gap-2">
              <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <div className="min-w-0 flex-1 leading-tight">
                <div className="font-bengali text-[11px] font-semibold text-amber-200 truncate">
                  {hud.activeAnnouncement.textBn}
                </div>
                <div className="text-[10px] text-cyan-100/90 truncate">{hud.activeAnnouncement.textEn}</div>
              </div>
            </div>
          )}

          {/* Top-Right Perimeter Stack: Signal Aspect + ATP Alarm Badge */}
          <div className="pointer-events-none flex flex-col items-end gap-1.5 shrink-0">
            <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-xl cockpit-panel">
              <span
                className={`w-3 h-3 rounded-full ${
                  hud.signalAspect === 'red'
                    ? 'bg-red-500'
                    : hud.signalAspect === 'yellow'
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
              />
              <span className="font-mono-tab text-[11px] font-bold text-white uppercase">
                {hud.signalAspect === 'red' ? 'STOP' : hud.signalAspect === 'yellow' ? 'CAUTION' : 'CLEAR'}
              </span>
              {hud.signalDistanceM !== null && (
                <span className="font-mono-tab text-[11px] text-amber-200">{Math.round(hud.signalDistanceM)}m</span>
              )}
            </div>

            {hud.atpAlarm !== 'none' && (
              <div
                className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 text-[11px] font-display font-bold ${
                  hud.atpAlarm === 'red_signal' || hud.atpAlarm === 'ebrake'
                    ? 'bg-red-950/95 border-red-400 text-red-100'
                    : hud.atpAlarm === 'wheel_slip'
                      ? 'bg-amber-950/95 border-amber-400 text-amber-100'
                      : 'bg-orange-950/95 border-orange-400 text-orange-100'
                }`}
              >
                <TriangleAlert className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {hud.atpAlarm === 'red_signal'
                    ? `RED SIGNAL (${hud.signalDistanceM !== null ? `${Math.round(hud.signalDistanceM)}m` : 'STOP'})`
                    : hud.atpAlarm === 'wheel_slip'
                      ? 'WHEEL SLIP — TAP SAND'
                      : hud.atpAlarm === 'ebrake'
                        ? 'E-BRAKE APPLIED'
                        : `OVERSPEED (MAX ${hud.speedLimitKmh})`}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* CENTER CAMERA VIEWPORT KEPT COMPLETELY CLEAR! */}
      <div className="flex-1 pointer-events-none" />

      {/* BOTTOM PERIMETER STATUS BARS (Right above control deck: Cabin Walk, Boarding, Precision Stop Guide) */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-end justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {hud.cameraMode === 'cabin' && (
              <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl cockpit-panel">
                <button
                  type="button"
                  onClick={() => onWalkCabin(-1.5)}
                  disabled={hud.cabinWalkZ <= -7.6}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#08222e] hover:bg-cyan-800/60 disabled:opacity-40 border border-cyan-500/35 text-cyan-100 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Walk Back</span>
                </button>
                <span className="px-1.5 text-[10px] font-mono-tab font-bold text-cyan-300">
                  COACH {hud.cabinWalkZ >= 0 ? `+${hud.cabinWalkZ.toFixed(1)}` : hud.cabinWalkZ.toFixed(1)}m
                </span>
                <button
                  type="button"
                  onClick={() => onWalkCabin(1.5)}
                  disabled={hud.cabinWalkZ >= 7.6}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[#08222e] hover:bg-cyan-800/60 disabled:opacity-40 border border-cyan-500/35 text-cyan-100 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <span>Walk Front</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {hud.doorsOpen && hud.inStationZone && (
              <div className="pointer-events-none px-3.5 py-1.5 rounded-xl cockpit-panel-emerald flex items-center gap-2.5">
                <CreditCard className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="text-[11px] text-white font-semibold whitespace-nowrap">
                  {hud.boardingProgress >= 1 ? 'Boarding complete — close doors' : 'AFC Rapid Pass / SJT boarding...'}
                </div>
                <div className="w-20 h-2 bg-emerald-950 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-transform origin-left"
                    style={{ transform: `scaleX(${hud.boardingProgress})` }}
                  />
                </div>
              </div>
            )}
          </div>

          {showStopGuide && (
            <div
              className={`pointer-events-none ml-auto w-72 sm:w-84 px-3 py-1.5 rounded-xl cockpit-panel ${
                Math.abs(hud.distanceToNextM) <= 0.55
                  ? 'border-emerald-400'
                  : hud.distanceToNextM < -1.8
                    ? 'border-red-400/85'
                    : 'border-amber-400/60'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] font-mono-tab text-cyan-200 mb-1">
                <span>
                  STOP MARKER · <span className="font-bengali text-amber-300">এখানে থামুন</span>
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
                      ? `${hud.distanceToNextM.toFixed(1)}m · REC ${recNotchLabel}`
                      : `${Math.abs(hud.distanceToNextM).toFixed(1)}m PAST`}
                </span>
              </div>
              <div className="relative h-2.5 rounded-full bg-[#041016] overflow-hidden border border-cyan-500/30">
                <div
                  className={`absolute top-0 bottom-0 w-3 -ml-1.5 ${
                    Math.abs(hud.distanceToNextM) <= 0.55 ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                  style={{ left: `${(140 / 158) * 100}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-2.5 -ml-1 bg-cyan-200 rounded-full"
                  style={{ left: `${markerPercent}%` }}
                />
              </div>
            </div>
          )}
        </div>

      {/* BOTTOM ERGONOMIC FUTURISTIC COCKPIT DECK */}
      <div className="hud-controls-scaled flex items-end justify-between gap-2 max-w-full">
        {/* Bottom-Left: Camera Switcher & Large Thumb-Friendly System Controls */}
        <div className="pointer-events-auto flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="flex items-center gap-1 p-1 rounded-xl cockpit-panel">
              <Camera className="w-4 h-4 text-cyan-400 mx-1 shrink-0" />
              {CAMERA_MODES.map((cm) => (
                <button
                  key={cm.id}
                  type="button"
                  onClick={() => onSetCamera(cm.id)}
                  className={`min-h-[36px] px-2 sm:px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                    hud.cameraMode === cm.id
                      ? 'bg-cyan-500 text-[#031016]'
                      : 'text-cyan-100/80 hover:text-white'
                  }`}
                >
                  {cm.label}
                </button>
              ))}
              <button
                type="button"
                onClick={onToggleAto}
                className={`min-h-[36px] ml-1 px-2.5 rounded-lg text-[11px] font-display font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                  hud.atoEnabled
                    ? 'bg-emerald-400 text-[#031016]'
                    : 'bg-[#081f2c] text-cyan-300 border border-cyan-500/30 hover:bg-cyan-900/40'
                }`}
                title="Toggle ATO Autopilot (G)"
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>ATO</span>
              </button>
            </div>

            {hud.cameraLookOffsetActive && (
              <button
                type="button"
                onClick={onResetCamera}
                className="min-h-[42px] px-3 rounded-xl bg-amber-400/20 hover:bg-amber-400/35 border border-amber-300/60 text-amber-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset View</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={onToggleHeadlights}
              className={`min-h-[48px] px-3 rounded-xl border flex items-center gap-1.5 text-xs font-bold cursor-pointer transition-colors ${
                hud.headlightMode === 2
                  ? 'bg-amber-400/35 border-amber-300 text-amber-100'
                  : hud.headlightMode === 1
                    ? 'bg-amber-400/20 border-amber-400/50 text-amber-200'
                    : 'cockpit-panel text-cyan-200/70'
              }`}
              title="Headlights: Off / Low / High (L)"
            >
              <Lightbulb className="w-4 h-4" />
              <span className="hidden sm:inline">{beamLabel}</span>
            </button>

            <button
              type="button"
              onClick={onToggleCabinLights}
              className={`min-h-[48px] px-3 rounded-xl border flex items-center gap-1.5 text-xs font-bold cursor-pointer transition-colors ${
                hud.cabinLightsOn
                  ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100'
                  : 'cockpit-panel text-cyan-200/60'
              }`}
              title="Cabin Interior Lights (I)"
            >
              <Lamp className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onToggleWipers}
              className={`min-h-[48px] px-3 rounded-xl border flex items-center gap-1.5 text-xs font-bold cursor-pointer transition-colors ${
                hud.wipersOn || hud.weather === 'monsoon'
                  ? 'bg-cyan-500/30 border-cyan-300 text-cyan-100'
                  : 'cockpit-panel text-cyan-200/75'
              }`}
              title="Windshield Wipers (R)"
            >
              <Wind className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onTogglePantograph}
              className={`min-h-[48px] px-3 rounded-xl border flex items-center gap-1 text-xs font-display font-bold cursor-pointer transition-colors ${
                hud.pantographUp
                  ? 'bg-cyan-500/25 border-cyan-300/70 text-cyan-100'
                  : 'bg-red-950/80 border-red-400/65 text-red-200'
              }`}
              title="Raise / Lower 1500V DC Pantograph"
            >
              <Zap className="w-4 h-4" />
              <span>{hud.pantographUp ? 'PANTO UP' : 'PANTO DN'}</span>
            </button>

            <button
              type="button"
              onClick={onTriggerPa}
              className="min-h-[48px] px-3.5 rounded-xl cockpit-panel-emerald hover:bg-emerald-900/60 text-emerald-200 flex items-center gap-1.5 text-xs font-display font-bold cursor-pointer"
              title="Play Bilingual Female PA Announcement (A)"
            >
              <Megaphone className="w-4 h-4" />
              <span>PA</span>
            </button>

            <button
              type="button"
              onPointerDown={() => onSetHorn(true)}
              onPointerUp={() => onSetHorn(false)}
              onPointerLeave={() => onSetHorn(false)}
              className={`min-h-[48px] px-4 rounded-xl border text-xs font-display font-bold tracking-wide cursor-pointer select-none transition-colors ${
                hud.hornActive
                  ? 'bg-amber-400 text-[#031016] border-white'
                  : 'cockpit-panel border-amber-400/55 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              HORN
            </button>

            <button
              type="button"
              onClick={onToggleDoors}
              className={`min-h-[48px] px-4 rounded-xl border flex items-center gap-1.5 text-xs font-display font-bold cursor-pointer transition-colors ${
                hud.doorsOpen
                  ? 'bg-amber-400 text-[#031016] border-white'
                  : hud.inStationZone && hud.speedKmh < 1
                    ? 'bg-emerald-500 text-[#031016] border-emerald-200'
                    : 'cockpit-panel text-cyan-100'
              }`}
            >
              {hud.doorsOpen ? <DoorOpen className="w-4 h-4" /> : <DoorClosed className="w-4 h-4" />}
              <span>{hud.doorsOpen ? 'OPEN' : 'DOORS'}</span>
            </button>
          </div>
        </div>

        {/* Bottom-Right: Cyber Speedometer + Brake Cylinder Bar + Stop Distance + Master Controller + SAND + E-BRAKE */}
        <div className="pointer-events-auto flex items-end gap-2">
          {/* Speedometer + Brake Bar + Circular Speed Limit */}
          <div
            data-accent={hud.hudAccent}
            className="px-3 py-2 rounded-xl cockpit-panel flex flex-col gap-1.5"
          >
            <div className="flex items-center gap-2.5">
              <div className="relative flex flex-col items-center">
                <svg width="74" height="42" viewBox="0 0 84 48" className="overflow-visible">
                  <path
                    d="M 8 44 A 34 34 0 0 1 76 44"
                    fill="none"
                    stroke="rgba(34, 211, 238, 0.16)"
                    strokeWidth="6"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 8 44 A 34 34 0 0 1 76 44"
                    fill="none"
                    stroke={hud.isOverspeeding ? '#ef4444' : '#22d3ee'}
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={speedArcDash}
                    strokeDashoffset={speedArcDash * (1 - speedFrac)}
                  />
                </svg>
                <div className="-mt-7 text-center">
                  <div
                    className={`font-display text-2xl sm:text-3xl font-extrabold leading-none tabular-nums ${
                      hud.isOverspeeding ? 'text-red-400' : 'text-white'
                    }`}
                  >
                    {Math.round(hud.speedKmh)}
                  </div>
                  <div className="text-[9px] font-mono-tab text-cyan-300 tracking-wider mt-0.5">
                    KM/H {hud.atoEnabled ? '· ATO' : hud.isOverspeeding ? '· MAX!' : ''}
                  </div>
                </div>
              </div>

              <div className="w-11 h-11 rounded-full bg-white border-4 border-red-600 flex items-center justify-center shrink-0">
                <span className="font-display text-sm font-extrabold text-slate-900 tabular-nums">
                  {hud.speedLimitKmh}
                </span>
              </div>
            </div>

            {/* Real Brake Cylinder Pressure & Stop Distance Bar */}
            <div className="flex items-center justify-between gap-2 text-[9px] font-mono-tab text-cyan-200/90 border-t border-cyan-500/20 pt-1">
              <span className="flex items-center gap-1">
                <Gauge className="w-3 h-3 text-amber-300" />
                <span>BRK {hud.brakeCylinderBar.toFixed(1)} bar</span>
              </span>
              <span className="text-emerald-300">STOP {hud.stoppingDistanceM}m</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#030d13] overflow-hidden border border-cyan-500/25">
              <div
                className={`h-full transition-[width] duration-150 ${
                  hud.eBrakeActive ? 'bg-red-500' : 'bg-amber-400'
                }`}
                style={{ width: `${Math.min(100, (hud.brakeCylinderBar / 5) * 100)}%` }}
              />
            </div>
          </div>

          {controlMode === 'pro' ? (
            <div className="p-2 rounded-xl cockpit-panel flex items-stretch gap-2">
              <div className="flex flex-col justify-between gap-1.5">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSetDirection('FWD')}
                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-display font-bold flex items-center gap-1 border cursor-pointer transition-colors ${
                        hud.direction === 'FWD'
                          ? 'bg-emerald-500 text-[#031016] border-emerald-200'
                          : 'bg-[#081d28] text-cyan-200/75 border-cyan-500/25 hover:text-white'
                      }`}
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                      <span>FWD</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetDirection('REV')}
                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-display font-bold flex items-center gap-1 border cursor-pointer transition-colors ${
                        hud.direction === 'REV'
                          ? 'bg-amber-400 text-[#031016] border-amber-100'
                          : 'bg-[#1a180f] text-amber-300/75 border-amber-500/25 hover:text-amber-200'
                      }`}
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                      <span>REV</span>
                    </button>
                  </div>

                  <span className="text-[11px] font-mono-tab font-bold text-cyan-200">
                    NOTCH:{' '}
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

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onStepNotch(-1)}
                    className="min-w-[38px] h-11 rounded-lg bg-[#251a10] hover:bg-amber-800/60 border border-amber-400/45 text-amber-200 text-base font-display font-extrabold cursor-pointer"
                    title="Brake / Gear Down"
                  >
                    −
                  </button>
                  {NOTCH_LABELS.map((item) => {
                    const active = hud.notch === item.val && !hud.eBrakeActive;
                    const baseColor =
                      item.group === 'power'
                        ? active
                          ? 'bg-cyan-400 text-[#031016] border-white'
                          : 'bg-[#081f2b] text-cyan-300 border-cyan-500/25 hover:bg-cyan-900/60'
                        : item.group === 'neutral'
                          ? active
                            ? 'bg-slate-100 text-slate-900 border-white'
                            : 'bg-[#0c1e28] text-white/80 border-white/20'
                          : active
                            ? 'bg-amber-400 text-[#031016] border-white'
                            : 'bg-[#1d180e] text-amber-300 border-amber-500/25 hover:bg-amber-900/40';
                    return (
                      <button
                        key={item.val}
                        type="button"
                        onClick={() => onSetNotch(item.val)}
                        className={`w-7 sm:w-8 h-11 rounded-lg text-[11px] font-display font-bold border cursor-pointer transition-colors ${baseColor}`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => onStepNotch(1)}
                    className="min-w-[38px] h-11 rounded-lg bg-[#082c33] hover:bg-cyan-700/60 border border-cyan-400/50 text-cyan-100 text-base font-display font-extrabold cursor-pointer"
                    title="Power / Gear Up"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Large Tactile Master Controller Lever */}
              <div
                ref={leverTrackRef}
                onPointerDown={handleLeverPointerDown}
                onPointerMove={handleLeverPointerMove}
                onPointerUp={handleLeverPointerUp}
                onPointerCancel={handleLeverPointerUp}
                className="lever-track relative w-12 h-22 sm:h-24 rounded-xl bg-[#030d13] border border-cyan-400/45 flex flex-col justify-between py-1.5 px-1 cursor-ns-resize shrink-0"
                title="Slide Master Controller Lever vertically (P4 top · N mid · B4 bottom)"
              >
                <span className="text-[9px] font-mono-tab text-cyan-300 text-center leading-none">P4</span>
                <div className="absolute left-1.5 right-1.5 top-1/2 h-px bg-cyan-300/30 pointer-events-none" />
                <span className="text-[9px] font-mono-tab text-amber-300 text-center leading-none">B4</span>
                <div
                  className={`absolute left-0.5 right-0.5 h-5 -mt-2.5 rounded-lg border flex items-center justify-center text-[10px] font-display font-extrabold pointer-events-none ${
                    hud.eBrakeActive
                      ? 'bg-red-500 border-white text-white'
                      : hud.notch > 0
                        ? 'bg-cyan-400 border-white text-[#031016]'
                        : hud.notch < 0
                          ? 'bg-amber-400 border-amber-100 text-[#031016]'
                          : 'bg-slate-200 border-white text-slate-900'
                  }`}
                  style={{ top: `calc(12px + ${leverThumbTopPct / 100} * (100% - 24px))` }}
                >
                  {notchLabel}
                </div>
              </div>
            </div>
          ) : (
            <div className="px-4 py-2.5 rounded-xl cockpit-panel w-56 sm:w-64 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 text-xs font-mono-tab">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSetDirection('FWD')}
                    className={`min-h-[32px] px-2.5 rounded-lg font-bold border cursor-pointer ${
                      hud.direction === 'FWD'
                        ? 'bg-emerald-500 text-[#031016] border-emerald-200'
                        : 'bg-[#081d28] text-cyan-200/75 border-cyan-500/25'
                    }`}
                  >
                    FWD
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetDirection('REV')}
                    className={`min-h-[32px] px-2.5 rounded-lg font-bold border cursor-pointer ${
                      hud.direction === 'REV'
                        ? 'bg-amber-400 text-[#031016] border-amber-100'
                        : 'bg-[#1a180f] text-amber-300/75 border-amber-500/25'
                    }`}
                  >
                    REV
                  </button>
                </div>
                <span className="text-cyan-200 font-bold">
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
            className={`min-h-[64px] px-3.5 rounded-xl border font-display text-xs font-extrabold tracking-wide select-none cursor-pointer transition-colors shrink-0 flex flex-col items-center justify-center leading-tight ${
              hud.wheelSlipActive
                ? 'bg-amber-400 text-[#031016] border-white'
                : hud.sandActive
                  ? 'bg-amber-500 text-[#031016] border-amber-200'
                  : 'cockpit-panel border-amber-400/55 text-amber-300 hover:bg-amber-500/20 disabled:opacity-40'
            }`}
            title="Apply rail anti-slip sand (F)"
          >
            <span>SAND</span>
            <span className="font-mono-tab text-[10px] opacity-90">{Math.round(hud.sandRemaining)}%</span>
          </button>

          <button
            type="button"
            onPointerDown={() => onSetEBrake(true)}
            onPointerUp={() => onSetEBrake(false)}
            onPointerLeave={() => onSetEBrake(false)}
            className={`min-h-[64px] px-4 sm:px-5 rounded-xl border-2 font-display text-xs sm:text-sm font-extrabold tracking-wider select-none cursor-pointer transition-colors shrink-0 ${
              hud.eBrakeActive
                ? 'bg-red-500 text-white border-white'
                : 'bg-red-700/90 hover:bg-red-600 text-white border-red-400/80'
            }`}
          >
            E-BRAKE
          </button>
        </div>
      </div>
      </div>

      {/* IN-GAME PRO SETTINGS MODAL */}
      {settingsOpen && (
        <ProSettingsModal
          save={save}
          onUpdateSettings={onUpdateSettings}
          onApplyEnvironment={onApplyEnvironment}
          onPreviewClip={onPreviewClip}
          onInvalidateCustomAudio={onInvalidateCustomAudio}
          onResetSave={onResetSave}
          onSetCamera={onSetCamera}
          onResetCamera={onResetCamera}
          activeCameraMode={hud.cameraMode}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {/* PAUSE MODAL */}
      {hud.screen === 'paused' && (
        <div className="fixed inset-0 z-30 pointer-events-auto bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl cockpit-panel p-6 text-center space-y-4">
            <h2 className="font-display text-2xl font-bold text-white">Simulation Paused</h2>
            <p className="text-xs text-cyan-200/80">
              {hud.missionTitleEn} · <span className="font-bengali">{hud.missionTitleBn}</span>
            </p>
            <div className="flex flex-col gap-2.5 pt-2">
              <button
                type="button"
                onClick={onPauseToggle}
                className="w-full min-h-[46px] rounded-xl bg-cyan-500 hover:bg-cyan-400 text-[#031016] font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" /> Resume Drive
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="w-full min-h-[44px] rounded-xl bg-[#071a26] hover:bg-cyan-900/50 border border-cyan-500/35 text-cyan-100 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Settings className="w-4 h-4" /> Cockpit & Audio Settings
              </button>
              <button
                type="button"
                onClick={onRetryRun}
                className="w-full min-h-[44px] rounded-xl bg-[#071a26] hover:bg-cyan-900/50 border border-cyan-500/25 text-cyan-100 text-sm font-semibold cursor-pointer"
              >
                Restart Run
              </button>
              <button
                type="button"
                onClick={onReturnMenu}
                className="w-full min-h-[42px] rounded-xl bg-transparent hover:bg-white/5 text-cyan-300/80 text-sm font-medium cursor-pointer"
              >
                Return to Main Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MISSION COMPLETE / RESULTS MODAL */}
      {hud.screen === 'results' && runResult && (
        <div className="fixed inset-0 z-30 pointer-events-auto bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl cockpit-panel p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs text-cyan-300 font-semibold">Run Complete</div>
                <h2 className="font-display text-xl font-bold text-white mt-0.5">{runResult.missionTitleEn}</h2>
                <div className="font-bengali text-sm text-emerald-300">{runResult.missionTitleBn}</div>
              </div>
              <div className="w-14 h-14 rounded-xl bg-amber-400 text-[#031016] flex items-center justify-center font-display text-3xl font-extrabold shrink-0">
                {runResult.rating}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center py-2.5 border-y border-cyan-500/20">
              <div>
                <div className="text-[10px] text-cyan-300/75">Distance</div>
                <div className="font-display text-sm font-bold text-white tabular-nums">
                  {runResult.distanceKm.toFixed(1)} km
                </div>
              </div>
              <div>
                <div className="text-[10px] text-cyan-300/75">Stop Err</div>
                <div className="font-display text-sm font-bold text-white tabular-nums">
                  ±{runResult.avgStopErrorM.toFixed(2)}m
                </div>
              </div>
              <div>
                <div className="text-[10px] text-cyan-300/75">Comfort</div>
                <div className="font-display text-sm font-bold text-emerald-300 tabular-nums">
                  {runResult.comfortPercent}%
                </div>
              </div>
              <div>
                <div className="text-[10px] text-cyan-300/75">Passengers</div>
                <div className="font-display text-sm font-bold text-amber-300 tabular-nums">
                  {runResult.passengersCarried}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-mono-tab px-3 py-2 rounded-lg bg-[#051621] border border-cyan-500/20 text-cyan-100">
              <span>
                Rapid Pass: <strong className="text-emerald-300">{runResult.rapidPassUsed}</strong>
              </span>
              <span>
                SJT: <strong className="text-cyan-300">{runResult.sjtUsed}</strong>
              </span>
            </div>

            <div className="space-y-1.5 text-xs">
              {runResult.bonusBreakdown.map((b) => (
                <div key={b.label} className="flex items-center justify-between text-cyan-100/85">
                  <span>{b.label}</span>
                  <span className={`font-mono-tab ${b.amount < 0 ? 'text-red-300' : 'text-amber-300'}`}>
                    {b.amount < 0 ? `-৳ ${Math.abs(b.amount).toLocaleString()}` : `+৳ ${b.amount.toLocaleString()}`}
                  </span>
                </div>
              ))}
              <div className="flex items-center justify-between pt-2 border-t border-cyan-500/20 text-sm font-bold text-white">
                <span>Net Profit (+{runResult.earnedXp} XP)</span>
                <span className="font-display text-lg text-amber-300 tabular-nums">
                  ৳ {runResult.earnedTaka.toLocaleString()}
                </span>
              </div>
            </div>

            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={onRetryRun}
                className="flex-1 min-h-[46px] rounded-xl bg-[#071a26] hover:bg-cyan-900/50 border border-cyan-500/35 text-white text-sm font-semibold cursor-pointer"
              >
                Drive Again
              </button>
              <button
                type="button"
                onClick={onReturnMenu}
                className="flex-1 min-h-[46px] rounded-xl bg-cyan-500 hover:bg-cyan-400 text-[#031016] font-display font-bold text-sm cursor-pointer"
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
