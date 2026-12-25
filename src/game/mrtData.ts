import type {
  DailyChallengeDef,
  FarePolicy,
  LiveryDef,
  MissionDef,
  PlayerSave,
  StationDef,
  TycoonState,
  WeatherPreset,
} from './types';

export const TOTAL_LINE_LENGTH_M = 20100; // 20.1 km MRT Line-6
export const DEPOT_START_Z_M = -235; // Uttara Diabari Depot Inspection Shed track
export const TRAIN_LENGTH_M = 120; // 6-car train (~20m each)
export const TRAIN_CAR_COUNT = 6;
export const CAR_LENGTH_M = 19.6;
export const CAR_GAP_M = 0.5;
export const VIADUCT_HEIGHT_M = 10.5; // Height above Dhaka ground level
export const TRACK_GAUGE_OFFSET_X = 2.1; // Right-hand track X offset (double track)

export const STATIONS: StationDef[] = [
  {
    index: 0,
    id: 'uttara-north',
    nameEn: 'Uttara North',
    nameBn: 'উত্তরা উত্তর',
    code: 'UN',
    distanceM: 0,
    platformLengthM: 180,
    landmark: 'Diabari Depot & Lake',
    curveRadius: 0,
    speedLimitKmh: 60,
    side: 'center',
  },
  {
    index: 1,
    id: 'uttara-center',
    nameEn: 'Uttara Center',
    nameBn: 'উত্তরা সেন্টার',
    code: 'UC',
    distanceM: 1200,
    platformLengthM: 180,
    landmark: 'Sector 18 Residential',
    curveRadius: 1200,
    speedLimitKmh: 85,
    side: 'left',
  },
  {
    index: 2,
    id: 'uttara-south',
    nameEn: 'Uttara South',
    nameBn: 'উত্তরা দক্ষিণ',
    code: 'US',
    distanceM: 2550,
    platformLengthM: 180,
    landmark: 'Uttara Sector 16',
    curveRadius: 0,
    speedLimitKmh: 90,
    side: 'right',
  },
  {
    index: 3,
    id: 'pallabi',
    nameEn: 'Pallabi',
    nameBn: 'পল্লবী',
    code: 'PB',
    distanceM: 4250,
    platformLengthM: 180,
    landmark: 'Mirpur 12 Link Road',
    curveRadius: -950,
    speedLimitKmh: 80,
    side: 'left',
  },
  {
    index: 4,
    id: 'mirpur-11',
    nameEn: 'Mirpur 11',
    nameBn: 'মিরপুর ১১',
    code: 'M11',
    distanceM: 5600,
    platformLengthM: 180,
    landmark: 'Purabi Commercial Hub',
    curveRadius: 0,
    speedLimitKmh: 85,
    side: 'right',
  },
  {
    index: 5,
    id: 'mirpur-10',
    nameEn: 'Mirpur 10',
    nameBn: 'মিরপুর ১০',
    code: 'M10',
    distanceM: 6900,
    platformLengthM: 180,
    landmark: 'Mirpur 10 Roundabout & Stadium',
    curveRadius: 720,
    speedLimitKmh: 70,
    side: 'left',
  },
  {
    index: 6,
    id: 'kazipara',
    nameEn: 'Kazipara',
    nameBn: 'কাজীপাড়া',
    code: 'KP',
    distanceM: 8150,
    platformLengthM: 180,
    landmark: 'Begum Rokeya Sarani',
    curveRadius: 0,
    speedLimitKmh: 85,
    side: 'right',
  },
  {
    index: 7,
    id: 'shewrapara',
    nameEn: 'Shewrapara',
    nameBn: 'শেওড়াপাড়া',
    code: 'SP',
    distanceM: 9250,
    platformLengthM: 180,
    landmark: 'Shewrapara Bazaar',
    curveRadius: -1050,
    speedLimitKmh: 85,
    side: 'left',
  },
  {
    index: 8,
    id: 'agargaon',
    nameEn: 'Agargaon',
    nameBn: 'আগারগাঁও',
    code: 'AG',
    distanceM: 10850,
    platformLengthM: 180,
    landmark: 'Sher-e-Bangla Nagar',
    curveRadius: 800,
    speedLimitKmh: 75,
    side: 'right',
  },
  {
    index: 9,
    id: 'bijoy-sarani',
    nameEn: 'Bijoy Sarani',
    nameBn: 'বিজয় সরণি',
    code: 'BS',
    distanceM: 12150,
    platformLengthM: 180,
    landmark: 'Parliament Approach',
    curveRadius: 680,
    speedLimitKmh: 70,
    side: 'left',
  },
  {
    index: 10,
    id: 'farmgate',
    nameEn: 'Farmgate',
    nameBn: 'ফার্মগেট',
    code: 'FG',
    distanceM: 13500,
    platformLengthM: 180,
    landmark: 'Farmgate Overpass & Park',
    curveRadius: 0,
    speedLimitKmh: 75,
    side: 'right',
  },
  {
    index: 11,
    id: 'karwan-bazar',
    nameEn: 'Karwan Bazar',
    nameBn: 'কারওয়ান বাজার',
    code: 'KB',
    distanceM: 14700,
    platformLengthM: 180,
    landmark: 'Sonargaon Business District',
    curveRadius: -850,
    speedLimitKmh: 80,
    side: 'left',
  },
  {
    index: 12,
    id: 'shahbagh',
    nameEn: 'Shahbagh',
    nameBn: 'শাহবাগ',
    code: 'SB',
    distanceM: 16000,
    platformLengthM: 180,
    landmark: 'National Museum & Square',
    curveRadius: 720,
    speedLimitKmh: 75,
    side: 'right',
  },
  {
    index: 13,
    id: 'dhaka-university',
    nameEn: 'Dhaka University',
    nameBn: 'ঢাকা বিশ্ববিদ্যালয়',
    code: 'DU',
    distanceM: 17150,
    platformLengthM: 180,
    landmark: 'TSC & Curzon Heritage Zone',
    curveRadius: 0,
    speedLimitKmh: 70,
    side: 'left',
  },
  {
    index: 14,
    id: 'bangladesh-secretariat',
    nameEn: 'Bangladesh Secretariat',
    nameBn: 'বাংলাদেশ সচিবালয়',
    code: 'SEC',
    distanceM: 18550,
    platformLengthM: 180,
    landmark: 'Press Club & Topkhana',
    curveRadius: -680,
    speedLimitKmh: 65,
    side: 'right',
  },
  {
    index: 15,
    id: 'motijheel',
    nameEn: 'Motijheel',
    nameBn: 'মতিঝিল',
    code: 'MJ',
    distanceM: 20100,
    platformLengthM: 190,
    landmark: 'Bangladesh Bank & CBD',
    curveRadius: 0,
    speedLimitKmh: 55,
    side: 'center',
  },
];

