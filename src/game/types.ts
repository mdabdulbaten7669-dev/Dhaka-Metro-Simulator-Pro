export type WeatherPreset = 'morning' | 'sunset' | 'night' | 'monsoon';

export type TimeOfDayPreset = 'morning' | 'noon' | 'sunset' | 'night';

export type WeatherCondition = 'clear' | 'rain' | 'fog';

export type PaVoiceStyle = 'studio' | 'warm_pa' | 'terminal';

export type ShadowResolutionSetting = 'off' | 512 | 1024 | 2048;

export type DrawDistanceSetting = 'short' | 'medium' | 'far';

export type FpsLimitSetting = 30 | 60 | 120;

export type CameraMode = 'cab' | 'desk' | 'cabin' | 'chase' | 'drone' | 'platform' | 'nose';

export type ControlMode = 'pro' | 'casual';

export type DirectionMode = 'FWD' | 'REV';

export type NotchValue = -4 | -3 | -2 | -1 | 0 | 1 | 2 | 3 | 4;

export type AppScreen = 'menu' | 'playing' | 'paused' | 'results';

export type MenuTab = 'home' | 'missions' | 'freedrive' | 'tycoon' | 'challenges' | 'garage' | 'settings';

export type FarePolicy = 'economy' | 'standard' | 'peak';

export type LiveryId = 'mrt_classic' | 'padma_bullet' | 'sonar_bangla' | 'cyber_maglev';

export type HornStyleId = 'standard' | 'express_air' | 'sonar_brass' | 'cyber_synth';

export interface StationDef {
  index: number;
  id: string;
  nameEn: string;
  nameBn: string;
  code: string;
  distanceM: number; // Cumulative position along 20.1 km line (0 .. 20100)
  platformLengthM: number;
  landmark: string;
  curveRadius: number;
  speedLimitKmh: number;
  side: 'left' | 'right' | 'center';
}

export type QualityTier = 'ultra' | 'high' | 'balanced';

export type GraphicsQualitySetting = 'auto' | QualityTier;

export type UiScaleSetting = 'auto' | number;

export type ServicePattern = 'local' | 'express' | 'shunting';

export type AtpAlarmType = 'none' | 'overspeed' | 'red_signal' | 'ebrake' | 'wheel_slip';

export type SignalAspect = 'green' | 'yellow' | 'red';

export interface MissionDef {
  id: string;
  number: number;
  titleEn: string;
  titleBn: string;
  description: string;
  startStationIndex: number;
  endStationIndex: number;
  weather: WeatherPreset;
  timeOfDayHour: number;
  targetDurationSec: number;
  rewardTaka: number;
  xpReward: number;
  difficulty: 'Easy' | 'Medium' | 'Hard' | 'Expert';
  express?: boolean; // Skip minor halts for express time bonus
  stoppingStations?: number[]; // Explicit stopping station indices when express is true
  shunting?: boolean; // Starts inside Uttara Diabari Depot Yard
}

export interface LiveryDef {
  id: LiveryId;
  name: string;
  badge: string;
  subtitle: string;
  price: number;
  bodyHex: string;
  primaryStripeHex: string;
  accentStripeHex: string;
  roofHex: string;
  cabFrameHex: string;
  ledStripHex: string;
  hudAccent: 'emerald' | 'cyan' | 'gold' | 'violet';
  noseStyle: 'standard' | 'bullet' | 'executive' | 'cyber';
  topSpeedKmh: number;
  accelRating: number;
  brakeRating: number;
  comfortRating: number;
  metalness: number;
  roughness: number;
}

export interface HornDef {
  id: HornStyleId;
  name: string;
  subtitle: string;
  price: number;
  freq1: number;
  freq2: number;
  waveform: 'sawtooth' | 'triangle' | 'sine' | 'square';
}

export interface UpgradeState {
  braking: number; // 1..5
  acceleration: number; // 1..5
  headlights: number; // 1..5
}

export interface TycoonState {
  fleetCount: number; // 1..8 active 6-car trainsets
  afcGateLevel: number; // 1..5 Smart Card gate speed & MRT Pass adoption
  escalatorLevel: number; // 1..5 Faster passenger flow & satisfaction
  retailShopLevel: number; // 1..5 Station coffee/retail kiosk income
  adScreenLevel: number; // 1..5 Digital signage advertising income
  farePolicy: FarePolicy;
  stationSatisfaction: number; // 0..100
  rapidPassRiders: number;
  sjtRiders: number;
  totalFareRevenue: number;
  totalOperatingCost: number;
  totalAncillaryRevenue: number;
  unclaimedDispatchTaka: number;
  lastDispatchTickMs: number;
}

export interface DriverTask {
  id: string;
  title: string;
  titleBn: string;
  rewardTaka: number;
  progress: number;
  target: number;
  completed: boolean;
}

export interface CardTapEvent {
  stationNameEn: string;
  stationNameBn: string;
  rapidPassCount: number;
  sjtCount: number;
  exitedCount: number;
  avgFareTaka: number;
  fareRevenueTaka: number;
  ancillaryTaka: number;
  operatingCostTaka: number;
}

export interface DailyChallengeDef {
  id: string;
  title: string;
  description: string;
  target: number;
  rewardTaka: number;
  metric: 'precision_stops' | 'stations_completed' | 'rain_km' | 'on_time_stops';
}

export type AnnouncementLang = 'both' | 'bn' | 'en';

export type HeadlightMode = 0 | 1 | 2; // 0=Off, 1=Low Beam, 2=High Beam

export interface AnnouncementItem {
  id: number;
  kind: 'welcome' | 'door_closing' | 'next_station' | 'arriving' | 'terminus' | 'ebrake' | 'manual';
  textBn: string;
  textEn: string;
}

