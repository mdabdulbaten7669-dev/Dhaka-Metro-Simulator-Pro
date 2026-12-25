import { useEffect, useState, type ChangeEvent } from 'react';
import {
  Camera,
  Check,
  CloudFog,
  CloudRain,
  Gamepad2,
  Monitor,
  Moon,
  Play,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  clearAllCustomAudioClips,
  deleteCustomAudioClip,
  listCustomAudioMetadata,
  saveCustomAudioClip,
  type CustomAudioMeta,
} from '../game/customAudioStore';
import { STATIONS } from '../game/mrtData';
import type {
  CameraMode,
  ControlMode,
  DrawDistanceSetting,
  FpsLimitSetting,
  GraphicsQualitySetting,
  PaVoiceStyle,
  PlayerSave,
  ShadowResolutionSetting,
  TimeOfDayPreset,
  UiScaleSetting,
  WeatherCondition,
} from '../game/types';

export type ProSettingsTab = 'graphics' | 'controls' | 'audio' | 'simulation' | 'camera';

interface ProSettingsModalProps {
  save: PlayerSave;
  onUpdateSettings: (patch: Partial<PlayerSave['settings']>) => void;
  onApplyEnvironment?: (timeOfDay: TimeOfDayPreset, weatherCondition: WeatherCondition) => void;
  onPreviewClip?: (clipKey: string) => void;
  onInvalidateCustomAudio?: (clipKey?: string) => void;
  onResetSave?: () => void;
  onSetCamera?: (mode: CameraMode) => void;
  onResetCamera?: () => void;
  activeCameraMode?: CameraMode;
  inline?: boolean;
  onClose?: () => void;
}

const CLIP_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'welcome', label: '00 · Welcome Aboard (MRT Line-6)' },
  { key: 'door_closing', label: '00 · Doors Closing Warning' },
  { key: 'ebrake', label: '00 · Emergency Brake Applied' },
  { key: 'depot_ready', label: '00 · Uttara Depot Ready' },
  ...STATIONS.flatMap((st) => [
    { key: `next_${st.id}`, label: `Next: ${st.nameEn} (${st.nameBn})` },
    { key: `arr_${st.id}`, label: `Arriving: ${st.nameEn} (${st.nameBn})` },
  ]),
];

const CAMERA_MODES: Array<{ id: CameraMode; label: string }> = [
  { id: 'cab', label: 'Driver Cab' },
  { id: 'desk', label: 'Console Desk' },
  { id: 'cabin', label: 'Coach Walk' },
  { id: 'chase', label: 'Chase 3/4' },
  { id: 'drone', label: 'Drone Aerial' },
  { id: 'platform', label: 'Platform' },
  { id: 'nose', label: 'Front Nose' },
];