export const MISSIONS: MissionDef[] = [
  {
    id: 'mission-1-orientation',
    number: 1,
    titleEn: 'Orientation Run',
    titleBn: 'প্রশিক্ষণ',
    description: 'Smooth morning run from Uttara North to Uttara South. Practice notch control and precision stops.',
    startStationIndex: 0,
    endStationIndex: 2,
    weather: 'morning',
    timeOfDayHour: 7.5,
    targetDurationSec: 170,
    rewardTaka: 1200,
    xpReward: 180,
    difficulty: 'Easy',
  },
  {
    id: 'mission-2-uttara-mirpur',
    number: 2,
    titleEn: 'Uttara to Mirpur',
    titleBn: 'উত্তরা থেকে মিরপুর',
    description: 'Serve six stations southward into the bustling Mirpur 10 roundabout while holding schedule.',
    startStationIndex: 0,
    endStationIndex: 5,
    weather: 'morning',
    timeOfDayHour: 9.0,
    targetDurationSec: 410,
    rewardTaka: 2400,
    xpReward: 340,
    difficulty: 'Easy',
  },
  {
    id: 'mission-3-mirpur-express',
    number: 3,
    titleEn: 'Mirpur Express Skip-Stop',
    titleBn: 'মিরপুর এক্সপ্রেস',
    description: 'Golden sunset express skipping Kazipara & Shewrapara, stopping only at Mirpur 10, Agargaon, Bijoy Sarani & Farmgate.',
    startStationIndex: 4,
    endStationIndex: 10,
    weather: 'sunset',
    timeOfDayHour: 17.25,
    targetDurationSec: 390,
    rewardTaka: 3800,
    xpReward: 520,
    difficulty: 'Medium',
    express: true,
    stoppingStations: [4, 5, 8, 9, 10],
  },
  {
    id: 'mission-4-rush-hour',
    number: 4,
    titleEn: 'Office Rush Hour',
    titleBn: 'অফিস আওয়ার',
    description: 'Heavy evening demand from Agargaon to Motijheel. Heavy passenger mass extends braking distances along tight curves.',
    startStationIndex: 8,
    endStationIndex: 15,
    weather: 'sunset',
    timeOfDayHour: 18.0,
    targetDurationSec: 520,
    rewardTaka: 5200,
    xpReward: 720,
    difficulty: 'Hard',
  },
  {
    id: 'mission-5-monsoon-night',
    number: 5,
    titleEn: 'Monsoon Night Shift',
    titleBn: 'বর্ষার রাত',
    description: 'Full 20.1 km MRT Line-6 shift in heavy monsoon rain. Watch wet-rail wheel slip, use track sand, and respect red-signal holds.',
    startStationIndex: 0,
    endStationIndex: 15,
    weather: 'monsoon',
    timeOfDayHour: 21.5,
    targetDurationSec: 1120,
    rewardTaka: 9500,
    xpReward: 1200,
    difficulty: 'Expert',
  },
  {
    id: 'mission-6-express-corridor',
    number: 6,
    titleEn: 'Motijheel Non-Stop Express',
    titleBn: 'মতিঝিল এক্সপ্রেস',
    description: '20.1 km Express Skip-Stop across Dhaka: stops only at Uttara North, Pallabi, Mirpur 10, Agargaon, Farmgate & Motijheel.',
    startStationIndex: 0,
    endStationIndex: 15,
    weather: 'morning',
    timeOfDayHour: 8.5,
    targetDurationSec: 840,
    rewardTaka: 8400,
    xpReward: 1050,
    difficulty: 'Hard',
    express: true,
    stoppingStations: [0, 3, 5, 8, 10, 15],
  },
  {
    id: 'mission-7-diabari-shunting',
    number: 7,
    titleEn: 'Diabari Depot Shunting',
    titleBn: 'দিয়াবাড়ি ডিপো শান্টিং',
    description: 'Power up cab inside Uttara Diabari Inspection Shed, roll out under 25 km/h yard limit, switch onto Line-6 & open doors at Uttara South.',
    startStationIndex: 0,
    endStationIndex: 2,
    weather: 'morning',
    timeOfDayHour: 6.2,
    targetDurationSec: 230,
    rewardTaka: 3200,
    xpReward: 460,
    difficulty: 'Medium',
    shunting: true,
  },
];