export interface PlayerSave {
  walletTaka: number;
  xp: number;
  completedMissions: string[];
  ownedLiveries: LiveryId[];
  equippedLivery: LiveryId;
  ownedHorns: HornStyleId[];
  equippedHorn: HornStyleId;
  upgrades: UpgradeState;
  tycoon: TycoonState;
  bestStops: number;
  totalKm: number;
  totalStationsStopped: number;
  precisionStopsCount: number;
  rainKm: number;
  onTimeStopsCount: number;
  claimedChallenges: string[];
  settings: {
    controlMode: ControlMode;
    muted: boolean;
    volume: number;
    announcements: boolean;
    announcementLang: AnnouncementLang;
    paVoiceStyle: PaVoiceStyle;
    showSpeedGuide: boolean;
    defaultWeather: WeatherPreset;
    timeOfDay: TimeOfDayPreset;
    weatherCondition: WeatherCondition;
    graphicsQuality: GraphicsQualitySetting;
    shadowResolution: ShadowResolutionSetting;
    drawDistance: DrawDistanceSetting;
    dynamicReflections: boolean;
    antiAliasing: boolean;
    fpsLimit: FpsLimitSetting;
    uiScale: UiScaleSetting;
    controlScale: number; // 0.8 .. 1.5
    hudOpacity: number; // 0.45 .. 1.0
    atpAutoProtect: boolean;
    slipAssist: boolean;
    showEnergyMonitor: boolean;
    cabFov: number; // 52 .. 82
  };
}

export interface StopEvaluation {
  stationNameEn: string;
  stationNameBn: string;
  errorM: number; // abs meters from stop marker
  signedErrorM: number; // + overshoot, - undershoot
  grade: 'PERFECT' | 'GOOD' | 'OK' | 'MISSED';
  bonusTaka: number;
  onTimeDeltaSec: number; // negative = early, positive = late
}

export interface RunResultSummary {
  missionTitleEn: string;
  missionTitleBn: string;
  isFreeDrive: boolean;
  stationsServed: number;
  totalStationsToServe: number;
  distanceKm: number;
  elapsedSec: number;
  scheduleDeltaSec: number;
  avgStopErrorM: number;
  perfectStops: number;
  overspeedSeconds: number;
  comfortPercent: number;
  passengersCarried: number;
  rapidPassUsed: number;
  sjtUsed: number;
  fareRevenueTaka: number;
  ancillaryRevenueTaka: number;
  operatingCostTaka: number;
  earnedTaka: number;
  earnedXp: number;
  rating: 'S' | 'A' | 'B' | 'C';
  bonusBreakdown: Array<{ label: string; amount: number }>;
}

export interface HudSnapshot {
  screen: AppScreen;
  zMeters: number;
  speedKmh: number;
  speedLimitKmh: number;
  notch: NotchValue;
  casualThrottle: number;
  direction: DirectionMode;
  eBrakeActive: boolean;
  atoEnabled: boolean;
  doorsOpen: boolean;
  doorProgress: number; // 0 closed .. 1 open
  boardingProgress: number; // 0..1 when doors open at station
  headlightsOn: boolean;
  headlightMode: HeadlightMode;
  cabinLightsOn: boolean;
  wipersOn: boolean;
  cameraMode: CameraMode;
  weather: WeatherPreset;
  currentStationIndex: number;
  nextStationIndex: number;
  endStationIndex: number;
  startStationIndex: number;
  distanceToNextM: number;
  inStationZone: boolean;
  stopErrorM: number | null;
  readyToDepart: boolean;
  clockText: string;
  scheduleDeltaSec: number;
  isOverspeeding: boolean;
  sessionTaka: number;
  sessionFareTaka: number;
  sessionAncillaryTaka: number;
  sessionOperatingCostTaka: number;
  sessionRapidPassCount: number;
  sessionSjtCount: number;
  lastCardTapEvent: CardTapEvent | null;
  farePolicy: FarePolicy;
  stationSatisfaction: number;
  fleetCount: number;
  servedStations: number[];
  lastStopEval: StopEvaluation | null;
  passengersWaiting: number;
  passengersOnboard: number;
  comfortPercent: number;
  activeAnnouncement: AnnouncementItem | null;
  hornActive: boolean;
  pantographSpark: boolean;
  isSoftwareGl: boolean;
  missionTitleEn: string;
  missionTitleBn: string;
  isFreeDrive: boolean;
  errorBanner: string | null;
  cameraLookOffsetActive: boolean;
  cabinWalkZ: number;
  driverTasks: DriverTask[];
  taskToast: { title: string; rewardTaka: number } | null;
  activeQualityTier: QualityTier;
  fpsEstimate: number;
  atpAlarm: AtpAlarmType;
  signalAspect: SignalAspect;
  signalDistanceM: number | null;
  wheelSlipActive: boolean;
  sandActive: boolean;
  sandRemaining: number; // 0..100
  passengerLoadFactor: number; // 0.85..1.35 mass scaling
  isExpressMode: boolean;
  isShuntingMode: boolean;
  stoppingStations: number[];
  depotCleared: boolean;
  cabSwitchNotice: string | null;
  pantographUp: boolean;
  energyUsedKwh: number;
  energyRegenKwh: number;
  stationSide: StationDef['side'];
  timeOfDay: TimeOfDayPreset;
  weatherCondition: WeatherCondition;
  brakeCylinderBar: number;
  stoppingDistanceM: number;
  recommendedNotch: NotchValue;
  etaSeconds: number;
  equippedTrainId: LiveryId;
  hudAccent: LiveryDef['hudAccent'];
}
