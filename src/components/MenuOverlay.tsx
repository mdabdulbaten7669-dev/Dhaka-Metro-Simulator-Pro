import {
  Award,
  Building2,
  Check,
  CloudRain,
  Compass,
  CreditCard,
  Gauge,
  Moon,
  Play,
  Settings as SettingsIcon,
  Sun,
  Sunset,
  TrainFront,
  TrendingUp,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  DAILY_CHALLENGES,
  FARE_POLICY_META,
  FLEET_TRAIN_PRICES,
  getFleetPassivePerMin,
  getRankInfo,
  HORN_STYLES,
  LIVERIES,
  MAX_FLEET_SIZE,
  MISSIONS,
  STATIONS,
  TYCOON_UPGRADE_PRICES,
  UPGRADE_PRICES,
  WEATHER_META,
} from '../game/mrtData';
import type {
  FarePolicy,
  HornStyleId,
  LiveryId,
  MenuTab,
  MissionDef,
  PlayerSave,
  ServicePattern,
  TimeOfDayPreset,
  WeatherCondition,
  WeatherPreset,
} from '../game/types';
import { ProSettingsModal } from './ProSettingsModal';

interface MenuOverlayProps {
  save: PlayerSave;
  activeWeather: WeatherPreset;
  onStartQuickDrive: () => void;
  onStartMission: (mission: MissionDef) => void;
  onStartFreeDrive: (startStationIdx: number, weather: WeatherPreset, pattern?: ServicePattern) => void;
  onPreviewWeather: (weather: WeatherPreset) => void;
  onApplyEnvironment: (timeOfDay: TimeOfDayPreset, weatherCondition: WeatherCondition) => void;
  onPreviewClip: (clipKey: string) => void;
  onInvalidateCustomAudio: (clipKey?: string) => void;
  onBuyUpgrade: (key: 'braking' | 'acceleration' | 'headlights') => void;
  onSelectOrBuyLivery: (id: LiveryId) => void;
  onSelectOrBuyHorn: (id: HornStyleId) => void;
  onPreviewHorn: (id: HornStyleId) => void;
  onSetShowcase: (active: boolean, previewTrainId?: LiveryId) => void;
  onBuyFleetTrain: () => void;
  onUpgradeTycoon: (key: 'afcGateLevel' | 'escalatorLevel' | 'retailShopLevel' | 'adScreenLevel') => void;
  onSetFarePolicy: (policy: FarePolicy) => void;
  onClaimDispatchIncome: () => void;
  onClaimChallenge: (challengeId: string) => void;
  onUpdateSettings: (patch: Partial<PlayerSave['settings']>) => void;
  onResetSave: () => void;
}

const WEATHER_ICONS: Record<WeatherPreset, typeof Sun> = {
  morning: Sun,
  sunset: Sunset,
  night: Moon,
  monsoon: CloudRain,
};