export function getExpressStoppingStations(startIdx: number, endIdx: number): number[] {
  const majorHubs = new Set([0, 3, 5, 8, 10, 12, 15]);
  const list: number[] = [];
  for (let i = startIdx; i <= endIdx; i++) {
    if (i === startIdx || i === endIdx || majorHubs.has(i)) {
      list.push(i);
    }
  }
  return list;
}

export const LIVERIES: LiveryDef[] = [
  {
    id: 'mrt_classic',
    name: 'MRT Line-6 Classic',
    subtitle: 'Authentic stainless steel with emerald green & vermilion red stripes',
    price: 0,
    bodyHex: '#D6DEE0',
    primaryStripeHex: '#008C45',
    accentStripeHex: '#D62828',
    roofHex: '#5B676B',
    cabFrameHex: '#0F2B24',
    metalness: 0.72,
    roughness: 0.28,
  },
  {
    id: 'bijoy_heritage',
    name: 'Bijoy 52 Heritage',
    subtitle: 'Deep bottle green body with crimson band and brushed gold trim',
    price: 3500,
    bodyHex: '#0D4731',
    primaryStripeHex: '#C81E24',
    accentStripeHex: '#E0B44C',
    roofHex: '#2C3D36',
    cabFrameHex: '#091F17',
    metalness: 0.55,
    roughness: 0.32,
  },
  {
    id: 'night_express',
    name: 'Night Express',
    subtitle: 'Matte obsidian graphite with illuminated emerald accent strip',
    price: 6000,
    bodyHex: '#1C2426',
    primaryStripeHex: '#10B981',
    accentStripeHex: '#E53935',
    roofHex: '#121819',
    cabFrameHex: '#0A0F10',
    metalness: 0.65,
    roughness: 0.34,
  },
  {
    id: 'monsoon_silver',
    name: 'Monsoon Silver',
    subtitle: 'High-polish pearl silver engineered for rain visibility',
    price: 8500,
    bodyHex: '#EEF3F4',
    primaryStripeHex: '#0E7C7B',
    accentStripeHex: '#DC2626',
    roofHex: '#7A8B8E',
    cabFrameHex: '#102426',
    metalness: 0.85,
    roughness: 0.18,
  },
];