export function ProSettingsModal({
  save,
  onUpdateSettings,
  onApplyEnvironment,
  onPreviewClip,
  onInvalidateCustomAudio,
  onResetSave,
  onSetCamera,
  onResetCamera,
  activeCameraMode,
  inline = false,
  onClose,
}: ProSettingsModalProps) {
  const [tab, setTab] = useState<ProSettingsTab>('graphics');
  const [selectedClipKey, setSelectedClipKey] = useState<string>('welcome');
  const [customClips, setCustomClips] = useState<Record<string, CustomAudioMeta>>({});
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const s = save.settings;
  const activeTimeOfDay: TimeOfDayPreset = s.timeOfDay ?? 'morning';
  const activeWeatherCond: WeatherCondition = s.weatherCondition ?? 'clear';

  useEffect(() => {
    void listCustomAudioMetadata()
      .then((list) => {
        const map: Record<string, CustomAudioMeta> = {};
        for (const item of list) map[item.key] = item;
        setCustomClips(map);
      })
      .catch(() => {
        // ignore IDB read failures
      });
  }, []);

  const handleTimeWeatherChange = (tod: TimeOfDayPreset, cond: WeatherCondition) => {
    onUpdateSettings({
      timeOfDay: tod,
      weatherCondition: cond,
      defaultWeather: cond === 'rain' ? 'monsoon' : tod === 'sunset' ? 'sunset' : tod === 'night' ? 'night' : 'morning',
    });
    onApplyEnvironment?.(tod, cond);
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setUploadStatus('File too large (max 8 MB).');
      return;
    }
    try {
      await saveCustomAudioClip(selectedClipKey, file);
      onInvalidateCustomAudio?.(selectedClipKey);
      const list = await listCustomAudioMetadata();
      const map: Record<string, CustomAudioMeta> = {};
      for (const item of list) map[item.key] = item;
      setCustomClips(map);
      setUploadStatus(`Saved "${file.name}"`);
    } catch {
      setUploadStatus('Could not save audio file.');
    }
  };

  const handleDeleteClip = async (key: string) => {
    try {
      await deleteCustomAudioClip(key);
      onInvalidateCustomAudio?.(key);
      setCustomClips((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setUploadStatus('Reverted to built-in Bangladeshi female voice.');
    } catch {
      // ignore
    }
  };

  const handleClearAllClips = async () => {
    try {
      await clearAllCustomAudioClips();
      onInvalidateCustomAudio?.();
      setCustomClips({});
      setUploadStatus('Cleared all custom clips.');
    } catch {
      // ignore
    }
  };

  const tabs: Array<{ id: ProSettingsTab; label: string; icon: typeof Monitor }> = [
    { id: 'graphics', label: 'Graphics', icon: Monitor },
    { id: 'controls', label: 'Controls', icon: Gamepad2 },
    { id: 'audio', label: 'Audio & PA', icon: Volume2 },
    { id: 'simulation', label: 'Simulation', icon: Sliders },
    { id: 'camera', label: 'Camera', icon: Camera },
  ];

  const selectedMeta = customClips[selectedClipKey];

  const content = (
    <div
      className={
        inline
          ? 'w-full max-w-4xl rounded-xl cockpit-panel p-4 sm:p-5 space-y-4'
          : 'w-full max-w-3xl max-h-[90dvh] rounded-2xl cockpit-panel p-4 sm:p-5 flex flex-col gap-3 overflow-hidden'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b border-cyan-500/25 pb-2.5 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-400/45 flex items-center justify-center text-cyan-300">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-white leading-tight">
              Cockpit & Pro Settings
            </h2>
            <p className="text-[11px] text-cyan-200/75">
              Customize Graphics, Touch Ergonomics, Female PA Voices & Simulation
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-lg bg-[#081b26] hover:bg-cyan-900/50 border border-cyan-400/35 text-cyan-100 flex items-center justify-center cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Category Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 shrink-0">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[42px] px-3.5 py-2 rounded-lg text-xs font-display font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                active
                  ? 'bg-cyan-500 text-[#031016] border-cyan-200'
                  : 'bg-[#071822] text-cyan-100/80 border-cyan-500/20 hover:border-cyan-400/50 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab Workspace */}
      <div className="flex-1 min-h-0 overflow-y-auto metro-scroll pr-1 space-y-4">
        {tab === 'graphics' && (
          <div className="space-y-4">
            {/* Quality Tier */}
            <div className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/20 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">Graphics Quality & Phone Auto-Scaler</div>
                  <div className="text-[11px] text-cyan-200/70">Adapts resolution & shader detail for any Android phone</div>
                </div>
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#030d14] border border-cyan-500/20">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'ultra', label: 'Ultra' },
                      { id: 'high', label: 'High' },
                      { id: 'balanced', label: 'Low/Bal' },
                    ] as Array<{ id: GraphicsQualitySetting; label: string }>
                  ).map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => onUpdateSettings({ graphicsQuality: q.id })}
                      className={`px-2.5 py-1.5 rounded text-[11px] font-bold cursor-pointer transition-colors ${
                        (s.graphicsQuality ?? 'auto') === q.id
                          ? 'bg-cyan-500 text-[#031016]'
                          : 'text-cyan-100/75 hover:text-white'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-cyan-500/15">
                {/* Shadow Resolution */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-cyan-200">Shadow Quality</div>
                  <div className="grid grid-cols-4 gap-1">
                    {(['off', 512, 1024, 2048] as ShadowResolutionSetting[]).map((sr) => (
                      <button
                        key={String(sr)}
                        type="button"
                        onClick={() => onUpdateSettings({ shadowResolution: sr })}
                        className={`py-1.5 rounded text-[10px] font-mono-tab font-bold border cursor-pointer ${
                          (s.shadowResolution ?? 1024) === sr
                            ? 'bg-emerald-500 text-[#031016] border-emerald-200'
                            : 'bg-[#071a26] text-cyan-100/75 border-cyan-500/20'
                        }`}
                      >
                        {sr === 'off' ? 'OFF' : sr}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Draw Distance */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-cyan-200">Draw Distance</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(['short', 'medium', 'far'] as DrawDistanceSetting[]).map((dd) => (
                      <button
                        key={dd}
                        type="button"
                        onClick={() => onUpdateSettings({ drawDistance: dd })}
                        className={`py-1.5 rounded text-[10px] font-bold uppercase border cursor-pointer ${
                          (s.drawDistance ?? 'far') === dd
                            ? 'bg-emerald-500 text-[#031016] border-emerald-200'
                            : 'bg-[#071a26] text-cyan-100/75 border-cyan-500/20'
                        }`}
                      >
                        {dd}
                      </button>
                    ))}
                  </div>
                </div>

                {/* FPS Cap */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-cyan-200">FPS Target</div>
                  <div className="grid grid-cols-3 gap-1">
                    {([30, 60, 120] as FpsLimitSetting[]).map((fps) => (
                      <button
                        key={fps}
                        type="button"
                        onClick={() => onUpdateSettings({ fpsLimit: fps })}
                        className={`py-1.5 rounded text-[10px] font-mono-tab font-bold border cursor-pointer ${
                          (s.fpsLimit ?? 60) === fps
                            ? 'bg-emerald-500 text-[#031016] border-emerald-200'
                            : 'bg-[#071a26] text-cyan-100/75 border-cyan-500/20'
                        }`}
                      >
                        {fps}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-cyan-500/15">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ dynamicReflections: !(s.dynamicReflections ?? true) })}
                  className="p-2.5 rounded-lg bg-[#071a26] border border-cyan-500/20 flex items-center justify-between cursor-pointer"
                >
                  <div className="text-left">
                    <div className="text-xs font-semibold text-white">Dynamic Reflections</div>
                    <div className="text-[10px] text-cyan-200/70">Sky & glass tower PBR highlights</div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded text-[10px] font-bold ${
                      (s.dynamicReflections ?? true) ? 'bg-emerald-500 text-[#031016]' : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {(s.dynamicReflections ?? true) ? 'ON' : 'OFF'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onUpdateSettings({ antiAliasing: !(s.antiAliasing ?? true) })}
                  className="p-2.5 rounded-lg bg-[#071a26] border border-cyan-500/20 flex items-center justify-between cursor-pointer"
                >
                  <div className="text-left">
                    <div className="text-xs font-semibold text-white">Bloom & Post-FX</div>
                    <div className="text-[10px] text-cyan-200/70">Neon headlights & beacon glow</div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded text-[10px] font-bold ${
                      (s.antiAliasing ?? true) ? 'bg-emerald-500 text-[#031016]' : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {(s.antiAliasing ?? true) ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            </div>

            {/* Live Environment Controller: Time of Day & Weather */}
            <div className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/20 space-y-3">
              <div className="text-xs font-bold text-white">Live Dhaka Sky, Time & Weather</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'morning', label: 'Morning', icon: Sunrise },
                    { id: 'noon', label: 'Bright Noon', icon: Sun },
                    { id: 'sunset', label: 'Golden Dusk', icon: Sunset },
                    { id: 'night', label: 'Night City', icon: Moon },
                  ] as Array<{ id: TimeOfDayPreset; label: string; icon: typeof Sun }>
                ).map((t) => {
                  const Icon = t.icon;
                  const active = activeTimeOfDay === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleTimeWeatherChange(t.id, activeWeatherCond)}
                      className={`min-h-[42px] px-3 py-2 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${
                        active
                          ? 'bg-cyan-500/25 border-cyan-300 text-white'
                          : 'bg-[#071a26] border-cyan-500/20 text-cyan-100/75 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'clear', label: 'Clear Sky', icon: Sun },
                    { id: 'rain', label: 'Monsoon Rain', icon: CloudRain },
                    { id: 'fog', label: 'Dhaka Fog', icon: CloudFog },
                  ] as Array<{ id: WeatherCondition; label: string; icon: typeof Sun }>
                ).map((w) => {
                  const Icon = w.icon;
                  const active = activeWeatherCond === w.id;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => handleTimeWeatherChange(activeTimeOfDay, w.id)}
                      className={`min-h-[42px] px-3 py-2 rounded-lg border flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${
                        active
                          ? 'bg-emerald-500/25 border-emerald-300 text-white'
                          : 'bg-[#071a26] border-cyan-500/20 text-cyan-100/75 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span>{w.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {tab === 'controls' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/20 space-y-2.5">
              <div className="text-xs font-bold text-white">Cab Master Controller Style</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'pro', title: 'Pro Notch Mode', desc: '9-step P4..N..B4 lever + FWD/REV' },
                    { id: 'casual', title: 'Casual Slider', desc: 'Smooth single throttle/brake slider' },
                  ] as Array<{ id: ControlMode; title: string; desc: string }>
                ).map((cm) => (
                  <button
                    key={cm.id}
                    type="button"
                    onClick={() => onUpdateSettings({ controlMode: cm.id })}
                    className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                      s.controlMode === cm.id
                        ? 'bg-cyan-500/25 border-cyan-300 text-white'
                        : 'bg-[#071a26] border-cyan-500/20 text-cyan-100/80'
                    }`}
                  >
                    <div className="text-xs font-bold">{cm.title}</div>
                    <div className="text-[11px] text-cyan-200/75 mt-0.5">{cm.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/20 space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-white">Cockpit Control Size</div>
                    <div className="text-[11px] text-cyan-200/70">Scale HUD buttons, lever & gauges (80% – 150%)</div>
                  </div>
                  <span className="font-mono-tab text-sm font-bold text-cyan-300">
                    {Math.round((s.controlScale ?? 1.05) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.8}
                  max={1.5}
                  step={0.05}
                  value={s.controlScale ?? 1.05}
                  onChange={(e) => onUpdateSettings({ controlScale: Number(e.target.value) })}
                  className="w-full metro-slider"
                />
              </div>

              <div className="space-y-2 pt-2 border-t border-cyan-500/15">
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-white">HUD Panel Opacity</div>
                    <div className="text-[11px] text-cyan-200/70">Adjust translucency over the 3D viewport</div>
                  </div>
                  <span className="font-mono-tab text-sm font-bold text-emerald-300">
                    {Math.round((s.hudOpacity ?? 0.92) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.45}
                  max={1.0}
                  step={0.05}
                  value={s.hudOpacity ?? 0.92}
                  onChange={(e) => onUpdateSettings({ hudOpacity: Number(e.target.value) })}
                  className="w-full metro-slider"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-cyan-500/15">
                <div>
                  <div className="text-xs font-bold text-white">Universal Display Auto-Scale</div>
                  <div className="text-[11px] text-cyan-200/70">Fits 16:9, 20:9 notches & tablets automatically</div>
                </div>
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#030d14] border border-cyan-500/20">
                  {(
                    [
                      { id: 'auto', label: 'Auto Fit' },
                      { id: 0.85, label: '85%' },
                      { id: 0.95, label: '95%' },
                      { id: 1, label: '100%' },
                      { id: 1.1, label: '110%' },
                    ] as Array<{ id: UiScaleSetting; label: string }>
                  ).map((sc) => (
                    <button
                      key={String(sc.id)}
                      type="button"
                      onClick={() => onUpdateSettings({ uiScale: sc.id })}
                      className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                        (s.uiScale ?? 'auto') === sc.id
                          ? 'bg-cyan-500 text-[#031016]'
                          : 'text-cyan-100/75 hover:text-white'
                      }`}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'audio' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/20 space-y-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-white">Master Volume</span>
                  <span className="font-mono-tab font-bold text-cyan-300">{Math.round(s.volume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={s.volume}
                  onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) })}
                  className="w-full metro-slider"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-cyan-500/15">
                <div>
                  <div className="text-xs font-bold text-white">Bangladeshi Female PA Announcements</div>
                  <div className="text-[11px] text-cyan-200/70">Ding-dong chime + warm Dhaka station voice</div>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ announcements: !s.announcements })}
                  className={`min-h-[38px] px-4 rounded-lg text-xs font-bold cursor-pointer ${
                    s.announcements ? 'bg-emerald-500 text-[#031016]' : 'bg-[#081b26] text-cyan-200/60'
                  }`}
                >
                  {s.announcements ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-cyan-500/15">
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-cyan-200">PA Language</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'both', label: 'BN + EN' },
                        { id: 'bn', label: 'বাংলা' },
                        { id: 'en', label: 'English' },
                      ] as const
                    ).map((lang) => (
                      <button
                        key={lang.id}
                        type="button"
                        onClick={() => onUpdateSettings({ announcementLang: lang.id })}
                        className={`py-2 rounded text-[11px] font-bold border cursor-pointer ${
                          (s.announcementLang ?? 'both') === lang.id
                            ? 'bg-cyan-500 text-[#031016] border-cyan-200'
                            : 'bg-[#071a26] text-cyan-100/80 border-cyan-500/20'
                        }`}
                      >
                        {lang.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-cyan-200">Speaker Acoustic Style</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: 'studio', label: 'Studio' },
                        { id: 'warm_pa', label: 'Warm Cabin' },
                        { id: 'terminal', label: 'Station Hall' },
                      ] as Array<{ id: PaVoiceStyle; label: string }>
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => onUpdateSettings({ paVoiceStyle: st.id })}
                        className={`py-2 rounded text-[11px] font-bold border cursor-pointer ${
                          (s.paVoiceStyle ?? 'studio') === st.id
                            ? 'bg-emerald-500 text-[#031016] border-emerald-200'
                            : 'bg-[#071a26] text-cyan-100/80 border-cyan-500/20'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Custom Station PA Audio Customizer */}
            <div className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/25 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">Custom Station Voice Uploader (.mp3 / .wav)</div>
                  <div className="text-[11px] text-cyan-200/70">
                    Replace any station announcement with your own recorded Bangladeshi female voice clip
                  </div>
                </div>
                {Object.keys(customClips).length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearAllClips()}
                    className="px-2.5 py-1.5 rounded-lg bg-red-950/70 border border-red-500/35 text-red-200 text-[10px] font-bold cursor-pointer shrink-0"
                  >
                    Clear All ({Object.keys(customClips).length})
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={selectedClipKey}
                  onChange={(e) => {
                    setSelectedClipKey(e.target.value);
                    setUploadStatus(null);
                  }}
                  className="flex-1 min-h-[42px] px-3 rounded-lg bg-[#081b26] border border-cyan-500/30 text-xs text-white font-medium"
                >
                  {CLIP_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {customClips[opt.key] ? `★ ${opt.label}` : opt.label}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1.5 shrink-0">
                  {onPreviewClip && (
                    <button
                      type="button"
                      onClick={() => onPreviewClip(selectedClipKey)}
                      className="min-h-[42px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Test</span>
                    </button>
                  )}

                  <label className="min-h-[42px] px-3 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-[#031016] text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="audio/*,.mp3,.wav,.ogg,.m4a"
                      onChange={(e) => void handleFileUpload(e)}
                      className="hidden"
                    />
                  </label>

                  {selectedMeta && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteClip(selectedClipKey)}
                      className="min-h-[42px] px-2.5 rounded-lg bg-red-900/60 hover:bg-red-800 border border-red-400/40 text-red-100 flex items-center justify-center cursor-pointer"
                      title="Delete custom clip & use built-in voice"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-cyan-200/80">
                <span>
                  {selectedMeta ? (
                    <span className="text-emerald-300 font-semibold flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" /> Custom clip active: {selectedMeta.fileName}
                    </span>
                  ) : (
                    'Using built-in Bangladeshi female studio PA voice'
                  )}
                </span>
                {uploadStatus && <span className="text-amber-300">{uploadStatus}</span>}
              </div>
            </div>
          </div>
        )}

        {tab === 'simulation' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  {
                    key: 'showSpeedGuide' as const,
                    title: 'Station Stop Target Bar',
                    desc: 'Precision docking meter within 120m of PSD marker',
                    def: true,
                  },
                  {
                    key: 'atpAutoProtect' as const,
                    title: 'ATP Auto-Protect Braking',
                    desc: 'Automatic brake intervention on severe overspeed or red signal',
                    def: false,
                  },
                  {
                    key: 'slipAssist' as const,
                    title: 'Monsoon Wheel-Slip Assist',
                    desc: 'Stabilizes traction in heavy Dhaka rainstorms',
                    def: true,
                  },
                  {
                    key: 'showEnergyMonitor' as const,
                    title: 'Traction & Regen Meter',
                    desc: 'Show live kWh power draw & regenerative brake recovery in HUD',
                    def: true,
                  },
                ] as const
              ).map((item) => {
                const enabled = s[item.key] ?? item.def;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onUpdateSettings({ [item.key]: !enabled })}
                    className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/20 flex items-center justify-between gap-3 text-left cursor-pointer hover:border-cyan-400/45"
                  >
                    <div>
                      <div className="text-xs font-bold text-white">{item.title}</div>
                      <div className="text-[11px] text-cyan-200/70 mt-0.5">{item.desc}</div>
                    </div>
                    <span
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 ${
                        enabled ? 'bg-emerald-500 text-[#031016]' : 'bg-[#09202e] text-cyan-200/60'
                      }`}
                    >
                      {enabled ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>

            {onResetSave && (
              <div className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/20 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[11px] text-cyan-200/75">
                  <Shield className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>Package: com.techsomadhan.dhakametropro</span>
                </div>
                <button
                  type="button"
                  onClick={onResetSave}
                  className="min-h-[38px] px-3.5 rounded-lg bg-red-950/75 hover:bg-red-900/75 border border-red-500/40 text-red-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Save</span>
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'camera' && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/20 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-white">Cab & Interior Field of View (FOV)</div>
                  <div className="text-[11px] text-cyan-200/70">Wider FOV reveals more side mirrors & platform signals</div>
                </div>
                <span className="font-mono-tab text-sm font-bold text-cyan-300">{s.cabFov ?? 64}°</span>
              </div>
              <input
                type="range"
                min={52}
                max={82}
                step={2}
                value={s.cabFov ?? 64}
                onChange={(e) => onUpdateSettings({ cabFov: Number(e.target.value) })}
                className="w-full metro-slider"
              />
            </div>

            {onSetCamera && (
              <div className="p-3.5 rounded-xl bg-[#05141e] border border-cyan-500/20 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-white">Active Camera Angle</div>
                  {onResetCamera && (
                    <button
                      type="button"
                      onClick={onResetCamera}
                      className="px-2.5 py-1 rounded bg-amber-400/20 border border-amber-400/50 text-amber-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset 360° Look</span>
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {CAMERA_MODES.map((cm) => (
                    <button
                      key={cm.id}
                      type="button"
                      onClick={() => onSetCamera(cm.id)}
                      className={`min-h-[42px] px-3 rounded-lg border text-xs font-bold cursor-pointer ${
                        activeCameraMode === cm.id
                          ? 'bg-cyan-500 text-[#031016] border-cyan-200'
                          : 'bg-[#071a26] text-cyan-100/80 border-cyan-500/20 hover:text-white'
                      }`}
                    >
                      {cm.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (inline) return content;

  return (
    <div className="fixed inset-0 z-40 pointer-events-auto bg-black/75 flex items-center justify-center p-3 sm:p-5">
      {content}
    </div>
  );
}