export function MenuOverlay({
  save,
  activeWeather,
  onStartQuickDrive,
  onStartMission,
  onStartFreeDrive,
  onPreviewWeather,
  onApplyEnvironment,
  onPreviewClip,
  onInvalidateCustomAudio,
  onBuyUpgrade,
  onSelectOrBuyLivery,
  onSelectOrBuyHorn,
  onPreviewHorn,
  onSetShowcase,
  onBuyFleetTrain,
  onUpgradeTycoon,
  onSetFarePolicy,
  onClaimDispatchIncome,
  onClaimChallenge,
  onUpdateSettings,
  onResetSave,
}: MenuOverlayProps) {
  const [tab, setTab] = useState<MenuTab>('home');
  const [previewTrainId, setPreviewTrainId] = useState<LiveryId>(save.equippedLivery);
  const [freeStartIdx, setFreeStartIdx] = useState(0);
  const [freeWeather, setFreeWeather] = useState<WeatherPreset>(activeWeather);
  const [freePattern, setFreePattern] = useState<ServicePattern>('local');
  const rank = getRankInfo(save.xp);
  const nextMission = MISSIONS.find((m) => !save.completedMissions.includes(m.id)) ?? MISSIONS[0];

  useEffect(() => {
    onSetShowcase(tab === 'garage', previewTrainId);
    return () => {
      onSetShowcase(false);
    };
  }, [tab, previewTrainId, onSetShowcase]);

  const navItems: Array<{ id: MenuTab; label: string; icon: typeof Play }> = [
    { id: 'home', label: 'Dashboard', icon: Compass },
    { id: 'missions', label: 'Missions', icon: Play },
    { id: 'freedrive', label: 'Free Drive', icon: Gauge },
    { id: 'tycoon', label: 'Tycoon HQ', icon: Building2 },
    { id: 'challenges', label: 'Challenges', icon: Award },
    { id: 'garage', label: 'Train Store', icon: Wrench },
    { id: 'settings', label: 'Settings', icon: SettingsIcon },
  ];

  const getChallengeProgress = (metric: string): number => {
    if (metric === 'precision_stops') return save.precisionStopsCount;
    if (metric === 'stations_completed') return save.totalStationsStopped;
    if (metric === 'rain_km') return Math.floor(save.rainKm);
    return save.onTimeStopsCount;
  };

  const isStoreMode = tab === 'garage';

  return (
    <div
      className={`fixed inset-0 z-20 flex flex-col justify-between safe-pad ${
        isStoreMode
          ? 'pointer-events-none bg-gradient-to-t from-[#04100D]/90 via-[#04100D]/20 to-[#04100D]/70'
          : 'bg-gradient-to-r from-[#04100D]/88 via-[#04100D]/55 to-[#04100D]/28'
      }`}
    >
      {/* Top Bar: Brand Emblem · Rank/Wallet · Quick Weather & Mute */}
      <div className="pointer-events-auto flex items-center justify-between gap-4 border-b border-emerald-500/20 pb-3">
        <div className="flex items-center gap-3 min-w-0">
          {/* Bespoke Inline SVG MRT Line-6 Emblem */}
          <svg
            width="42"
            height="42"
            viewBox="0 0 42 42"
            fill="none"
            className="shrink-0"
            aria-label="MRT Line-6 emblem"
          >
            <rect width="42" height="42" rx="10" fill="#008C45" />
            <rect x="3" y="3" width="36" height="36" rx="8" stroke="#D62828" strokeWidth="2.5" />
            <path d="M10 27L16 13H26L32 27H27.5L26 23H16L14.5 27H10Z" fill="#F2F7F5" />
            <rect x="15" y="16" width="12" height="4.5" rx="1" fill="#05110E" />
            <circle cx="15" cy="29.5" r="2" fill="#F59E0B" />
            <circle cx="27" cy="29.5" r="2" fill="#F59E0B" />
          </svg>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#F2F7F5] leading-tight truncate">
              Dhaka Metro Simulator
            </h1>
            <div className="flex items-center gap-2 text-xs text-emerald-300/90 font-medium truncate">
              <span>MRT Line-6 Pro</span>
              <span aria-hidden="true">·</span>
              <span className="font-bengali">ঢাকা মেট্রোরেল</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="hidden md:flex flex-col items-end">
            <div className="text-xs font-semibold text-[#F2F7F5] whitespace-nowrap">
              Lv.{rank.level} {rank.name}
            </div>
            <div className="flex items-center gap-2 mt-1">
              <div className="w-24 h-1.5 bg-emerald-950 rounded-full overflow-hidden border border-emerald-500/20">
                <div
                  className="h-full bg-emerald-400 transition-transform origin-left"
                  style={{ transform: `scaleX(${rank.progress})` }}
                />
              </div>
              <span className="text-[11px] font-mono-tab text-emerald-300/80">{save.xp} XP</span>
            </div>
          </div>

          <div className="px-3.5 py-1.5 rounded-lg bg-[#081C17]/95 border border-emerald-500/30 font-display text-sm sm:text-base font-bold text-amber-300 tabular-nums whitespace-nowrap">
            ৳ {save.walletTaka.toLocaleString()}
          </div>

          <button
            type="button"
            onClick={() => onUpdateSettings({ muted: !save.settings.muted })}
            className="w-10 h-10 rounded-lg bg-[#081C17]/90 border border-emerald-500/25 flex items-center justify-center text-emerald-100 hover:bg-emerald-900/60 transition-colors cursor-pointer shrink-0"
            aria-label={save.settings.muted ? 'Unmute audio' : 'Mute audio'}
          >
            {save.settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main Content Area: Left Menu Rail + Active Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row gap-4 py-3 min-h-0 overflow-hidden">
        {/* Navigation Rail */}
        <nav className="pointer-events-auto flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible lg:w-48 shrink-0 pb-1 lg:pb-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer text-left ${
                  active
                    ? 'bg-emerald-600 text-white border border-emerald-400/50'
                    : 'bg-[#071915]/82 text-emerald-100/85 border border-emerald-500/15 hover:bg-emerald-950/90 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="hidden lg:block mt-auto pt-3 border-t border-emerald-500/15">
            <div className="text-[11px] text-emerald-300/75 font-medium mb-2">Sky & Weather</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(['morning', 'sunset', 'night', 'monsoon'] as WeatherPreset[]).map((w) => {
                const WIcon = WEATHER_ICONS[w];
                const isSel = activeWeather === w;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => {
                      setFreeWeather(w);
                      onPreviewWeather(w);
                    }}
                    className={`flex items-center justify-center gap-1 px-2 py-1.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                      isSel
                        ? 'bg-amber-400/20 text-amber-200 border border-amber-400/45'
                        : 'bg-[#071915]/80 text-emerald-200/75 border border-emerald-500/15 hover:text-white'
                    }`}
                  >
                    <WIcon className="w-3 h-3" />
                    <span>{WEATHER_META[w].short}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>

        {/* Active Panel */}
        <div
          className={`flex-1 min-w-0 min-h-0 ${
            isStoreMode ? 'flex flex-col justify-between gap-2 pointer-events-none' : 'overflow-y-auto metro-scroll pr-1 pointer-events-auto'
          }`}
        >
          {tab === 'home' && (
            <div className="flex flex-col justify-between h-full gap-4 max-w-3xl">
              {/* Hero Quick Drive Card */}
              <div className="relative overflow-hidden p-5 sm:p-6 rounded-xl bg-[#061813]/90 border border-emerald-500/35">
                <img
                  src="./textures/hero_dhaka.jpg"
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover opacity-35"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#051410]/95 via-[#061813]/82 to-[#061813]/45"
                />
                <div className="relative z-10">
                <div className="flex flex-wrap items-center gap-2 text-xs text-emerald-300 font-medium mb-2">
                  <span>Mission {nextMission.number}</span>
                  <span aria-hidden="true">·</span>
                  <span>{nextMission.difficulty}</span>
                  <span aria-hidden="true">·</span>
                  <span>{WEATHER_META[nextMission.weather].label}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300 tabular-nums">৳ {nextMission.rewardTaka.toLocaleString()}</span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                  {nextMission.titleEn}{' '}
                  <span className="font-bengali text-emerald-300 text-xl sm:text-2xl font-semibold ml-1">
                    {nextMission.titleBn}
                  </span>
                </h2>
                <p className="text-sm text-emerald-100/80 mt-2 max-w-xl leading-relaxed">
                  {nextMission.description}
                </p>

                <div className="flex flex-wrap items-center gap-3 mt-5">
                  <button
                    type="button"
                    onClick={onStartQuickDrive}
                    className="flex items-center gap-2.5 px-6 py-3 rounded-lg bg-[#00A651] hover:bg-emerald-500 text-white font-display font-bold text-sm sm:text-base tracking-wide cursor-pointer transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Start Drive</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartFreeDrive(0, activeWeather)}
                    className="px-5 py-3 rounded-lg bg-[#0B2620]/90 hover:bg-emerald-900/70 text-emerald-100 border border-emerald-500/30 font-medium text-sm cursor-pointer transition-colors"
                  >
                    Full 20.1 km Free Drive
                  </button>
                </div>
                </div>
              </div>

              {/* Compact Career Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-lg bg-[#061813]/84 border border-emerald-500/20">
                  <div className="text-[11px] text-emerald-300/75">Distance Driven</div>
                  <div className="font-display text-lg font-bold text-white tabular-nums mt-0.5">
                    {save.totalKm.toFixed(1)} km
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#061813]/84 border border-emerald-500/20">
                  <div className="text-[11px] text-emerald-300/75">Missions Cleared</div>
                  <div className="font-display text-lg font-bold text-white tabular-nums mt-0.5">
                    {save.completedMissions.length} / {MISSIONS.length}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#061813]/84 border border-emerald-500/20">
                  <div className="text-[11px] text-emerald-300/75">Stations Served</div>
                  <div className="font-display text-lg font-bold text-white tabular-nums mt-0.5">
                    {save.totalStationsStopped}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-[#061813]/84 border border-emerald-500/20">
                  <div className="text-[11px] text-emerald-300/75">Precision Stops</div>
                  <div className="font-display text-lg font-bold text-amber-300 tabular-nums mt-0.5">
                    {save.precisionStopsCount}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'missions' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-4xl">
              {MISSIONS.map((m) => {
                const done = save.completedMissions.includes(m.id);
                const startSt = STATIONS[m.startStationIndex];
                const endSt = STATIONS[m.endStationIndex];
                const distKm = ((endSt.distanceM - startSt.distanceM) / 1000).toFixed(1);
                return (
                  <div
                    key={m.id}
                    className="p-4 rounded-xl bg-[#061813]/88 border border-emerald-500/25 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-emerald-300/85">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>
                            Mission {m.number} · {m.difficulty} · {WEATHER_META[m.weather].short}
                          </span>
                          {m.express && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-400/50 text-[9px] font-mono-tab font-bold text-amber-200">
                              EXPRESS SKIP-STOP
                            </span>
                          )}
                          {m.shunting && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-[9px] font-mono-tab font-bold text-sky-200">
                              DEPOT SHUNTING
                            </span>
                          )}
                        </div>
                        {done && (
                          <span className="flex items-center gap-1 text-emerald-400 font-semibold shrink-0">
                            <Check className="w-3.5 h-3.5" /> Cleared
                          </span>
                        )}
                      </div>
                      <h3 className="font-display text-lg font-bold text-white mt-1">
                        {m.titleEn}{' '}
                        <span className="font-bengali text-emerald-300 text-base font-medium">
                          {m.titleBn}
                        </span>
                      </h3>
                      <div className="text-xs text-emerald-100/70 mt-1">
                        {startSt.nameEn} → {endSt.nameEn} · {distKm} km
                      </div>
                      <p className="text-xs text-emerald-100/75 mt-2 leading-relaxed">{m.description}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-emerald-500/15">
                      <span className="font-display text-sm font-bold text-amber-300 tabular-nums">
                        ৳ {m.rewardTaka.toLocaleString()} · +{m.xpReward} XP
                      </span>
                      <button
                        type="button"
                        onClick={() => onStartMission(m)}
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer transition-colors"
                      >
                        {done ? 'Replay' : 'Launch'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'freedrive' && (
            <div className="p-5 rounded-xl bg-[#061813]/88 border border-emerald-500/25 max-w-3xl space-y-5">
              <div>
                <h2 className="font-display text-xl font-bold text-white">Free Drive Departure</h2>
                <p className="text-xs text-emerald-200/75 mt-1">
                  Pick any MRT Line-6 station and weather condition to drive freely southward to Motijheel.
                </p>
              </div>

              <div>
                <div className="text-xs font-medium text-emerald-300 mb-2">Service Pattern</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'local', title: 'Local All-Stop', desc: 'Serve every station ahead' },
                      { id: 'express', title: 'Express Skip-Stop', desc: 'Fast skip-stop hubs with bonus' },
                      { id: 'shunting', title: 'Diabari Depot Shunt', desc: 'Depart Uttara Depot Yard (25 km/h)' },
                    ] as Array<{ id: ServicePattern; title: string; desc: string }>
                  ).map((pat) => (
                    <button
                      key={pat.id}
                      type="button"
                      onClick={() => {
                        setFreePattern(pat.id);
                        if (pat.id === 'shunting') setFreeStartIdx(0);
                      }}
                      className={`p-2.5 rounded-lg border text-left cursor-pointer transition-colors ${
                        freePattern === pat.id
                          ? 'bg-emerald-600/35 border-emerald-400 text-white'
                          : 'bg-[#081F19]/85 border-emerald-500/15 text-emerald-100/80 hover:border-emerald-400/50'
                      }`}
                    >
                      <div className="text-xs font-bold">{pat.title}</div>
                      <div className="text-[11px] text-emerald-200/75 mt-0.5">{pat.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-emerald-300 mb-2">
                  Starting Station {freePattern === 'shunting' ? '(Locked to Uttara North Depot)' : ''}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {STATIONS.slice(0, 15).map((st) => {
                    const disabled = freePattern === 'shunting' && st.index !== 0;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setFreeStartIdx(st.index)}
                        className={`p-2 rounded-lg text-left border transition-colors ${
                          disabled
                            ? 'bg-[#061511]/60 border-emerald-500/10 text-emerald-100/35 cursor-not-allowed'
                            : freeStartIdx === st.index
                              ? 'bg-emerald-600/35 border-emerald-400 text-white cursor-pointer'
                              : 'bg-[#081F19]/85 border-emerald-500/15 text-emerald-100/80 hover:border-emerald-400/50 cursor-pointer'
                        }`}
                      >
                        <div className="text-[11px] font-mono-tab text-emerald-300">
                          {String(st.index + 1).padStart(2, '0')} · {(st.distanceM / 1000).toFixed(1)} km
                        </div>
                        <div className="text-xs font-semibold truncate mt-0.5">{st.nameEn}</div>
                        <div className="font-bengali text-[11px] text-emerald-200/70 truncate">
                          {st.nameBn}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-emerald-300 mb-2">Lighting & Weather</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['morning', 'sunset', 'night', 'monsoon'] as WeatherPreset[]).map((w) => {
                    const WIcon = WEATHER_ICONS[w];
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => {
                          setFreeWeather(w);
                          onPreviewWeather(w);
                        }}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                          freeWeather === w
                            ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                            : 'bg-[#081F19]/85 border-emerald-500/15 text-emerald-100/80 hover:border-emerald-400/40'
                        }`}
                      >
                        <WIcon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{WEATHER_META[w].label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onStartFreeDrive(freePattern === 'shunting' ? 0 : freeStartIdx, freeWeather, freePattern)
                }
                className="flex items-center gap-2 px-6 py-3 rounded-lg bg-[#00A651] hover:bg-emerald-500 text-white font-display font-bold text-sm cursor-pointer transition-colors"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {freePattern === 'shunting'
                    ? 'Depart Uttara Diabari Depot'
                    : freePattern === 'express'
                      ? `Express from ${STATIONS[freeStartIdx].nameEn}`
                      : `Depart from ${STATIONS[freeStartIdx].nameEn}`}
                </span>
              </button>
            </div>
          )}

          {tab === 'tycoon' && (() => {
            const ty = save.tycoon;
            const totalCardRiders = ty.rapidPassRiders + ty.sjtRiders;
            const rapidSharePct =
              totalCardRiders > 0
                ? Math.round((ty.rapidPassRiders / totalCardRiders) * 100)
                : Math.min(90, 66 + (ty.afcGateLevel - 1) * 6);
            const netLifetimeProfit =
              ty.totalFareRevenue + ty.totalAncillaryRevenue - ty.totalOperatingCost;
            const passivePerMin = getFleetPassivePerMin(ty);
            const fleetMaxed = ty.fleetCount >= MAX_FLEET_SIZE;
            const nextTrainCost = fleetMaxed ? 0 : FLEET_TRAIN_PRICES[ty.fleetCount];
            const canBuyTrain = !fleetMaxed && save.walletTaka >= nextTrainCost;

            const infraCards: Array<{
              key: 'afcGateLevel' | 'escalatorLevel' | 'retailShopLevel' | 'adScreenLevel';
              title: string;
              desc: string;
              stat: string;
            }> = [
              {
                key: 'afcGateLevel',
                title: 'AFC Smart Card Gates',
                desc: 'Faster MRT Pass / Rapid Pass tap-in & tap-out turnstiles at all 16 stations.',
                stat: `Rapid Pass Share: ${Math.min(90, 66 + (ty.afcGateLevel - 1) * 6)}%`,
              },
              {
                key: 'escalatorLevel',
                title: 'Escalators & Lifts',
                desc: 'Reduces platform dwell time and increases commuter demand & satisfaction.',
                stat: `Boarding Flow: +${(ty.escalatorLevel - 1) * 10}%`,
              },
              {
                key: 'retailShopLevel',
                title: 'Retail Shops & Coffee Kiosks',
                desc: 'Concourse cafés and convenience stores earning passive revenue per stop.',
                stat: `Income/Stop: +৳${(ty.retailShopLevel - 1) * 180}`,
              },
              {
                key: 'adScreenLevel',
                title: 'Digital Ad Screens',
                desc: 'Animated LED sponsor displays along PSD platforms and concourses.',
                stat: `Ad Yield/Stop: +৳${(ty.adScreenLevel - 1) * 165}`,
              },
            ];

            return (
              <div className="space-y-4 max-w-4xl">
                {/* KPI Overview Row */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl bg-[#061813]/90 border border-emerald-500/25">
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-300/80">
                      <TrainFront className="w-3.5 h-3.5 text-emerald-400" /> Active Fleet
                    </div>
                    <div className="font-display text-xl font-bold text-white tabular-nums mt-0.5">
                      {ty.fleetCount} / {MAX_FLEET_SIZE}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#061813]/90 border border-emerald-500/25">
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-300/80">
                      <TrendingUp className="w-3.5 h-3.5 text-amber-300" /> Satisfaction
                    </div>
                    <div className="font-display text-xl font-bold text-emerald-300 tabular-nums mt-0.5">
                      {ty.stationSatisfaction}%
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#061813]/90 border border-emerald-500/25">
                    <div className="flex items-center gap-1.5 text-[11px] text-emerald-300/80">
                      <CreditCard className="w-3.5 h-3.5 text-sky-300" /> Rapid Pass Use
                    </div>
                    <div className="font-display text-xl font-bold text-sky-300 tabular-nums mt-0.5">
                      {rapidSharePct}%
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#061813]/90 border border-emerald-500/25">
                    <div className="text-[11px] text-emerald-300/80">Lifetime Net Profit</div>
                    <div className="font-display text-xl font-bold text-amber-300 tabular-nums mt-0.5">
                      ৳ {netLifetimeProfit.toLocaleString()}
                    </div>
                  </div>
                </div>

                {/* Fleet Expansion & AI Dispatch Revenue */}
                <div className="p-4 rounded-xl bg-[#061813]/90 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                      <span>MRT Line-6 Fleet Dispatch</span>
                      <span className="font-mono-tab text-xs text-emerald-300 font-semibold">
                        +৳ {passivePerMin.toLocaleString()}/min
                      </span>
                    </h3>
                    <p className="text-xs text-emerald-100/75 max-w-lg">
                      Purchase extra 6-car MRT trainsets to run automatic peak-hour services between Uttara North and Motijheel, earning continuous fare income.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {ty.unclaimedDispatchTaka > 0 && (
                      <button
                        type="button"
                        onClick={onClaimDispatchIncome}
                        className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#05110E] font-display font-bold text-xs tabular-nums cursor-pointer transition-colors"
                      >
                        Collect ৳ {ty.unclaimedDispatchTaka.toLocaleString()}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!canBuyTrain}
                      onClick={onBuyFleetTrain}
                      className={`px-4 py-2 rounded-lg font-display font-bold text-xs tabular-nums transition-colors ${
                        fleetMaxed
                          ? 'bg-emerald-900/40 text-emerald-300/70 cursor-default'
                          : canBuyTrain
                            ? 'bg-[#00A651] hover:bg-emerald-500 text-white cursor-pointer'
                            : 'bg-[#0c261f] text-emerald-200/40 cursor-not-allowed'
                      }`}
                    >
                      {fleetMaxed ? 'Max Fleet Owned' : `Buy Trainset · ৳ ${nextTrainCost.toLocaleString()}`}
                    </button>
                  </div>
                </div>

                {/* Fare Pricing Policy */}
                <div className="p-4 rounded-xl bg-[#061813]/90 border border-emerald-500/25 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-white">Fare Pricing Policy (MRT Pass / SJT)</h3>
                    <span className="text-[11px] text-emerald-200/70">10% discount applies automatically for Rapid Pass riders</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(['economy', 'standard', 'peak'] as FarePolicy[]).map((pol) => {
                      const meta = FARE_POLICY_META[pol];
                      const active = ty.farePolicy === pol;
                      return (
                        <button
                          key={pol}
                          type="button"
                          onClick={() => onSetFarePolicy(pol)}
                          className={`p-3 rounded-lg border text-left cursor-pointer transition-colors ${
                            active
                              ? 'bg-emerald-600/35 border-emerald-400 text-white'
                              : 'bg-[#09201a] border-emerald-500/20 text-emerald-100/80 hover:border-emerald-400/50'
                          }`}
                        >
                          <div className="text-xs font-display font-bold flex items-center justify-between">
                            <span>{meta.label}</span>
                            <span className="font-mono-tab text-[11px] text-amber-300">
                              {Math.round(meta.multiplier * 100)}%
                            </span>
                          </div>
                          <div className="text-[11px] text-emerald-100/70 mt-1">{meta.subtitle}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Station Infrastructure & Business Upgrades */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {infraCards.map((card) => {
                    const lvl = ty[card.key];
                    const isMax = lvl >= 5;
                    const cost = isMax ? 0 : TYCOON_UPGRADE_PRICES[lvl];
                    const affordable = !isMax && save.walletTaka >= cost;
                    return (
                      <div
                        key={card.key}
                        className="p-3.5 rounded-xl bg-[#061813]/90 border border-emerald-500/25 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center justify-between text-sm font-bold text-white">
                            <span>{card.title}</span>
                            <span className="font-mono-tab text-emerald-300 text-xs">Lv.{lvl}/5</span>
                          </div>
                          <p className="text-[11px] text-emerald-100/70 mt-1">{card.desc}</p>
                          <div className="text-[11px] font-mono-tab text-amber-300 mt-1.5">{card.stat}</div>
                          <div className="flex gap-1 mt-2">
                            {[1, 2, 3, 4, 5].map((pip) => (
                              <div
                                key={pip}
                                className={`h-1.5 flex-1 rounded-full ${
                                  pip <= lvl ? 'bg-emerald-400' : 'bg-emerald-950'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!affordable}
                          onClick={() => onUpgradeTycoon(card.key)}
                          className={`w-full py-2 rounded-lg text-xs font-bold tabular-nums transition-colors ${
                            isMax
                              ? 'bg-emerald-900/40 text-emerald-300/70 cursor-default'
                              : affordable
                                ? 'bg-[#00A651] hover:bg-emerald-500 text-white cursor-pointer'
                                : 'bg-[#0c261f] text-emerald-200/40 cursor-not-allowed'
                          }`}
                        >
                          {isMax ? 'Max Level' : `Invest · ৳ ${cost.toLocaleString()}`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {tab === 'challenges' && (
            <div className="space-y-3 max-w-2xl">
              {DAILY_CHALLENGES.map((ch) => {
                const prog = getChallengeProgress(ch.metric);
                const frac = Math.min(1, prog / ch.target);
                const claimed = save.claimedChallenges.includes(ch.id);
                const canClaim = frac >= 1 && !claimed;
                return (
                  <div
                    key={ch.id}
                    className="p-4 rounded-xl bg-[#061813]/88 border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex-1 min-w-0">
                      <h3 className="font-display text-base font-bold text-white">{ch.title}</h3>
                      <p className="text-xs text-emerald-100/75 mt-0.5">{ch.description}</p>
                      <div className="flex items-center gap-3 mt-2.5">
                        <div className="flex-1 h-2 bg-emerald-950 rounded-full overflow-hidden border border-emerald-500/20">
                          <div
                            className="h-full bg-emerald-400 transition-transform origin-left"
                            style={{ transform: `scaleX(${frac})` }}
                          />
                        </div>
                        <span className="text-xs font-mono-tab text-emerald-200 whitespace-nowrap">
                          {Math.min(prog, ch.target)} / {ch.target}
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 flex items-center gap-3">
                      <span className="font-display text-sm font-bold text-amber-300 tabular-nums">
                        ৳ {ch.rewardTaka.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        disabled={!canClaim}
                        onClick={() => onClaimChallenge(ch.id)}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                          claimed
                            ? 'bg-emerald-900/40 text-emerald-300/70 cursor-default'
                            : canClaim
                              ? 'bg-amber-400 hover:bg-amber-300 text-[#05110E] cursor-pointer'
                              : 'bg-[#0b231d] text-emerald-200/40 cursor-not-allowed'
                        }`}
                      >
                        {claimed ? 'Claimed' : 'Claim'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'garage' && (
            <>
              {/* Open Interactive 360° Turntable Showcase Window (pointer-events pass straight to Three.js canvas!) */}
              <div className="flex-1 min-h-[150px] sm:min-h-[210px] flex items-start justify-between p-2 pointer-events-none">
                <div className="px-3 py-1.5 rounded-xl bg-[#04100D]/85 border border-emerald-400/35 text-xs text-emerald-100">
                  <div className="font-display font-bold text-white flex items-center gap-2">
                    <TrainFront className="w-4 h-4 text-emerald-400" />
                    <span>{LIVERIES.find((l) => l.id === previewTrainId)?.name}</span>
                  </div>
                  <div className="text-[11px] text-emerald-300/85 font-mono-tab">
                    Drag 360° to inspect train · Pinch / Scroll to Zoom
                  </div>
                </div>
              </div>

              {/* Scrollable Store Drawer */}
              <div className="pointer-events-auto max-h-[52vh] overflow-y-auto metro-scroll space-y-3 pr-1">
                {/* 4 Trainsets Fleet Store */}
                <div className="p-3.5 rounded-xl bg-[#061813]/92 border border-emerald-500/30">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <h3 className="font-display text-sm sm:text-base font-bold text-white">
                      MRT Fleet Store (Tap to Inspect 360°)
                    </h3>
                    <span className="text-[11px] font-mono-tab text-emerald-300">
                      {save.ownedLiveries.length} / {LIVERIES.length} Unlocked
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {LIVERIES.map((liv) => {
                      const owned = save.ownedLiveries.includes(liv.id);
                      const equipped = save.equippedLivery === liv.id;
                      const previewing = previewTrainId === liv.id;
                      const canBuy = !owned && save.walletTaka >= liv.price;
                      return (
                        <div
                          key={liv.id}
                          onClick={() => setPreviewTrainId(liv.id)}
                          className={`p-3 rounded-xl border flex flex-col justify-between gap-2 cursor-pointer transition-colors ${
                            previewing
                              ? 'bg-emerald-900/45 border-amber-300'
                              : equipped
                                ? 'bg-emerald-900/30 border-emerald-400'
                                : 'bg-[#09201a]/90 border-emerald-500/20 hover:border-emerald-400/60'
                          }`}
                        >
                          <div>
                            <div className="h-6 rounded flex overflow-hidden border border-white/15 mb-2">
                              <div className="flex-1" style={{ backgroundColor: liv.bodyHex }} />
                              <div className="w-6" style={{ backgroundColor: liv.primaryStripeHex }} />
                              <div className="w-3" style={{ backgroundColor: liv.accentStripeHex }} />
                              <div className="w-2" style={{ backgroundColor: liv.ledStripHex }} />
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-bold text-white truncate">{liv.name}</span>
                              <span className="text-[9px] font-mono-tab px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 shrink-0">
                                {liv.badge}
                              </span>
                            </div>
                            <div className="text-[10px] text-emerald-100/70 mt-0.5 leading-snug">
                              {liv.subtitle}
                            </div>

                            {/* Train Performance Stat Bars */}
                            <div className="mt-2 space-y-1 text-[10px] font-mono-tab">
                              <div className="flex items-center justify-between text-cyan-200">
                                <span>TOP SPEED</span>
                                <span className="font-bold text-white">{liv.topSpeedKmh} km/h</span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="w-9 text-emerald-300/80">BRAKE</span>
                                <div className="flex-1 h-1.5 rounded-full bg-emerald-950 overflow-hidden">
                                  <div className="h-full bg-amber-400" style={{ width: `${liv.brakeRating}%` }} />
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="w-9 text-emerald-300/80">ACCEL</span>
                                <div className="flex-1 h-1.5 rounded-full bg-emerald-950 overflow-hidden">
                                  <div className="h-full bg-cyan-400" style={{ width: `${liv.accelRating}%` }} />
                                </div>
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={!owned && !canBuy}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewTrainId(liv.id);
                              onSelectOrBuyLivery(liv.id);
                            }}
                            className={`w-full min-h-[36px] rounded-lg text-xs font-bold tabular-nums transition-colors ${
                              equipped
                                ? 'bg-emerald-500/25 text-emerald-200 cursor-default'
                                : owned
                                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                                  : canBuy
                                    ? 'bg-amber-400 hover:bg-amber-300 text-[#05110E] cursor-pointer'
                                    : 'bg-[#0c261f] text-emerald-200/40 cursor-not-allowed'
                            }`}
                          >
                            {equipped ? 'Equipped' : owned ? 'Equip' : `Buy · ৳ ${liv.price.toLocaleString()}`}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Horns Store with Live Audio Test */}
                <div className="p-3.5 rounded-xl bg-[#061813]/92 border border-emerald-500/30">
                  <h3 className="font-display text-sm sm:text-base font-bold text-white mb-2.5">
                    Custom Train Horns (Test Audio Live)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {HORN_STYLES.map((h) => {
                      const owned = save.ownedHorns.includes(h.id);
                      const equipped = save.equippedHorn === h.id;
                      const canBuy = !owned && save.walletTaka >= h.price;
                      return (
                        <div
                          key={h.id}
                          className={`p-3 rounded-xl border flex flex-col justify-between gap-2 ${
                            equipped
                              ? 'bg-emerald-900/35 border-emerald-400'
                              : 'bg-[#09201a]/90 border-emerald-500/20'
                          }`}
                        >
                          <div>
                            <div className="text-xs font-bold text-white">{h.name}</div>
                            <div className="text-[10px] text-emerald-100/70 mt-0.5">{h.subtitle}</div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onPreviewHorn(h.id)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[#08262e] hover:bg-cyan-900/70 border border-cyan-400/40 text-cyan-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Volume2 className="w-3.5 h-3.5" /> Test
                            </button>
                            <button
                              type="button"
                              disabled={!owned && !canBuy}
                              onClick={() => onSelectOrBuyHorn(h.id)}
                              className={`flex-1 min-h-[34px] rounded-lg text-[11px] font-bold tabular-nums transition-colors ${
                                equipped
                                  ? 'bg-emerald-500/25 text-emerald-200 cursor-default'
                                  : owned
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer'
                                    : canBuy
                                      ? 'bg-amber-400 hover:bg-amber-300 text-[#05110E] cursor-pointer'
                                      : 'bg-[#0c261f] text-emerald-200/40 cursor-not-allowed'
                              }`}
                            >
                              {equipped ? 'Active' : owned ? 'Equip' : `৳ ${h.price.toLocaleString()}`}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Performance Upgrades */}
                <div className="p-3.5 rounded-xl bg-[#061813]/92 border border-emerald-500/30">
                  <h3 className="font-display text-sm sm:text-base font-bold text-white mb-2.5">
                    Train Performance Upgrades
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {(
                      [
                        { key: 'braking', title: 'Electro-Pneumatic Brakes', desc: 'Harder service & E-Brake clamping force' },
                        { key: 'acceleration', title: 'VVVF Traction Inverter', desc: 'Faster launch torque and acceleration' },
                        { key: 'headlights', title: 'LED Headlight Optics', desc: 'Extended night & monsoon visibility' },
                      ] as const
                    ).map((u) => {
                      const lvl = save.upgrades[u.key];
                      const isMax = lvl >= 5;
                      const cost = isMax ? 0 : UPGRADE_PRICES[lvl];
                      const affordable = !isMax && save.walletTaka >= cost;
                      return (
                        <div
                          key={u.key}
                          className="p-3 rounded-lg bg-[#09201a]/90 border border-emerald-500/20 flex flex-col justify-between gap-2.5"
                        >
                          <div>
                            <div className="flex items-center justify-between text-xs font-semibold text-white">
                              <span>{u.title}</span>
                              <span className="font-mono-tab text-emerald-300">Lv.{lvl}/5</span>
                            </div>
                            <p className="text-[10px] text-emerald-100/70 mt-0.5">{u.desc}</p>
                            <div className="flex gap-1 mt-2">
                              {[1, 2, 3, 4, 5].map((pip) => (
                                <div
                                  key={pip}
                                  className={`h-1.5 flex-1 rounded-full ${
                                    pip <= lvl ? 'bg-emerald-400' : 'bg-emerald-950'
                                  }`}
                                />
                              ))}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!affordable}
                            onClick={() => onBuyUpgrade(u.key)}
                            className={`w-full min-h-[36px] rounded-lg text-xs font-bold tabular-nums transition-colors ${
                              isMax
                                ? 'bg-emerald-900/40 text-emerald-300/70 cursor-default'
                                : affordable
                                  ? 'bg-[#00A651] hover:bg-emerald-500 text-white cursor-pointer'
                                  : 'bg-[#0c261f] text-emerald-200/40 cursor-not-allowed'
                            }`}
                          >
                            {isMax ? 'Max Level' : `Upgrade · ৳ ${cost.toLocaleString()}`}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'settings' && (
            <ProSettingsModal
              inline
              save={save}
              onUpdateSettings={onUpdateSettings}
              onApplyEnvironment={onApplyEnvironment}
              onPreviewClip={onPreviewClip}
              onInvalidateCustomAudio={onInvalidateCustomAudio}
              onResetSave={onResetSave}
            />
          )}
        </div>
      </div>

      {/* Bottom Interactive 16-Station MRT Line-6 Progress Line */}
      <div className="pointer-events-auto pt-2.5 border-t border-emerald-500/20">
        <div className="flex items-center justify-between text-[11px] text-emerald-200/80 mb-1.5">
          <span className="font-medium">
            Interactive MRT Line-6 Route (20.1 km · Click station to start Free Drive)
          </span>
          <span className="font-mono-tab text-emerald-300 hidden sm:inline">
            W/S Notch · Space Door · F Sand · A PA · G ATO · H Horn · C Cam · L Light · E E-Brake
          </span>
        </div>
        <div className="relative flex items-center justify-between gap-1 overflow-x-auto pb-1">
          <div className="absolute left-3 right-3 top-[7px] h-0.5 bg-emerald-600/50 pointer-events-none" />
          {STATIONS.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onStartFreeDrive(Math.min(st.index, 14), activeWeather)}
              className="group relative z-10 flex flex-col items-center shrink-0 min-w-[44px] cursor-pointer"
              title={`Start Free Drive from ${st.nameEn} (${st.nameBn})`}
            >
              <span className="w-3.5 h-3.5 rounded-full bg-[#061813] border-2 border-emerald-400 group-hover:bg-amber-300 group-hover:border-white transition-colors" />
              <span className="text-[10px] font-mono-tab text-emerald-200/85 group-hover:text-white mt-1">
                {st.code}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