export const DAILY_CHALLENGES: DailyChallengeDef[] = [
  {
    id: 'ch-precision',
    title: 'Sharp Marksman',
    description: 'Land 3 precision stops within ±0.5 m of the PSD marker.',
    target: 3,
    rewardTaka: 1500,
    metric: 'precision_stops',
  },
  {
    id: 'ch-stations',
    title: 'Commuter Backbone',
    description: 'Complete passenger boarding at 8 MRT Line-6 stations.',
    target: 8,
    rewardTaka: 1800,
    metric: 'stations_completed',
  },
  {
    id: 'ch-monsoon',
    title: 'Monsoon Captain',
    description: 'Drive 5 km through active Monsoon Rain conditions.',
    target: 5,
    rewardTaka: 2200,
    metric: 'rain_km',
  },
];

export const WEATHER_META: Record<
  WeatherPreset,
  { label: string; short: string; skyHex: string; fogHex: string; fogDensity: number; wetGrip: number }
> = {
  morning: {
    label: 'Crisp Morning',
    short: 'Morning',
    skyHex: '#8EC5E8',
    fogHex: '#B6D9EE',
    fogDensity: 0.0022,
    wetGrip: 1.0,
  },
  sunset: {
    label: 'Golden Sunset',
    short: 'Sunset',
    skyHex: '#D87C4B',
    fogHex: '#C77E58',
    fogDensity: 0.0026,
    wetGrip: 1.0,
  },
  night: {
    label: 'Night Mode',
    short: 'Night',
    skyHex: '#0A1324',
    fogHex: '#0E192D',
    fogDensity: 0.0028,
    wetGrip: 0.96,
  },
  monsoon: {
    label: 'Monsoon Rain',
    short: 'Monsoon',
    skyHex: '#23313B',
    fogHex: '#2B3A44',
    fogDensity: 0.0044,
    wetGrip: 0.78,
  },
};

export const UPGRADE_PRICES = [0, 1200, 2600, 4800, 7500]; // Index = current level (1..4) -> next level cost

export const TYCOON_UPGRADE_PRICES = [0, 1800, 3800, 6800, 11500]; // For AFC gates, escalators, retail, ads
export const FLEET_TRAIN_PRICES = [0, 8500, 14000, 21000, 30000, 42000, 56000, 72000]; // Index = current fleetCount (1..7)
export const MAX_FLEET_SIZE = 8;

export const FARE_POLICY_META: Record<
  FarePolicy,
  {
    label: string;
    subtitle: string;
    multiplier: number;
    demandFactor: number;
    satisfactionDelta: number;
  }
> = {
  economy: {
    label: 'Economy',
    subtitle: '-20% fares · Highest ridership & commuter happiness',
    multiplier: 0.8,
    demandFactor: 1.24,
    satisfactionDelta: 6,
  },
  standard: {
    label: 'Standard',
    subtitle: 'Official DMTCL distance fares (৳20–৳100)',
    multiplier: 1.0,
    demandFactor: 1.0,
    satisfactionDelta: 2,
  },
  peak: {
    label: 'Peak Dynamic',
    subtitle: '+30% peak surcharge · High margin, tougher satisfaction',
    multiplier: 1.3,
    demandFactor: 0.84,
    satisfactionDelta: -5,
  },
};

/** Authentic Dhaka MRT Line-6 distance-based fare in BDT (৳20 min, ৳100 max at Standard) */
export function calculateMrtFareTaka(
  fromStationIdx: number,
  toStationIdx: number,
  policy: FarePolicy = 'standard',
  isRapidPass = false
): number {
  const from = STATIONS[Math.max(0, Math.min(STATIONS.length - 1, fromStationIdx))];
  const to = STATIONS[Math.max(0, Math.min(STATIONS.length - 1, toStationIdx))];
  const km = Math.abs(to.distanceM - from.distanceM) / 1000;
  // Base ৳20 for first 3 km, then ~৳5 per additional km, capped at ৳100 like DMTCL
  const rawStandard = Math.max(20, Math.min(100, Math.round((20 + Math.max(0, km - 2.5) * 4.7) / 5) * 5));
  const policyAdjusted = rawStandard * FARE_POLICY_META[policy].multiplier;
  // Rapid Pass / MRT Pass holders get authentic 10% loyalty discount!
  const discounted = isRapidPass ? policyAdjusted * 0.9 : policyAdjusted;
  return Math.max(15, Math.round(discounted));
}

/** Passive income per minute earned by additional AI-dispatched MRT trainsets */
export function getFleetPassivePerMin(tycoon: TycoonState): number {
  const extraTrains = Math.max(0, tycoon.fleetCount - 1);
  if (extraTrains === 0) return 0;
  const infraBoost = 1 + (tycoon.afcGateLevel - 1) * 0.08 + (tycoon.retailShopLevel - 1) * 0.1 + (tycoon.adScreenLevel - 1) * 0.12;
  const satFactor = 0.65 + (tycoon.stationSatisfaction / 100) * 0.55;
  return Math.round(extraTrains * 420 * infraBoost * FARE_POLICY_META[tycoon.farePolicy].multiplier * satFactor);
}

export const RANKS = [
  { name: 'Trainee Operator', minXp: 0 },
  { name: 'Junior Pilot', minXp: 250 },
  { name: 'Line-6 Driver', minXp: 700 },
  { name: 'Senior Captain', minXp: 1500 },
  { name: 'Chief Metro Officer', minXp: 2800 },
  { name: 'MRT Master Pilot', minXp: 4600 },
];

export function getRankInfo(xp: number): { name: string; level: number; progress: number; nextXp: number } {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) {
    if (xp >= RANKS[i].minXp) idx = i;
  }
  const current = RANKS[idx];
  const next = RANKS[idx + 1];
  if (!next) {
    return { name: current.name, level: idx + 1, progress: 1, nextXp: current.minXp };
  }
  const progress = Math.max(0, Math.min(1, (xp - current.minXp) / (next.minXp - current.minXp)));
  return { name: current.name, level: idx + 1, progress, nextXp: next.minXp };
}

export const DEFAULT_TYCOON: TycoonState = {
  fleetCount: 1,
  afcGateLevel: 1,
  escalatorLevel: 1,
  retailShopLevel: 1,
  adScreenLevel: 1,
  farePolicy: 'standard',
  stationSatisfaction: 78,
  rapidPassRiders: 0,
  sjtRiders: 0,
  totalFareRevenue: 0,
  totalOperatingCost: 0,
  totalAncillaryRevenue: 0,
  unclaimedDispatchTaka: 0,
  lastDispatchTickMs: Date.now(),
};

export const DEFAULT_SAVE: PlayerSave = {
  walletTaka: 3500,
  xp: 0,
  completedMissions: [],
  ownedLiveries: ['mrt_classic'],
  equippedLivery: 'mrt_classic',
  upgrades: {
    braking: 1,
    acceleration: 1,
    headlights: 1,
  },
  tycoon: structuredClone(DEFAULT_TYCOON),
  bestStops: 0,
  totalKm: 0,
  totalStationsStopped: 0,
  precisionStopsCount: 0,
  rainKm: 0,
  onTimeStopsCount: 0,
  claimedChallenges: [],
  settings: {
    controlMode: 'pro',
    muted: false,
    volume: 0.86,
    announcements: true,
    announcementLang: 'both',
    paVoiceStyle: 'studio',
    showSpeedGuide: true,
    defaultWeather: 'morning',
    timeOfDay: 'morning',
    weatherCondition: 'clear',
    graphicsQuality: 'auto',
    shadowResolution: 1024,
    drawDistance: 'far',
    dynamicReflections: true,
    antiAliasing: true,
    fpsLimit: 60,
    uiScale: 'auto',
    controlScale: 1.08,
    hudOpacity: 0.9,
    atpAutoProtect: true,
    slipAssist: false,
    showEnergyMonitor: true,
    cabFov: 64,
  },
};

const SAVE_STORAGE_KEY = 'dhaka_metro_pro_save_v1';

export function loadPlayerSave(): PlayerSave {
  try {
    const raw = window.localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SAVE);
    const parsed = JSON.parse(raw) as Partial<PlayerSave>;
    const mergedTycoon: TycoonState = {
      ...DEFAULT_TYCOON,
      ...(parsed.tycoon ?? {}),
    };
    // Accrue offline/idle AI dispatch fleet revenue capped at 2 hours
    const now = Date.now();
    const elapsedMin = Math.max(0, Math.min(120, (now - (mergedTycoon.lastDispatchTickMs || now)) / 60000));
    if (mergedTycoon.fleetCount > 1 && elapsedMin >= 0.5) {
      mergedTycoon.unclaimedDispatchTaka += Math.round(elapsedMin * getFleetPassivePerMin(mergedTycoon));
      mergedTycoon.lastDispatchTickMs = now;
    } else if (!mergedTycoon.lastDispatchTickMs) {
      mergedTycoon.lastDispatchTickMs = now;
    }
    return {
      ...DEFAULT_SAVE,
      ...parsed,
      upgrades: {
        ...DEFAULT_SAVE.upgrades,
        ...(parsed.upgrades ?? {}),
      },
      tycoon: mergedTycoon,
      settings: {
        ...DEFAULT_SAVE.settings,
        ...(parsed.settings ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_SAVE);
  }
}

export function persistPlayerSave(save: PlayerSave): void {
  try {
    window.localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

/**
 * Smooth lateral centerline alignment across Dhaka MRT Line-6 (20.1 km).
 * Gently sweeps past Mirpur 10, Agargaon/Bijoy Sarani, Karwan Bazar, and Secretariat
 * so the viaduct feels authentically curved without breaking station geometry.
 */
export function getTrackCenterX(z: number): number {
  return (
    Math.sin(z * 0.00052) * 34 +
    Math.sin(z * 0.00145 + 0.8) * 14 +
    Math.cos(z * 0.00028) * 18 -
    18
  );
}

export function getTrackSlopeDXDZ(z: number): number {
  return (
    Math.cos(z * 0.00052) * 34 * 0.00052 +
    Math.cos(z * 0.00145 + 0.8) * 14 * 0.00145 -
    Math.sin(z * 0.00028) * 18 * 0.00028
  );
}

export function getTrackYaw(z: number): number {
  return Math.atan(getTrackSlopeDXDZ(z));
}

export function getSpeedLimitAtZ(z: number): number {
  // Uttara Diabari Depot Yard & Turnout strictly capped at 25 km/h
  if (z < -25) {
    return 25;
  }
  // Base line speed limit is 90 km/h, easing down near stations & tight curves
  let limit = 90;
  for (const st of STATIONS) {
    const d = Math.abs(z - st.distanceM);
    if (d < 130) {
      limit = Math.min(limit, st.speedLimitKmh);
    } else if (d < 340) {
      const t = (d - 130) / 210;
      const eased = st.speedLimitKmh + (90 - st.speedLimitKmh) * t;
      limit = Math.min(limit, Math.round(eased / 5) * 5);
    }
  }
  const curveSeverity = Math.abs(getTrackSlopeDXDZ(z));
  if (curveSeverity > 0.032) {
    limit = Math.min(limit, 75);
  }
  if (z > TOTAL_LINE_LENGTH_M - 300 || z < 200) {
    limit = Math.min(limit, 55);
  }
  return limit;
}

export function getLiveryById(id: string): LiveryDef {
  return LIVERIES.find((l) => l.id === id) ?? LIVERIES[0];
}
