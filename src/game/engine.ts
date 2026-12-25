import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { MetroAudioEngine } from './audioEngine';
import {
  calculateMrtFareTaka,
  CAR_GAP_M,
  CAR_LENGTH_M,
  DEPOT_START_Z_M,
  FARE_POLICY_META,
  getExpressStoppingStations,
  getHornById,
  getLiveryById,
  getSpeedLimitAtZ,
  getTrackCenterX,
  getTrackSlopeDXDZ,
  getTrackYaw,
  MISSIONS,
  STATIONS,
  TOTAL_LINE_LENGTH_M,
  TRACK_GAUGE_OFFSET_X,
  TRAIN_CAR_COUNT,
  VIADUCT_HEIGHT_M,
  WEATHER_META,
} from './mrtData';
import {
  buildPbrMapsFromImage,
  CabClusterCanvas,
  createArrivalBoardTexture,
  createBrickApartmentTextures,
  createBuildingFacadeTextures,
  createCabGlassReflectionTexture,
  createCommercialPlazaTextures,
  createConcreteTexture,
  createConstructionTexture,
  createContactShadowTexture,
  createDhakaParallaxSkylineTexture,
  createGlassTowerTextures,
  createMrtRouteStripTexture,
  createPillarLabelTexture,
  createRoadTexture,
  createSkyDomeTexture,
  createStationSignTexture,
  createStopDistanceMarkerTexture,
  createStopTargetSignTexture,
  createTrackBedTexture,
  createWindshieldRainTexture,
  loadImageAsync,
} from './textures';
import type {
  AnnouncementItem,
  AppScreen,
  AtpAlarmType,
  CameraMode,
  CardTapEvent,
  ControlMode,
  DirectionMode,
  DrawDistanceSetting,
  DriverTask,
  FpsLimitSetting,
  HeadlightMode,
  HornStyleId,
  HudSnapshot,
  LiveryDef,
  LiveryId,
  MissionDef,
  NotchValue,
  PlayerSave,
  QualityTier,
  RunResultSummary,
  ServicePattern,
  ShadowResolutionSetting,
  SignalAspect,
  StationDef,
  StopEvaluation,
  TimeOfDayPreset,
  WeatherCondition,
  WeatherPreset,
} from './types';

// Pre-allocated math helpers for zero GC in render loop
const _dummy = new THREE.Object3D();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3();
const _color = new THREE.Color();

interface StationRuntime {
  def: StationDef;
  group: THREE.Group;
  psdDoorsLeft: THREE.Mesh[];
  psdDoorsRight: THREE.Mesh[];
  psdIndicators: THREE.MeshStandardMaterial[];
  afcReaderMats: THREE.MeshStandardMaterial[];
  afcFlaps: THREE.Mesh[];
  passengers: Array<{
    group: THREE.Group;
    baseLocalX: number;
    baseLocalZ: number;
    side: number;
    walkPhase: number;
    walkDir: number; // -1 boarding, +1 exiting
  }>;
  boardMaterial: THREE.MeshStandardMaterial;
  canopyLightMat: THREE.MeshStandardMaterial;
  stopMarkerMat: THREE.MeshBasicMaterial;
  stopBeaconMat: THREE.MeshStandardMaterial;
  stopApproachMat: THREE.MeshStandardMaterial;
}

interface TrainCarRuntime {
  group: THREE.Group;
  doorsLeft: THREE.Mesh[];
  doorsRight: THREE.Mesh[];
  wheels: THREE.Object3D[];
}

interface TrafficVehicle {
  zOffset: number; // Relative to corridor window
  laneX: number;
  speed: number; // m/s
  type: number; // 0=bus, 1=sedan, 2=cng
  colorHex: number;
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onStopEvaluated: (evalResult: StopEvaluation, stationIndex: number) => void;
  onRunFinished: (summary: RunResultSummary, missionId: string | null) => void;
  onDistanceTick: (deltaKm: number, inRain: boolean) => void;
}

const CORRIDOR_HALF_SPAN = 420; // meters rendered around train
const VIADUCT_SEG_LEN = 20; // meters per viaduct segment
const VIADUCT_COUNT = Math.floor((CORRIDOR_HALF_SPAN * 2) / VIADUCT_SEG_LEN) + 2;
const PILLAR_SPACING = 24;
const PILLAR_COUNT = 38;
const MAST_SPACING = 28;
const MAST_COUNT = 34;

export class DhakaMetroEngine {
  private readonly mountEl: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  public readonly audio: MetroAudioEngine;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private isSoftwareGl = false;
  private maxAnisotropy = 4;

  // Auto Phone Quality Scaler
  private activeQualityTier: QualityTier = 'ultra';
  private qualityCooldownSec = 0;
  private fpsSampleTime = 0;
  private fpsSampleFrames = 0;
  private fpsEstimate = 60;

  // Lighting & Sky
  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private fog!: THREE.FogExp2;
  private skyDome!: THREE.Mesh;
  private skylineNearMesh!: THREE.Mesh;
  private skylineFarMesh!: THREE.Mesh;
  private skylineNearMat!: THREE.MeshStandardMaterial;
  private skylineFarMat!: THREE.MeshStandardMaterial;
  private sunShaftsGroup!: THREE.Group;
  private sunShaftMat!: THREE.MeshBasicMaterial;
  private skyTextures: Record<WeatherPreset, THREE.Texture>;
  private envTextures: Partial<Record<WeatherPreset, THREE.Texture>> = {};
  private pmremGenerator!: THREE.PMREMGenerator;

  // Shared materials updated by livery/weather/high-res PBR textures
  private bodyMat!: THREE.MeshPhysicalMaterial;
  private primaryStripeMat!: THREE.MeshStandardMaterial;
  private accentStripeMat!: THREE.MeshStandardMaterial;
  private ledStripMat!: THREE.MeshStandardMaterial;
  private roofMat!: THREE.MeshStandardMaterial;
  private cabFrameMat!: THREE.MeshStandardMaterial;
  private windowEmissiveMat!: THREE.MeshStandardMaterial;
  private buildingMat!: THREE.MeshStandardMaterial;
  private glassTowerMat!: THREE.MeshStandardMaterial;
  private commercialMat!: THREE.MeshStandardMaterial;
  private billboardMat!: THREE.MeshStandardMaterial;
  private constructionMat!: THREE.MeshStandardMaterial;
  private concreteMat!: THREE.MeshStandardMaterial;
  private roadMat!: THREE.MeshStandardMaterial;
  private trackMat!: THREE.MeshStandardMaterial;
  private platMat!: THREE.MeshStandardMaterial;
  private groundMat!: THREE.MeshStandardMaterial;
  private coachFloorMat!: THREE.MeshStandardMaterial;
  private coachLedMat!: THREE.MeshStandardMaterial;
  private coachPointLight!: THREE.PointLight;
  private headlightBeamMat!: THREE.MeshBasicMaterial;
  private headlightLensMat!: THREE.MeshBasicMaterial;
  private headlightSpot!: THREE.SpotLight;

  // Procedural corridor pools (instanced for 60 FPS across 20.1 km)
  private viaductSpans!: THREE.InstancedMesh;
  private parapetLeft!: THREE.InstancedMesh;
  private parapetRight!: THREE.InstancedMesh;
  private railLeftA!: THREE.InstancedMesh;
  private railLeftB!: THREE.InstancedMesh;
  private railRightA!: THREE.InstancedMesh;
  private railRightB!: THREE.InstancedMesh;
  private thirdRailL!: THREE.InstancedMesh;
  private thirdRailR!: THREE.InstancedMesh;
  private roadMesh!: THREE.InstancedMesh;
  private pillars!: THREE.InstancedMesh;
  private pillarCaps!: THREE.InstancedMesh;
  private catenaryMasts!: THREE.InstancedMesh;
  private catenaryArms!: THREE.InstancedMesh;
  private catenaryWires!: THREE.InstancedMesh;
  private streetLamps!: THREE.InstancedMesh;
  private buildings!: THREE.InstancedMesh;
  private glassTowers!: THREE.InstancedMesh;
  private commercialPlazas!: THREE.InstancedMesh;
  private rooftopBillboards!: THREE.InstancedMesh;
  private rooftopGardens!: THREE.InstancedMesh;
  private constructionTowers!: THREE.InstancedMesh;
  private craneMasts!: THREE.InstancedMesh;
  private craneJibs!: THREE.InstancedMesh;
  private waterTanks!: THREE.InstancedMesh;
  private treeTrunks!: THREE.InstancedMesh;
  private treeCanopies!: THREE.InstancedMesh;
  private mosquesGroup!: THREE.Group;
  private flyoversGroup!: THREE.Group;
  private footOverbridgesGroup!: THREE.Group;
  private depotGroup!: THREE.Group;
  private trafficMeshes!: THREE.InstancedMesh;
  private trafficLights!: THREE.InstancedMesh;
  private trafficVehicles: TrafficVehicle[] = [];

  // All 16 MRT Line-6 stations
  private stations: StationRuntime[] = [];

  // Hero 6-car train + interactive 3D cab interior + wipers + sparks
  private trainCars: TrainCarRuntime[] = [];
  private cabInteriorGroup!: THREE.Group;
  private leadNoseMesh!: THREE.Mesh;
  private leadWindshieldMesh!: THREE.Mesh;
  private cabWindshieldRainOverlay!: THREE.Mesh;
  private cabGlassSheenOverlay!: THREE.Mesh;
  private cabLeverPivot!: THREE.Group;
  private cabDirLever!: THREE.Mesh;
  private cabEBrakeBtn!: THREE.Mesh;
  private cabHeadlightKnob!: THREE.Mesh;
  private cabWiperKnob!: THREE.Mesh;
  private cabDoorBtn!: THREE.Mesh;
  private cabHornBtn!: THREE.Mesh;
  private cabSandBtn!: THREE.Mesh;
  private cabAlarmLampMat!: THREE.MeshStandardMaterial;
  private cabSlipLampMat!: THREE.MeshStandardMaterial;
  private cabInteractiveTargets: Array<{ mesh: THREE.Object3D; action: string; label: string }> = [];
  private cabRaycaster = new THREE.Raycaster();
  private cabCluster!: CabClusterCanvas;
  private wiperLeft!: THREE.Group;
  private wiperRight!: THREE.Group;
  private wiperExtLeft!: THREE.Group;
  private wiperExtRight!: THREE.Group;
  private pantographArm!: THREE.Group;
  private sparkGroup!: THREE.Group;
  private sparkPoints!: THREE.Points;
  private sparkVel: Float32Array;
  private sparkLife: Float32Array;
  private sparkLight!: THREE.PointLight;
  private rainLines!: THREE.LineSegments;
  private rainPositions!: Float32Array;
  private motionStreaksLines!: THREE.LineSegments;
  private motionStreaksMat!: THREE.LineBasicMaterial;
  private headlightCones: THREE.Mesh[] = [];
  private groundPlane!: THREE.Mesh;
  private stopZonePointLight!: THREE.PointLight;

  // Oncoming opposite-bound MRT Line-6 train & live 3-aspect track signals (with dynamic red holds)
  private oncomingCars: THREE.Group[] = [];
  private oncomingZ = 1400;
  private oncomingWhooshPlayed = false;
  private blockSignals: Array<{
    z: number;
    green: THREE.MeshBasicMaterial;
    yellow: THREE.MeshBasicMaterial;
    red: THREE.MeshBasicMaterial;
    holdSec: number;
    holdArmed: boolean;
    tripped: boolean;
  }> = [];

  // Passenger Coach Interior Walkthrough (Car 2)
  private passengerCoachInteriorGroup!: THREE.Group;
  private coachExtMeshes: THREE.Object3D[] = [];
  private coachStandingPassengers: Array<{ group: THREE.Group; phase: number; baseX: number }> = [];
  private cabinWalkZ = 0; // -7.5 .. +7.5 meters inside coach

  // Smooth train-local camera offset + interactive 360° touch/mouse free-look & zoom
  private smoothCamOffset = new THREE.Vector3(0, 3.0, 8.25);
  private smoothLookOffset = new THREE.Vector3(0, 2.38, 68);
  private lastCameraMode: CameraMode = 'cab';
  private lookYaw = 0; // Radians: left/right drag
  private lookPitch = 0; // Radians: up/down drag
  private orbitZoom = 1.0; // Exterior zoom multiplier (0.55..1.85)
  private isDraggingCam = false;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerDownTime = 0;
  private pointerDragMoved = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastPinchDist = 0;
  private activePointers = new Map<number, { x: number; y: number }>();

  // In-drive dynamic driver tasks
  private driverTasks: DriverTask[] = [];
  private taskToast: { title: string; rewardTaka: number } | null = null;
  private taskToastTimer = 0;
  private safeSpeedTimer = 0;

  // ATP, Wheel-Slip, Signal Hold, Express Skip-Stop & Depot Shunting state
  private atpAlarm: AtpAlarmType = 'none';
  private atpBeepCooldown = 0;
  private signalAspect: SignalAspect = 'green';
  private signalDistanceM: number | null = null;
  private wheelSlipActive = false;
  private sandActive = false;
  private sandTimer = 0;
  private sandRemaining = 100;
  private isExpressMode = false;
  private isShuntingMode = false;
  private stoppingStations: Set<number> = new Set();
  private passedSkippedStations: Set<number> = new Set();
  private depotCleared = false;
  private cabSwitchNotice: string | null = null;
  private cabSwitchNoticeTimer = 0;

  // Hard-brake telemetry & 360° Store Showcase turntable
  private brakeCylinderBar = 0;
  private stoppingDistanceM = 0;
  private recommendedNotch: NotchValue = 0;
  private etaSeconds = 0;
  private showcaseActive = false;
  private showcaseYaw = 0.62;
  private showcasePitch = 0.16;
  private showcaseZoom = 1.0;

  // Simulation state (isolated from React renders)
  private screen: AppScreen = 'menu';
  private activeMission: MissionDef | null = null;
  private startStationIndex = 0;
  private endStationIndex = 15;
  private zMeters = 0; // Lead nose position along 20.1 km line
  private speedMs = 0; // m/s signed
  private lastAccelMs2 = 0;
  private notch: NotchValue = 0;
  private casualThrottle = 0; // -1..1
  private direction: DirectionMode = 'FWD';
  private eBrakeActive = false;
  private atoEnabled = false;
  private atoDwellTimer = 0;
  private controlMode: ControlMode = 'pro';
  private weather: WeatherPreset = 'morning';
  private timeOfDay: TimeOfDayPreset = 'morning';
  private weatherCondition: WeatherCondition = 'clear';
  private cameraMode: CameraMode = 'cab';
  private headlightsOn = true;
  private headlightMode: HeadlightMode = 1; // 0=off, 1=low, 2=high
  private cabinLightsOn = true;
  private wipersOn = false;
  private pantographUp = true;
  private pantographLift = 1;
  private energyUsedKwh = 0;
  private energyRegenKwh = 0;
  private doorsOpen = false;
  private doorProgress = 0;
  private boardingProgress = 0;
  private hornActive = false;
  private simTimeSec = 0;
  private runElapsedSec = 0;
  private clockBaseMinutes = 7 * 60 + 30;
  private scheduledArrivalSec = 170;
  private sessionTaka = 0;
  private sessionFareTaka = 0;
  private sessionAncillaryTaka = 0;
  private sessionOperatingCostTaka = 0;
  private sessionRapidPassCount = 0;
  private sessionSjtCount = 0;
  private lastCardTapEvent: CardTapEvent | null = null;
  private cardTapSoundCooldown = 0;
  private servedStations: Set<number> = new Set();
  private lastStopEval: StopEvaluation | null = null;
  private stopErrors: number[] = [];
  private perfectStops = 0;
  private overspeedSeconds = 0;
  private passengersOnboard = 128;
  private totalPassengersCarried = 128;
  private comfortScore = 100;
  private activeAnnouncement: AnnouncementItem | null = null;
  private announcedWelcome = false;
  private announcedApproachIdx = -1;
  private announcedNextIdx = -1;
  private announcedEBrake = false;
  private errorBanner: string | null = null;
  private errorBannerTimer = 0;
  private distanceAccumM = 0;
  private wiperAngle = 0;
  private rainDropSparkCooldown = 0;
  private lastClusterUpdate = 0;
  private lastHudPush = 0;
  private lastRenderMs = 0;
  private currentSave: PlayerSave;
  private lastCorridorSnapZ = -999999;

  // Loop & lifecycle
  private frameId = 0;
  private lastTime = 0;
  private disposed = false;
  private contextLost = false;
  private texturesToDispose: THREE.Texture[] = [];
  private geometriesToDispose: THREE.BufferGeometry[] = [];
  private materialsToDispose: THREE.Material[] = [];

  constructor(mountEl: HTMLElement, initialSave: PlayerSave, callbacks: EngineCallbacks) {
    this.mountEl = mountEl;
    this.currentSave = initialSave;
    this.callbacks = callbacks;
    this.audio = new MetroAudioEngine();
    this.audio.setAnnouncementListener((item) => {
      this.activeAnnouncement = item;
      this.pushHudSnapshot(true);
    });
    this.audio.setConfig(
      initialSave.settings.muted,
      initialSave.settings.volume,
      initialSave.settings.announcements,
      initialSave.settings.announcementLang ?? 'both',
      initialSave.settings.paVoiceStyle ?? 'studio'
    );
    this.audio.setHornStyle(initialSave.equippedHorn ?? 'standard');
    this.controlMode = initialSave.settings.controlMode;
    this.weather = initialSave.settings.defaultWeather;
    this.timeOfDay = initialSave.settings.timeOfDay ?? 'morning';
    this.weatherCondition = initialSave.settings.weatherCondition ?? (this.weather === 'monsoon' ? 'rain' : 'clear');

    this.sparkVel = new Float32Array(28 * 3);
    this.sparkLife = new Float32Array(28);
    this.skyTextures = {} as Record<WeatherPreset, THREE.CanvasTexture>;

    this.initRendererAndScene();
    this.buildSkyAndLights();
    this.buildSharedMaterials();
    this.buildCorridorPools();
    this.buildDhakaLandmarks();
    this.buildDepotYard();
    this.buildAllStations();
    this.buildTrainAndCab();
    this.buildOncomingTrainAndSignals();
    this.buildWeatherAndSparks();

    this.applyLivery(getLiveryById(initialSave.equippedLivery));
    this.applyQualityTier(
      this.isSoftwareGl
        ? 'balanced'
        : initialSave.settings.graphicsQuality === 'auto'
          ? 'ultra'
          : initialSave.settings.graphicsQuality
    );
    this.applyGraphicsSettings();
    this.applyEnvironment(this.timeOfDay, this.weatherCondition);
    this.updateCorridorGeometry(0, true);
    this.updateTrainTransform(0);
    this.pushHudSnapshot(true);
    void this.loadHighResAssets();

    window.addEventListener('resize', this.handleResize);
    const canvas = this.renderer.domElement;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointercancel', this.handlePointerUp);
    canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  private initRendererAndScene(): void {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, this.mountEl.clientWidth || window.innerWidth);
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.mountEl.innerHTML = '';
    this.mountEl.appendChild(this.renderer.domElement);

    this.maxAnisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 4);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0xb6d9ee, 0.0022);
    this.scene.fog = this.fog;

    // Mandatory studio environment map via RoomEnvironment on EVERY device (upgraded to real HDR sky reflections once sky images load)
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();
    const envTex = this.pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.texturesToDispose.push(envTex);

    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.25, 1100);
    this.camera.position.set(16, 17, -28);
    _currentLookAt.set(0, 12, 20);
    this.camera.lookAt(_currentLookAt);

    // Calibrated Post-Processing Bloom (NEVER run on software WebGL)
    if (!this.isSoftwareGl) {
      const composer = new EffectComposer(this.renderer);
      composer.setSize(w, h);
      composer.addPass(new RenderPass(this.scene, this.camera));
      const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.26, 0.42, 0.86);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
      this.composer = composer;
      this.bloomPass = bloom;
    }
  }

  private applyQualityTier(tier: QualityTier): void {
    const resolved: QualityTier = this.isSoftwareGl ? 'balanced' : tier;
    this.activeQualityTier = resolved;
    const w = Math.max(1, this.mountEl.clientWidth || window.innerWidth);
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight);

    const maxDpr = resolved === 'ultra' ? 2.0 : resolved === 'high' ? 1.5 : 1.0;
    const dpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);

    const useShadows = !this.isSoftwareGl && resolved !== 'balanced';
    this.renderer.shadowMap.enabled = useShadows;
    if (this.sunLight) this.sunLight.castShadow = useShadows;

    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(w, h);
    }
  }

  private buildSkyAndLights(): void {
    this.skyTextures.morning = createSkyDomeTexture('#2f78b7', '#7fb9e5', '#cbe3f2', 'rgba(255,244,200,0.55)');
    this.skyTextures.sunset = createSkyDomeTexture('#2d2c59', '#b85b4c', '#e69b5a', 'rgba(255,180,90,0.65)');
    this.skyTextures.night = createSkyDomeTexture('#040914', '#0b1629', '#16243a');
    this.skyTextures.monsoon = createSkyDomeTexture('#18232c', '#293944', '#3d4f5a');
    Object.values(this.skyTextures).forEach((t) => this.texturesToDispose.push(t));

    const skyGeo = new THREE.SphereGeometry(780, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTextures.morning,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);
    this.geometriesToDispose.push(skyGeo);
    this.materialsToDispose.push(skyMat);

    // Multi-layered Dhaka 2.5D Parallax Horizon Skyline Cycloramas (eliminates empty flat horizon)
    const skyNearMaps = createDhakaParallaxSkylineTexture(0, this.maxAnisotropy);
    const skyFarMaps = createDhakaParallaxSkylineTexture(1, this.maxAnisotropy);
    this.texturesToDispose.push(skyNearMaps.map, skyNearMaps.emissiveMap, skyFarMaps.map, skyFarMaps.emissiveMap);

    this.skylineNearMat = new THREE.MeshStandardMaterial({
      map: skyNearMaps.map,
      emissiveMap: skyNearMaps.emissiveMap,
      emissive: new THREE.Color(0xffdfa8),
      emissiveIntensity: 0.08,
      transparent: true,
      alphaTest: 0.06,
      depthWrite: false,
      roughness: 0.9,
      side: THREE.BackSide,
    });
    this.skylineFarMat = new THREE.MeshStandardMaterial({
      map: skyFarMaps.map,
      emissiveMap: skyFarMaps.emissiveMap,
      emissive: new THREE.Color(0xbbe6ff),
      emissiveIntensity: 0.06,
      transparent: true,
      alphaTest: 0.05,
      depthWrite: false,
      roughness: 0.95,
      side: THREE.BackSide,
    });

    const nearCylGeo = new THREE.CylinderGeometry(285, 285, 96, 48, 1, true);
    const farCylGeo = new THREE.CylinderGeometry(490, 490, 148, 48, 1, true);
    this.skylineNearMesh = new THREE.Mesh(nearCylGeo, this.skylineNearMat);
    this.skylineNearMesh.position.y = 44;
    this.skylineNearMesh.renderOrder = 1;
    this.skylineFarMesh = new THREE.Mesh(farCylGeo, this.skylineFarMat);
    this.skylineFarMesh.position.y = 66;
    this.skylineFarMesh.renderOrder = 0;
    this.scene.add(this.skylineFarMesh, this.skylineNearMesh);
    this.geometriesToDispose.push(nearCylGeo, farCylGeo);
    this.materialsToDispose.push(this.skylineNearMat, this.skylineFarMat);

    // Atmospheric Volumetric Sun Shafts (visible on clear mornings/noon/sunsets)
    this.sunShaftsGroup = new THREE.Group();
    this.sunShaftMat = new THREE.MeshBasicMaterial({
      color: 0xffe4ad,
      transparent: true,
      opacity: 0.055,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shaftGeo = new THREE.PlaneGeometry(46, 210);
    for (let i = 0; i < 3; i++) {
      const shaft = new THREE.Mesh(shaftGeo, this.sunShaftMat);
      shaft.position.set(110 + i * 32, 95, -90 + i * 140);
      shaft.rotation.set(0.18, -0.65, -0.34);
      this.sunShaftsGroup.add(shaft);
    }
    this.scene.add(this.sunShaftsGroup);
    this.geometriesToDispose.push(shaftGeo);
    this.materialsToDispose.push(this.sunShaftMat);

    // 3-point outdoor lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xd9eeff, 0x455346, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
    this.sunLight.position.set(70, 95, 45);
    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      const d = 90;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 260;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.03;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x88c7f2, 0.45);
    this.rimLight.position.set(-60, 40, -50);
    this.scene.add(this.rimLight);

    // Continuous ground plane moving under Dhaka (upgraded with real satellite Dhaka texture)
    const groundGeo = new THREE.PlaneGeometry(1600, 1600);
    groundGeo.rotateX(-Math.PI / 2);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x627064,
      roughness: 0.94,
      metalness: 0.0,
    });
    this.groundMat = groundMat;
    this.groundPlane = new THREE.Mesh(groundGeo, groundMat);
    this.groundPlane.position.y = 0;
    this.groundPlane.receiveShadow = true;
    this.scene.add(this.groundPlane);
    this.geometriesToDispose.push(groundGeo);
    this.materialsToDispose.push(groundMat);
  }

  private buildSharedMaterials(): void {
    const facade = createBuildingFacadeTextures(this.maxAnisotropy);
    const brickTex = createBrickApartmentTextures(this.maxAnisotropy);
    const glassTex = createGlassTowerTextures(this.maxAnisotropy);
    const commTex = createCommercialPlazaTextures(this.maxAnisotropy);
    const constTex = createConstructionTexture(this.maxAnisotropy);
    this.texturesToDispose.push(
      facade.map,
      facade.emissiveMap,
      brickTex.map,
      brickTex.emissiveMap,
      glassTex.map,
      glassTex.emissiveMap,
      commTex.map,
      commTex.emissiveMap,
      commTex.signTex,
      constTex
    );

    this.buildingMat = new THREE.MeshStandardMaterial({
      map: brickTex.map,
      emissive: new THREE.Color(0xffdfa8),
      emissiveMap: brickTex.emissiveMap,
      emissiveIntensity: 0.0,
      roughness: 0.8,
      metalness: 0.08,
    });

    this.glassTowerMat = new THREE.MeshStandardMaterial({
      map: glassTex.map,
      emissive: new THREE.Color(0xdaf4ff),
      emissiveMap: glassTex.emissiveMap,
      emissiveIntensity: 0.15,
      roughness: 0.14,
      metalness: 0.86,
      envMapIntensity: 1.35,
    });

    this.commercialMat = new THREE.MeshStandardMaterial({
      map: commTex.map,
      emissive: new THREE.Color(0xfff1cc),
      emissiveMap: commTex.emissiveMap,
      emissiveIntensity: 0.12,
      roughness: 0.56,
      metalness: 0.22,
    });

    this.billboardMat = new THREE.MeshStandardMaterial({
      map: commTex.signTex,
      emissiveMap: commTex.signTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });

    this.constructionMat = new THREE.MeshStandardMaterial({
      map: constTex,
      roughness: 0.9,
      metalness: 0.12,
    });

    this.bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xd6dee0,
      metalness: 0.72,
      roughness: 0.28,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });

    this.primaryStripeMat = new THREE.MeshStandardMaterial({
      color: 0x008c45,
      roughness: 0.35,
      metalness: 0.18,
    });

    this.accentStripeMat = new THREE.MeshStandardMaterial({
      color: 0xd62828,
      roughness: 0.35,
      metalness: 0.15,
    });

    this.ledStripMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.7,
      roughness: 0.2,
      metalness: 0.3,
    });

    this.roofMat = new THREE.MeshStandardMaterial({
      color: 0x5b676b,
      roughness: 0.52,
      metalness: 0.45,
    });

    this.cabFrameMat = new THREE.MeshStandardMaterial({
      color: 0x0f2b24,
      roughness: 0.42,
      metalness: 0.35,
    });

    this.windowEmissiveMat = new THREE.MeshStandardMaterial({
      color: 0x16242a,
      emissive: 0xfff0c8,
      emissiveIntensity: 0.18,
      roughness: 0.12,
      metalness: 0.78,
    });

    this.headlightLensMat = new THREE.MeshBasicMaterial({ color: 0xfff9e6 });
    this.headlightBeamMat = new THREE.MeshBasicMaterial({
      color: 0xfff3c8,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });

    this.materialsToDispose.push(
      this.buildingMat,
      this.glassTowerMat,
      this.commercialMat,
      this.billboardMat,
      this.constructionMat,
      this.bodyMat,
      this.primaryStripeMat,
      this.accentStripeMat,
      this.ledStripMat,
      this.roofMat,
      this.cabFrameMat,
      this.windowEmissiveMat,
      this.headlightLensMat,
      this.headlightBeamMat
    );
  }

  private buildCorridorPools(): void {
    const concreteTex = createConcreteTexture(this.maxAnisotropy);
    const roadTex = createRoadTexture(this.maxAnisotropy);
    const trackTex = createTrackBedTexture(this.maxAnisotropy);
    const pillarBadgeTex = createPillarLabelTexture('MRT-6', this.maxAnisotropy);
    this.texturesToDispose.push(concreteTex, roadTex, trackTex, pillarBadgeTex);

    const concreteMat = new THREE.MeshStandardMaterial({
      map: concreteTex,
      color: 0xc8ceca,
      roughness: 0.88,
      metalness: 0.05,
    });
    this.concreteMat = concreteMat;
    const parapetMat = new THREE.MeshStandardMaterial({
      color: 0xd0d7d3,
      roughness: 0.75,
      metalness: 0.05,
    });
    const trackMat = new THREE.MeshStandardMaterial({
      map: trackTex,
      roughness: 0.92,
      metalness: 0.06,
    });
    this.trackMat = trackMat;
    const railSteelMat = new THREE.MeshStandardMaterial({
      color: 0xaab2b5,
      metalness: 0.92,
      roughness: 0.24,
    });
    const thirdRailMat = new THREE.MeshStandardMaterial({
      color: 0xc9a227,
      roughness: 0.55,
      metalness: 0.45,
    });
    const mastMat = new THREE.MeshStandardMaterial({
      color: 0x5c6866,
      roughness: 0.48,
      metalness: 0.72,
    });
    const wireMat = new THREE.MeshBasicMaterial({ color: 0x22282a });
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.roadMat = roadMat;
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0x3b4447,
      emissive: 0xffd28a,
      emissiveIntensity: 0.0,
      roughness: 0.5,
      metalness: 0.5,
    });
    const tankMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.48,
      metalness: 0.1,
    });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x59422e, roughness: 0.92 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2d6b34, roughness: 0.82 });
    const trafficMat = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.35 });
    const trafficLightMat = new THREE.MeshBasicMaterial({ color: 0xfff2c2 });

    this.materialsToDispose.push(
      concreteMat,
      parapetMat,
      trackMat,
      railSteelMat,
      thirdRailMat,
      mastMat,
      wireMat,
      roadMat,
      lampMat,
      tankMat,
      trunkMat,
      canopyMat,
      trafficMat,
      trafficLightMat
    );

    // Viaduct concrete box girder deck
    const deckGeo = new THREE.BoxGeometry(9.6, 1.55, VIADUCT_SEG_LEN + 0.35);
    this.viaductSpans = new THREE.InstancedMesh(deckGeo, [concreteMat, concreteMat, trackMat, concreteMat, concreteMat, concreteMat], VIADUCT_COUNT);
    this.viaductSpans.receiveShadow = true;
    this.viaductSpans.frustumCulled = false;

    const paraGeo = new THREE.BoxGeometry(0.42, 1.25, VIADUCT_SEG_LEN + 0.35);
    this.parapetLeft = new THREE.InstancedMesh(paraGeo, parapetMat, VIADUCT_COUNT);
    this.parapetRight = new THREE.InstancedMesh(paraGeo, parapetMat, VIADUCT_COUNT);
    this.parapetLeft.frustumCulled = false;
    this.parapetRight.frustumCulled = false;

    // Dual steel rails (left bound + right bound)
    const railGeo = new THREE.BoxGeometry(0.12, 0.18, VIADUCT_SEG_LEN + 0.35);
    this.railLeftA = new THREE.InstancedMesh(railGeo, railSteelMat, VIADUCT_COUNT);
    this.railLeftB = new THREE.InstancedMesh(railGeo, railSteelMat, VIADUCT_COUNT);
    this.railRightA = new THREE.InstancedMesh(railGeo, railSteelMat, VIADUCT_COUNT);
    this.railRightB = new THREE.InstancedMesh(railGeo, railSteelMat, VIADUCT_COUNT);
    [this.railLeftA, this.railLeftB, this.railRightA, this.railRightB].forEach((m) => (m.frustumCulled = false));

    const thirdGeo = new THREE.BoxGeometry(0.18, 0.22, VIADUCT_SEG_LEN + 0.35);
    this.thirdRailL = new THREE.InstancedMesh(thirdGeo, thirdRailMat, VIADUCT_COUNT);
    this.thirdRailR = new THREE.InstancedMesh(thirdGeo, thirdRailMat, VIADUCT_COUNT);
    this.thirdRailL.frustumCulled = false;
    this.thirdRailR.frustumCulled = false;

    // Dhaka arterial road beneath the viaduct
    const roadGeo = new THREE.BoxGeometry(22, 0.08, VIADUCT_SEG_LEN + 0.5);
    this.roadMesh = new THREE.InstancedMesh(roadGeo, roadMat, VIADUCT_COUNT);
    this.roadMesh.receiveShadow = true;
    this.roadMesh.frustumCulled = false;

    // Numbered cylindrical concrete pillars + hammerhead pier caps
    const pillarGeo = new THREE.CylinderGeometry(1.08, 1.24, VIADUCT_HEIGHT_M - 1.1, 14);
    this.pillars = new THREE.InstancedMesh(pillarGeo, concreteMat, PILLAR_COUNT);
    this.pillars.castShadow = !this.isSoftwareGl;
    this.pillars.receiveShadow = true;
    this.pillars.frustumCulled = false;

    const capGeo = new THREE.BoxGeometry(7.2, 1.25, 2.4);
    this.pillarCaps = new THREE.InstancedMesh(capGeo, concreteMat, PILLAR_COUNT);
    this.pillarCaps.frustumCulled = false;

    // Overhead catenary masts & drooping contact wires
    const mastGeo = new THREE.BoxGeometry(0.28, 6.2, 0.28);
    this.catenaryMasts = new THREE.InstancedMesh(mastGeo, mastMat, MAST_COUNT * 2);
    this.catenaryMasts.frustumCulled = false;

    const armGeo = new THREE.BoxGeometry(9.6, 0.22, 0.22);
    this.catenaryArms = new THREE.InstancedMesh(armGeo, mastMat, MAST_COUNT);
    this.catenaryArms.frustumCulled = false;

    const wireGeo = new THREE.BoxGeometry(0.06, 0.06, VIADUCT_SEG_LEN + 0.45);
    this.catenaryWires = new THREE.InstancedMesh(wireGeo, wireMat, VIADUCT_COUNT * 2);
    this.catenaryWires.frustumCulled = false;

    // Street lamps along boulevard below
    const lampGeo = new THREE.BoxGeometry(0.35, 7.0, 0.35);
    this.streetLamps = new THREE.InstancedMesh(lampGeo, lampMat, MAST_COUNT * 2);
    this.streetLamps.frustumCulled = false;

    // Diverse Dhaka Cityscape Pools (Residential brick/concrete + gardens + water tanks, Glass Towers, Commercial Plazas + signs, Construction Sites + cranes)
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    bGeo.translate(0, 0.5, 0); // Pivot at bottom-center
    this.buildings = new THREE.InstancedMesh(bGeo, this.buildingMat, 100);
    this.buildings.receiveShadow = true;
    this.buildings.frustumCulled = false;

    this.glassTowers = new THREE.InstancedMesh(bGeo, this.glassTowerMat, 70);
    this.glassTowers.receiveShadow = true;
    this.glassTowers.frustumCulled = false;

    this.commercialPlazas = new THREE.InstancedMesh(bGeo, this.commercialMat, 48);
    this.commercialPlazas.receiveShadow = true;
    this.commercialPlazas.frustumCulled = false;

    const signGeo = new THREE.BoxGeometry(1, 1, 0.4);
    signGeo.translate(0, 0.5, 0);
    this.rooftopBillboards = new THREE.InstancedMesh(signGeo, this.billboardMat, 48);
    this.rooftopBillboards.frustumCulled = false;

    const gardenMat = new THREE.MeshStandardMaterial({ color: 0x2f7d40, roughness: 0.85 });
    const gardenGeo = new THREE.BoxGeometry(1, 0.55, 1);
    gardenGeo.translate(0, 0.275, 0);
    this.rooftopGardens = new THREE.InstancedMesh(gardenGeo, gardenMat, 100);
    this.rooftopGardens.frustumCulled = false;

    this.constructionTowers = new THREE.InstancedMesh(bGeo, this.constructionMat, 20);
    this.constructionTowers.frustumCulled = false;

    const craneMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.45 });
    const craneMastGeo = new THREE.BoxGeometry(0.9, 14, 0.9);
    craneMastGeo.translate(0, 7, 0);
    this.craneMasts = new THREE.InstancedMesh(craneMastGeo, craneMat, 20);
    this.craneMasts.frustumCulled = false;
    const craneJibGeo = new THREE.BoxGeometry(18, 0.9, 0.9);
    this.craneJibs = new THREE.InstancedMesh(craneJibGeo, craneMat, 20);
    this.craneJibs.frustumCulled = false;
    this.materialsToDispose.push(gardenMat, craneMat);

    const tankGeo = new THREE.CylinderGeometry(0.85, 0.85, 1.9, 10);
    tankGeo.translate(0, 0.95, 0);
    this.waterTanks = new THREE.InstancedMesh(tankGeo, tankMat, 100);
    this.waterTanks.frustumCulled = false;

    // Roadside Dhaka trees (composite trunk + multi-lobe canopy)
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.36, 4.2, 7);
    trunkGeo.translate(0, 2.1, 0);
    this.treeTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, 110);
    this.treeTrunks.frustumCulled = false;

    const canopyGeo = new THREE.DodecahedronGeometry(2.6, 1);
    canopyGeo.scale(1.15, 0.85, 1.15);
    canopyGeo.translate(0, 5.2, 0);
    this.treeCanopies = new THREE.InstancedMesh(canopyGeo, canopyMat, 110);
    this.treeCanopies.frustumCulled = false;

    // Moving street traffic below (buses, sedans, green CNG auto-rickshaws)
    const vehicleGeo = new THREE.BoxGeometry(1, 1, 1);
    vehicleGeo.translate(0, 0.5, 0);
    const trafficCount = 46;
    this.trafficMeshes = new THREE.InstancedMesh(vehicleGeo, trafficMat, trafficCount);
    this.trafficMeshes.frustumCulled = false;
    const tLightGeo = new THREE.BoxGeometry(1.4, 0.35, 0.25);
    this.trafficLights = new THREE.InstancedMesh(tLightGeo, trafficLightMat, trafficCount);
    this.trafficLights.frustumCulled = false;

    const busColors = [0x0f766e, 0xdc2626, 0x1d4ed8, 0xf59e0b];
    const carColors = [0xf8fafc, 0x94a3b8, 0x1e293b, 0x3b82f6, 0xef4444];
    for (let i = 0; i < trafficCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const lane = (i % 4 < 2 ? 4.2 : 7.8) * side;
      const type = i % 5 === 0 ? 0 : i % 3 === 0 ? 2 : 1;
      const colorHex =
        type === 2
          ? 0x059669 // Iconic Dhaka green CNG
          : type === 0
            ? busColors[i % busColors.length]
            : carColors[i % carColors.length];
      this.trafficVehicles.push({
        zOffset: (i / trafficCount) * 780 - 390,
        laneX: lane,
        speed: side > 0 ? 9 + (i % 5) * 2.1 : -(9 + (i % 4) * 2.4),
        type,
        colorHex,
      });
      _color.setHex(colorHex);
      this.trafficMeshes.setColorAt(i, _color);
    }
    if (this.trafficMeshes.instanceColor) this.trafficMeshes.instanceColor.needsUpdate = true;

    this.scene.add(
      this.viaductSpans,
      this.parapetLeft,
      this.parapetRight,
      this.railLeftA,
      this.railLeftB,
      this.railRightA,
      this.railRightB,
      this.thirdRailL,
      this.thirdRailR,
      this.roadMesh,
      this.pillars,
      this.pillarCaps,
      this.catenaryMasts,
      this.catenaryArms,
      this.catenaryWires,
      this.streetLamps,
      this.buildings,
      this.glassTowers,
      this.commercialPlazas,
      this.rooftopBillboards,
      this.rooftopGardens,
      this.constructionTowers,
      this.craneMasts,
      this.craneJibs,
      this.waterTanks,
      this.treeTrunks,
      this.treeCanopies,
      this.trafficMeshes,
      this.trafficLights
    );

    this.geometriesToDispose.push(
      deckGeo,
      paraGeo,
      railGeo,
      thirdGeo,
      roadGeo,
      pillarGeo,
      capGeo,
      mastGeo,
      armGeo,
      wireGeo,
      lampGeo,
      bGeo,
      signGeo,
      gardenGeo,
      craneMastGeo,
      craneJibGeo,
      tankGeo,
      trunkGeo,
      canopyGeo,
      vehicleGeo,
      tLightGeo
    );
  }

  private buildDhakaLandmarks(): void {
    // Iconic mosques with gleaming domes and minarets along the MRT corridor
    this.mosquesGroup = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf1ece0, roughness: 0.72 });
    const domeMat = new THREE.MeshStandardMaterial({ color: 0x0b7547, roughness: 0.28, metalness: 0.4 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xe6b84c, roughness: 0.22, metalness: 0.85 });
    const flyoverMat = new THREE.MeshStandardMaterial({ color: 0xa2a9a5, roughness: 0.86 });
    this.materialsToDispose.push(wallMat, domeMat, goldMat, flyoverMat);

    const mosqueZPositions = [1800, 4950, 7550, 10200, 14100, 17850];
    mosqueZPositions.forEach((z, idx) => {
      const m = new THREE.Group();
      const side = idx % 2 === 0 ? -1 : 1;
      const cx = getTrackCenterX(z) + side * 42;

      const hall = new THREE.Mesh(new THREE.BoxGeometry(18, 12, 22), wallMat);
      hall.position.y = 6;
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(18.8, 1.4, 22.8), domeMat);
      parapet.position.y = 12.7;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(5.6, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
      dome.position.y = 13.0;
      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.2, 8), goldMat);
      finial.position.y = 19.3;

      const minaretA = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.35, 31, 10), wallMat);
      minaretA.position.set(8.2, 15.5, 9.5);
      const minCapA = new THREE.Mesh(new THREE.SphereGeometry(1.3, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), domeMat);
      minCapA.position.set(8.2, 31, 9.5);

      const minaretB = minaretA.clone();
      minaretB.position.set(-8.2, 15.5, -9.5);
      const minCapB = minCapA.clone();
      minCapB.position.set(-8.2, 31, -9.5);

      m.add(hall, parapet, dome, finial, minaretA, minCapA, minaretB, minCapB);
      m.position.set(cx, 0, z);
      m.rotation.y = getTrackYaw(z);
      this.mosquesGroup.add(m);
    });
    this.scene.add(this.mosquesGroup);

    // Cross-arterial road flyovers beneath the metro viaduct (Bijoy Sarani / Farmgate / Kuril style)
    this.flyoversGroup = new THREE.Group();
    const flyoverZs = [6400, 11700, 13150, 15350];
    flyoverZs.forEach((z) => {
      const f = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(150, 1.2, 11), flyoverMat);
      deck.position.y = 5.6;
      const railL = new THREE.Mesh(new THREE.BoxGeometry(150, 0.9, 0.35), flyoverMat);
      railL.position.set(0, 6.5, 5.4);
      const railR = railL.clone();
      railR.position.z = -5.4;
      f.add(deck, railL, railR);

      for (let px = -55; px <= 55; px += 27.5) {
        if (Math.abs(px) < 16) continue;
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.0, 5.6, 10), flyoverMat);
        p.position.set(px, 2.8, 0);
        f.add(p);
      }

      f.position.set(getTrackCenterX(z), 0, z);
      f.rotation.y = getTrackYaw(z) + 0.08;
      this.flyoversGroup.add(f);
    });
    this.scene.add(this.flyoversGroup);

    // Pedestrian Foot-Overbridges spanning the road corridor beneath MRT viaduct
    this.footOverbridgesGroup = new THREE.Group();
    const steelBridgeMat = new THREE.MeshStandardMaterial({ color: 0x0e7490, roughness: 0.42, metalness: 0.65 });
    const bridgeRoofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 });
    this.materialsToDispose.push(steelBridgeMat, bridgeRoofMat);

    const bridgeZs = [750, 2100, 3450, 5250, 6650, 8800, 10050, 11500, 12850, 14250, 16550, 19250];
    bridgeZs.forEach((z) => {
      const b = new THREE.Group();
      const span = new THREE.Mesh(new THREE.BoxGeometry(28, 0.45, 3.1), steelBridgeMat);
      span.position.y = 5.4;
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(28.6, 0.25, 3.5), bridgeRoofMat);
      canopy.position.y = 7.7;
      const railF = new THREE.Mesh(new THREE.BoxGeometry(28, 1.0, 0.14), steelBridgeMat);
      railF.position.set(0, 6.0, 1.5);
      const railB = railF.clone();
      railB.position.z = -1.5;
      const stairL = new THREE.Mesh(new THREE.BoxGeometry(1.4, 5.6, 2.2), steelBridgeMat);
      stairL.position.set(-13.6, 2.8, 0);
      const stairR = stairL.clone();
      stairR.position.x = 13.6;
      b.add(span, canopy, railF, railB, stairL, stairR);
      b.position.set(getTrackCenterX(z), 0, z);
      b.rotation.y = getTrackYaw(z);
      this.footOverbridgesGroup.add(b);
    });
    this.scene.add(this.footOverbridgesGroup);
  }

  /** Uttara Diabari Depot & Inspection Shed for Mission 7 Shunting & Free Drive Depot starts */
  private buildDepotYard(): void {
    this.depotGroup = new THREE.Group();

    const apronMat = new THREE.MeshStandardMaterial({ color: 0x3a4340, roughness: 0.85 });
    const shedWallMat = new THREE.MeshStandardMaterial({ color: 0xd0dbd7, roughness: 0.55, metalness: 0.15 });
    const shedRoofMat = new THREE.MeshStandardMaterial({ color: 0x1e4a3d, roughness: 0.42, metalness: 0.35 });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.25 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffe4b5,
      emissiveIntensity: 1.1,
    });
    const spareTrainMat = new THREE.MeshStandardMaterial({ color: 0xd6dee0, roughness: 0.3, metalness: 0.65 });
    const spareGreenMat = new THREE.MeshStandardMaterial({ color: 0x008c45, roughness: 0.35 });
    this.materialsToDispose.push(apronMat, shedWallMat, shedRoofMat, beamMat, lampMat, spareTrainMat, spareGreenMat);

    // Elevated yard concrete apron extending from -280m to -10m
    const apronGeo = new THREE.BoxGeometry(36, 0.9, 280);
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.set(getTrackCenterX(-140) + 4, VIADUCT_HEIGHT_M - 0.5, -140);
    this.depotGroup.add(apron);
    this.geometriesToDispose.push(apronGeo);

    // Diabari Inspection Shed framing z = -265 to -165 over lead track
    const shedZ = -215;
    const shedCx = getTrackCenterX(shedZ) + TRACK_GAUGE_OFFSET_X;
    const shedLen = 105;
    const wallGeo = new THREE.BoxGeometry(0.45, 7.4, shedLen);
    const wallL = new THREE.Mesh(wallGeo, shedWallMat);
    wallL.position.set(shedCx - 5.2, VIADUCT_HEIGHT_M + 3.7, shedZ);
    const wallR = new THREE.Mesh(wallGeo, shedWallMat);
    wallR.position.set(shedCx + 11.2, VIADUCT_HEIGHT_M + 3.7, shedZ);
    const roofGeo = new THREE.BoxGeometry(17.5, 0.5, shedLen + 4);
    const shedRoof = new THREE.Mesh(roofGeo, shedRoofMat);
    shedRoof.position.set(shedCx + 3.0, VIADUCT_HEIGHT_M + 7.55, shedZ);
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(17.5, 0.9, 0.4), beamMat);
    fascia.position.set(shedCx + 3.0, VIADUCT_HEIGHT_M + 6.95, shedZ + shedLen / 2);
    this.depotGroup.add(wallL, wallR, shedRoof, fascia);
    this.geometriesToDispose.push(wallGeo, roofGeo);

    // Sodium inspection bay strips
    const stripGeo = new THREE.BoxGeometry(0.3, 0.14, shedLen - 12);
    const stripA = new THREE.Mesh(stripGeo, lampMat);
    stripA.position.set(shedCx - 1.2, VIADUCT_HEIGHT_M + 7.15, shedZ);
    const stripB = stripA.clone();
    stripB.position.x = shedCx + 7.2;
    this.depotGroup.add(stripA, stripB);
    this.geometriesToDispose.push(stripGeo);

    // Side stabling tracks & parked spare MRT coaches
    for (const spurOffset of [7.5, 13.5]) {
      const spurX = shedCx + spurOffset;
      const spare = new THREE.Mesh(new THREE.BoxGeometry(2.9, 3.2, 58), spareTrainMat);
      spare.position.set(spurX, VIADUCT_HEIGHT_M + 2.1, -185);
      const band = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.46, 58.1), spareGreenMat);
      band.position.set(spurX, VIADUCT_HEIGHT_M + 2.0, -185);
      this.depotGroup.add(spare, band);
    }

    // Yellow/Red Buffer Stop at rear of Inspection Shed & Yard Limit 25 sign
    const buf = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.35, 0.8), beamMat);
    buf.position.set(getTrackCenterX(-262) + TRACK_GAUGE_OFFSET_X, VIADUCT_HEIGHT_M + 0.75, -262);
    const limitPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.2, 8), shedRoofMat);
    limitPost.position.set(getTrackCenterX(-125) + 4.3, VIADUCT_HEIGHT_M + 1.6, -125);
    const limitBoard = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.14), beamMat);
    limitBoard.position.set(getTrackCenterX(-125) + 4.3, VIADUCT_HEIGHT_M + 3.0, -125);
    this.depotGroup.add(buf, limitPost, limitBoard);

    this.scene.add(this.depotGroup);
  }

  private buildAllStations(): void {
    const platMat = new THREE.MeshStandardMaterial({ color: 0xd6dcd8, roughness: 0.46, metalness: 0.12 });
    this.platMat = platMat;
    const safetyYellowMat = new THREE.MeshStandardMaterial({ color: 0xe6b800, roughness: 0.55 });
    const roofWhiteMat = new THREE.MeshStandardMaterial({ color: 0xeef3f1, roughness: 0.48, metalness: 0.25 });
    const roofGreenMat = new THREE.MeshStandardMaterial({ color: 0x008c45, roughness: 0.38, metalness: 0.22 });
    const redAccentMat = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.38, metalness: 0.18 });
    const psdFrameMat = new THREE.MeshStandardMaterial({ color: 0x1e2b27, roughness: 0.42, metalness: 0.65 });
    const psdGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xa7d7c5,
      transparent: true,
      opacity: 0.42,
      roughness: 0.08,
      metalness: 0.1,
      depthWrite: false,
    });
    const passengerShirtColors = [0x0ea5e9, 0xf97316, 0xe11d48, 0x10b981, 0xfacc15, 0x8b5cf6, 0xf1f5f9];
    const skinMat = new THREE.MeshStandardMaterial({ color: 0x8c5a3c, roughness: 0.75 });
    const pantMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });

    // Shared crisp bilingual STOP target textures & approach distance markers across all 16 stations
    const stopTargetSignTex = createStopTargetSignTexture(this.maxAnisotropy);
    const dist30Tex = createStopDistanceMarkerTexture(30, this.maxAnisotropy);
    const dist15Tex = createStopDistanceMarkerTexture(15, this.maxAnisotropy);
    const dist5Tex = createStopDistanceMarkerTexture(5, this.maxAnisotropy);
    this.texturesToDispose.push(stopTargetSignTex, dist30Tex, dist15Tex, dist5Tex);

    const stopSignBoardMat = new THREE.MeshStandardMaterial({
      map: stopTargetSignTex,
      emissiveMap: stopTargetSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.95,
      roughness: 0.25,
    });
    const dist30Mat = new THREE.MeshStandardMaterial({
      map: dist30Tex,
      emissiveMap: dist30Tex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.85,
      roughness: 0.3,
    });
    const dist15Mat = new THREE.MeshStandardMaterial({
      map: dist15Tex,
      emissiveMap: dist15Tex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.9,
      roughness: 0.3,
    });
    const dist5Mat = new THREE.MeshStandardMaterial({
      map: dist5Tex,
      emissiveMap: dist5Tex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 1.05,
      roughness: 0.3,
    });

    // Shared single dynamic PointLight positioned at the active approaching station stop line (zero multi-light overhead)
    this.stopZonePointLight = new THREE.PointLight(0xfbbf24, 0, 22, 1.5);
    this.scene.add(this.stopZonePointLight);

    this.materialsToDispose.push(
      platMat,
      safetyYellowMat,
      roofWhiteMat,
      roofGreenMat,
      redAccentMat,
      psdFrameMat,
      psdGlassMat,
      skinMat,
      pantMat,
      stopSignBoardMat,
      dist30Mat,
      dist15Mat,
      dist5Mat
    );

    const platLen = 148;
    const approachStripGeo = new THREE.BoxGeometry(0.16, 0.05, 1.8);
    const distBoardGeo = new THREE.BoxGeometry(0.55, 0.55, 0.08);
    const postGeo = new THREE.CylinderGeometry(0.05, 0.06, 1.55, 8);
    this.geometriesToDispose.push(approachStripGeo, distBoardGeo, postGeo);

    for (const def of STATIONS) {
      const group = new THREE.Group();
      const centerZ = def.distanceM - 48; // Stop marker aligns lead nose right at front of station
      const cx = getTrackCenterX(centerZ);
      const yaw = getTrackYaw(centerZ);
      group.position.set(cx, 0, centerZ);
      group.rotation.y = yaw;

      // Concourse belly under tracks
      const concourse = new THREE.Mesh(new THREE.BoxGeometry(19.5, 3.2, platLen), platMat);
      concourse.position.y = VIADUCT_HEIGHT_M - 3.0;
      group.add(concourse);

      // Left & Right side platforms (height flush with train floor ~11.65)
      const platY = VIADUCT_HEIGHT_M + 0.75;
      const platGeo = new THREE.BoxGeometry(4.4, 1.5, platLen);
      const pLeft = new THREE.Mesh(platGeo, platMat);
      pLeft.position.set(-6.35, platY, 0);
      pLeft.receiveShadow = true;

      const pRight = new THREE.Mesh(platGeo, platMat);
      pRight.position.set(6.35, platY, 0);
      pRight.receiveShadow = true;
      group.add(pLeft, pRight);

      // Tactile yellow safety edges
      const edgeGeo = new THREE.BoxGeometry(0.32, 0.06, platLen);
      const edgeL = new THREE.Mesh(edgeGeo, safetyYellowMat);
      edgeL.position.set(-4.35, platY + 0.76, 0);
      const edgeR = new THREE.Mesh(edgeGeo, safetyYellowMat);
      edgeR.position.set(4.35, platY + 0.76, 0);
      group.add(edgeL, edgeR);

      // Aerodynamic curved canopy roof (authentic Uttara/Motijheel wave steel canopy)
      const canopyY = VIADUCT_HEIGHT_M + 7.6;
      const canopyMain = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.55, platLen + 4), roofWhiteMat);
      canopyMain.position.set(0, canopyY, 0);
      const canopyStripeL = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.85, platLen + 4.4), roofGreenMat);
      canopyStripeL.position.set(-10.15, canopyY - 0.1, 0);
      const canopyStripeR = canopyStripeL.clone();
      canopyStripeR.position.x = 10.15;
      const canopyRedL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.35, platLen + 4.5), redAccentMat);
      canopyRedL.position.set(-10.38, canopyY - 0.55, 0);
      const canopyRedR = canopyRedL.clone();
      canopyRedR.position.x = 10.38;
      group.add(canopyMain, canopyStripeL, canopyStripeR, canopyRedL, canopyRedR);

      // Illuminated ceiling LED strips
      const canopyLightMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xecfdf5,
        emissiveIntensity: 0.75,
        roughness: 0.2,
      });
      this.materialsToDispose.push(canopyLightMat);
      const ledL = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, platLen - 6), canopyLightMat);
      ledL.position.set(-6.2, canopyY - 0.34, 0);
      const ledR = ledL.clone();
      ledR.position.x = 6.2;
      group.add(ledL, ledR);

      // Canopy support columns along outer platform edges
      const colGeo = new THREE.CylinderGeometry(0.28, 0.32, 6.2, 8);
      for (let kz = -platLen / 2 + 12; kz <= platLen / 2 - 12; kz += 24) {
        const cL = new THREE.Mesh(colGeo, psdFrameMat);
        cL.position.set(-8.1, platY + 3.8, kz);
        const cR = cL.clone();
        cR.position.x = 8.1;
        group.add(cL, cR);
      }

      // Authentic Green-and-White Bengali/English Station Signboards (both platforms + exterior fascia)
      const signTex = createStationSignTexture(def, this.maxAnisotropy);
      const boardTex = createArrivalBoardTexture(def, this.maxAnisotropy);
      this.texturesToDispose.push(signTex, boardTex);

      const signMat = new THREE.MeshStandardMaterial({
        map: signTex,
        emissiveMap: signTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.22,
        roughness: 0.35,
      });
      const boardMaterial = new THREE.MeshStandardMaterial({
        map: boardTex,
        emissiveMap: boardTex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.75,
        roughness: 0.25,
      });
      this.materialsToDispose.push(signMat, boardMaterial);

      const signGeo = new THREE.BoxGeometry(0.14, 1.45, 5.8);
      const signA = new THREE.Mesh(signGeo, signMat);
      signA.position.set(8.35, platY + 3.2, 22);
      const signB = signA.clone();
      signB.position.set(8.35, platY + 3.2, -22);
      const signC = signA.clone();
      signC.position.set(-8.35, platY + 3.2, 22);
      group.add(signA, signB, signC);

      // Overhead arrival board facing approaching driver
      const arrBoardGeo = new THREE.BoxGeometry(3.4, 0.9, 0.16);
      const arrBoard = new THREE.Mesh(arrBoardGeo, boardMaterial);
      arrBoard.position.set(TRACK_GAUGE_OFFSET_X, canopyY - 1.2, 34);
      const arrBoardBack = arrBoard.clone();
      arrBoardBack.position.set(TRACK_GAUGE_OFFSET_X, canopyY - 1.2, -32);
      group.add(arrBoard, arrBoardBack);

      // Glowing Precision Stop Zone Marking & Lighting at exact nose alignment (local z = +48)
      const stopMarkerMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      const stopBeaconMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.65,
        roughness: 0.18,
      });
      const stopApproachMat = new THREE.MeshStandardMaterial({
        color: 0x34d399,
        emissive: 0x10b981,
        emissiveIntensity: 0.95,
        roughness: 0.2,
      });
      this.materialsToDispose.push(stopMarkerMat, stopBeaconMat, stopApproachMat);

      // 1) Trackbed glowing alignment bar + ±1.5m precision bracket rails cleanly between/beside the rails
      const trackStopBar = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.06, 0.46), stopBeaconMat);
      trackStopBar.position.set(TRACK_GAUGE_OFFSET_X, VIADUCT_HEIGHT_M + 0.15, 48);
      const trackWingL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 3.0), stopApproachMat);
      trackWingL.position.set(TRACK_GAUGE_OFFSET_X - 0.98, VIADUCT_HEIGHT_M + 0.18, 48);
      const trackWingR = trackWingL.clone();
      trackWingR.position.x = TRACK_GAUGE_OFFSET_X + 0.98;
      group.add(trackStopBar, trackWingL, trackWingR);

      // 2) Dual Illuminated Platform-Edge Stop Towers (Right + Left edges) with crisp Bangla/English STOP board
      for (const sideX of [4.52, -4.52]) {
        const stanchion = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.4, 0.16), psdFrameMat);
        stanchion.position.set(sideX, platY + 2.45, 48);
        const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3.25, 0.2), stopBeaconMat);
        ledStrip.position.set(sideX - Math.sign(sideX) * 0.04, platY + 2.45, 47.92);
        const stopBoard = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.72, 0.14), stopSignBoardMat);
        stopBoard.position.set(sideX - Math.sign(sideX) * 0.18, platY + 3.65, 48);
        group.add(stanchion, ledStrip, stopBoard);
      }

      // 3) Overhead Illuminated Stop Target Gantry cleanly above catenary wire at z = 48
      const overheadBar = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 0.24), stopBeaconMat);
      overheadBar.position.set(TRACK_GAUGE_OFFSET_X, canopyY - 0.72, 48);
      const overheadStopSign = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.88, 0.16), stopSignBoardMat);
      overheadStopSign.position.set(TRACK_GAUGE_OFFSET_X, canopyY - 1.24, 48);
      group.add(overheadBar, overheadStopSign);

      // 4) Platform-Edge Approach Runway LED Guide + 30m / 15m / 5m countdown boards
      for (let rz = 12; rz <= 44; rz += 4) {
        const dotL = new THREE.Mesh(approachStripGeo, stopApproachMat);
        dotL.position.set(-4.35, platY + 0.81, rz);
        const dotR = dotL.clone();
        dotR.position.x = 4.35;
        group.add(dotL, dotR);
      }
      const distMarkers: Array<{ z: number; mat: THREE.MeshStandardMaterial }> = [
        { z: 18, mat: dist30Mat },
        { z: 33, mat: dist15Mat },
        { z: 43, mat: dist5Mat },
      ];
      for (const dm of distMarkers) {
        const post = new THREE.Mesh(postGeo, psdFrameMat);
        post.position.set(4.52, platY + 1.5, dm.z);
        const sign = new THREE.Mesh(distBoardGeo, dm.mat);
        sign.position.set(4.42, platY + 2.22, dm.z);
        group.add(post, sign);
      }

      // Platform Screen Doors (PSDs) along right-bound train side (x = +4.1)
      const psdDoorsLeft: THREE.Mesh[] = [];
      const psdDoorsRight: THREE.Mesh[] = [];
      const psdIndicators: THREE.MeshStandardMaterial[] = [];

      const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.36, platLen - 6), psdFrameMat);
      frameTop.position.set(4.15, platY + 2.95, 0);
      group.add(frameTop);
      const frameTopL = frameTop.clone();
      frameTopL.position.x = -4.15;
      group.add(frameTopL);

      const doorPanelGeo = new THREE.BoxGeometry(0.12, 2.15, 1.35);
      const fixedGlassGeo = new THREE.BoxGeometry(0.1, 2.15, 4.8);
      for (let d = 0; d < 12; d++) {
        const dz = -44 + d * 8.1;
        const leftLeaf = new THREE.Mesh(doorPanelGeo, psdGlassMat);
        leftLeaf.position.set(4.15, platY + 1.82, dz - 0.68);
        leftLeaf.userData.closedZ = dz - 0.68;

        const rightLeaf = new THREE.Mesh(doorPanelGeo, psdGlassMat);
        rightLeaf.position.set(4.15, platY + 1.82, dz + 0.68);
        rightLeaf.userData.closedZ = dz + 0.68;

        const fixedGlass = new THREE.Mesh(fixedGlassGeo, psdGlassMat);
        fixedGlass.position.set(4.15, platY + 1.82, dz + 4.05);

        const indMat = new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xef4444,
          emissiveIntensity: 0.9,
        });
        this.materialsToDispose.push(indMat);
        psdIndicators.push(indMat);
        const indBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 1.4), indMat);
        indBar.position.set(4.15, platY + 3.02, dz);

        group.add(leftLeaf, rightLeaf, fixedGlass, indBar);
        psdDoorsLeft.push(leftLeaf);
        psdDoorsRight.push(rightLeaf);
      }

      // Animated 3D passengers waiting along the platform (composite head+torso+legs)
      const passengers: StationRuntime['passengers'] = [];
      const pCount = def.index === 5 || def.index === 10 || def.index === 15 ? 14 : 9;
      for (let p = 0; p < pCount; p++) {
        const pg = new THREE.Group();
        const shirtMat = new THREE.MeshStandardMaterial({
          color: passengerShirtColors[(def.index * 3 + p) % passengerShirtColors.length],
          roughness: 0.78,
        });
        this.materialsToDispose.push(shirtMat);

        const legs = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.8, 0.22), pantMat);
        legs.position.y = 0.4;
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.65, 0.26), shirtMat);
        torso.position.y = 1.1;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), skinMat);
        head.position.y = 1.58;
        pg.add(legs, torso, head);

        const pz = -42 + (p / Math.max(1, pCount - 1)) * 84 + ((p % 3) - 1) * 1.1;
        const px = 5.4 + (p % 3) * 0.72;
        pg.position.set(px, platY + 0.76, pz);
        pg.rotation.y = -Math.PI / 2;
        group.add(pg);
        passengers.push({
          group: pg,
          baseLocalX: px,
          baseLocalZ: pz,
          side: 1,
          walkPhase: Math.random() * Math.PI * 2,
          walkDir: p % 2 === 0 ? -1 : 1,
        });
      }

      // 3D Automated Fare Collection (AFC) Smart Card Gates — MRT Pass / Rapid Pass readers
      const afcReaderMats: THREE.MeshStandardMaterial[] = [];
      const afcFlaps: THREE.Mesh[] = [];
      const gateBodyMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.72 });
      const gateFlapMat = new THREE.MeshStandardMaterial({
        color: 0xd62828,
        emissive: 0x7f1d1d,
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.85,
        roughness: 0.15,
      });
      const kioskMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.4, metalness: 0.2 });
      const adPanelMat = new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x0369a1,
        emissiveIntensity: 0.65,
        roughness: 0.2,
      });
      this.materialsToDispose.push(gateBodyMat, gateFlapMat, kioskMat, adPanelMat);

      const gateGeo = new THREE.BoxGeometry(1.18, 0.96, 0.26);
      const readerGeo = new THREE.BoxGeometry(0.26, 0.08, 0.24);
      const flapGeo = new THREE.BoxGeometry(0.06, 0.68, 0.52);

      // Bank of 4 sleek AFC smart card turnstiles on the right-hand concourse edge (visible from platform & cab)
      for (let g = 0; g < 4; g++) {
        const gz = -10 + g * 1.15;
        const gx = 7.7;
        const pod = new THREE.Mesh(gateGeo, gateBodyMat);
        pod.position.set(gx, platY + 1.24, gz);
        group.add(pod);

        const readerMat = new THREE.MeshStandardMaterial({
          color: 0x10b981,
          emissive: 0x10b981,
          emissiveIntensity: 0.45,
          roughness: 0.2,
        });
        this.materialsToDispose.push(readerMat);
        afcReaderMats.push(readerMat);

        const reader = new THREE.Mesh(readerGeo, readerMat);
        reader.position.set(gx - 0.34, platY + 1.75, gz);
        reader.rotation.z = 0.28;
        group.add(reader);

        if (g < 3) {
          const flap = new THREE.Mesh(flapGeo, gateFlapMat);
          flap.position.set(gx - 0.1, platY + 1.28, gz + 0.58);
          flap.userData.baseZ = gz + 0.58;
          group.add(flap);
          afcFlaps.push(flap);
        }
      }

      // Station Retail Kiosk, Concourse Escalator Shafts & Digital Ad Screen
      const retailKiosk = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.3, 4.2), kioskMat);
      retailKiosk.position.set(8.05, platY + 1.9, -28);
      const adFrame = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.45, 2.9), adPanelMat);
      adFrame.position.set(8.32, platY + 2.55, 8);
      group.add(retailKiosk, adFrame);

      // Street-to-Concourse Escalator Shafts & Ticket Booth Plazas on both sides
      [-1, 1].forEach((sideSign) => {
        const escGroup = new THREE.Group();
        const escShaft = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 16.5), gateBodyMat);
        escShaft.rotation.x = 0.56;
        escShaft.position.set(sideSign * 11.4, VIADUCT_HEIGHT_M * 0.45, 18);
        const escRoof = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.18, 17.0), psdGlassMat);
        escRoof.rotation.x = 0.56;
        escRoof.position.set(sideSign * 11.4, VIADUCT_HEIGHT_M * 0.45 + 1.1, 18);
        const plazaBooth = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.8, 5.2), kioskMat);
        plazaBooth.position.set(sideSign * 12.2, 1.4, 27);
        escGroup.add(escShaft, escRoof, plazaBooth);
        group.add(escGroup);
      });

      group.visible = def.index <= 1;
      this.scene.add(group);
      this.stations.push({
        def,
        group,
        psdDoorsLeft,
        psdDoorsRight,
        psdIndicators,
        afcReaderMats,
        afcFlaps,
        passengers,
        boardMaterial,
        canopyLightMat,
        stopMarkerMat,
        stopBeaconMat,
        stopApproachMat,
      });
    }
  }

  private buildTrainAndCab(): void {
    const contactShadowTex = createContactShadowTexture(this.maxAnisotropy);
    this.texturesToDispose.push(contactShadowTex);

    const bogieMat = new THREE.MeshStandardMaterial({ color: 0x1e2426, roughness: 0.68, metalness: 0.62 });
    const glassExtMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1a22,
      transparent: true,
      opacity: 0.62,
      roughness: 0.08,
      metalness: 0.45,
      depthWrite: false,
    });
    const doorGlassMat = new THREE.MeshStandardMaterial({
      color: 0x18303b,
      emissive: 0xffe4ad,
      emissiveIntensity: 0.14,
      roughness: 0.15,
      metalness: 0.7,
    });
    const ledRedMat = new THREE.MeshBasicMaterial({ color: 0xff2e2e });
    const metalDark = new THREE.MeshStandardMaterial({ color: 0x262e30, roughness: 0.45, metalness: 0.75 });
    const wiperMat = new THREE.MeshStandardMaterial({ color: 0x111516, roughness: 0.5, metalness: 0.6 });
    const mirrorMat = new THREE.MeshStandardMaterial({ color: 0xd0e2ea, roughness: 0.06, metalness: 0.96 });
    const shadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });

    this.materialsToDispose.push(
      bogieMat,
      glassExtMat,
      doorGlassMat,
      ledRedMat,
      metalDark,
      wiperMat,
      mirrorMat,
      shadowMat
    );

    // Aerodynamic beveled nose profile for lead & tail cars
    const noseShape = new THREE.Shape();
    noseShape.moveTo(-1.42, 0.0);
    noseShape.lineTo(1.42, 0.0);
    noseShape.lineTo(1.42, 2.3);
    noseShape.quadraticCurveTo(1.36, 3.05, 0.98, 3.22);
    noseShape.lineTo(-0.98, 3.22);
    noseShape.quadraticCurveTo(-1.36, 3.05, -1.42, 2.3);
    noseShape.closePath();

    const noseGeo = new THREE.ExtrudeGeometry(noseShape, {
      depth: 1.8,
      bevelEnabled: true,
      bevelThickness: 0.35,
      bevelSize: 0.08,
      bevelSegments: 3,
    });

    for (let i = 0; i < TRAIN_CAR_COUNT; i++) {
      const car = new THREE.Group();
      const isLead = i === 0;
      const isTail = i === TRAIN_CAR_COUNT - 1;

      // Contact shadow grounding plane
      const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.4, CAR_LENGTH_M + 1.0), shadowMat);
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = 0.08;
      car.add(shadowPlane);

      // Undercarriage & dual bogies with rotating wheelsets
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.76, 0.65, CAR_LENGTH_M - 0.3), bogieMat);
      chassis.position.y = 0.78;
      car.add(chassis);

      const wheels: THREE.Object3D[] = [];
      [-6.2, 6.2].forEach((bz) => {
        const bogie = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.45, 2.8), bogieMat);
        bogie.position.set(0, 0.46, bz);
        car.add(bogie);
        [-0.95, 0.95].forEach((wz) => {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 14), metalDark);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(0.86, 0.42, bz + wz);
          const wheelL = wheel.clone();
          wheelL.position.x = -0.86;
          car.add(wheel, wheelL);
          wheels.push(wheel, wheelL);
        });
      });

      // Main brushed stainless car body
      const bodyLen = isLead || isTail ? CAR_LENGTH_M - 1.9 : CAR_LENGTH_M;
      const bodyOffsetZ = isLead ? -0.95 : isTail ? 0.95 : 0;
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.94, 3.12, bodyLen), this.bodyMat);
      body.position.set(0, 2.58, bodyOffsetZ);
      body.castShadow = !this.isSoftwareGl;
      body.receiveShadow = true;
      car.add(body);
      if (i === 1) {
        this.buildPassengerCoachInterior(car);
      }

      // Roof shell + rooftop HVAC pods
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.38, bodyLen + 0.1), this.roofMat);
      roof.position.set(0, 4.24, bodyOffsetZ);
      car.add(roof);

      [-4.2, 3.6].forEach((az) => {
        const hvac = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.36, 2.85), metalDark);
        hvac.position.set(0, 4.55, az + bodyOffsetZ * 0.3);
        car.add(hvac);
      });

      // Authentic green & vermilion red MRT Line-6 liveries
      const greenBandGeo = new THREE.BoxGeometry(2.99, 0.48, bodyLen + 0.05);
      const greenBand = new THREE.Mesh(greenBandGeo, this.primaryStripeMat);
      greenBand.position.set(0, 2.02, bodyOffsetZ);
      car.add(greenBand);

      const redStripeGeo = new THREE.BoxGeometry(3.0, 0.18, bodyLen + 0.08);
      const redStripe = new THREE.Mesh(redStripeGeo, this.accentStripeMat);
      redStripe.position.set(0, 1.62, bodyOffsetZ);
      car.add(redStripe);

      // Upper hairline + illuminated LED livery trim strip
      const topGreen = new THREE.Mesh(new THREE.BoxGeometry(2.98, 0.18, bodyLen + 0.04), this.primaryStripeMat);
      topGreen.position.set(0, 3.82, bodyOffsetZ);
      const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(3.01, 0.055, bodyLen + 0.06), this.ledStripMat);
      ledStrip.position.set(0, 3.63, bodyOffsetZ);
      car.add(topGreen, ledStrip);

      // Side passenger windows
      const winGeo = new THREE.BoxGeometry(0.06, 1.05, 1.78);
      for (let wz = -6.8; wz <= 6.8; wz += 4.5) {
        const wR = new THREE.Mesh(winGeo, this.windowEmissiveMat);
        wR.position.set(1.48, 2.95, wz + bodyOffsetZ * 0.4);
        const wL = wR.clone();
        wL.position.x = -1.48;
        car.add(wR, wL);
      }

      // Sliding double doors (3 pairs per car, synchronized with station PSDs)
      const doorsLeft: THREE.Mesh[] = [];
      const doorsRight: THREE.Mesh[] = [];
      const dGeo = new THREE.BoxGeometry(0.08, 2.15, 0.68);
      [-4.6, 0, 4.6].forEach((dz) => {
        const dlR = new THREE.Mesh(dGeo, doorGlassMat);
        dlR.position.set(1.48, 2.28, dz - 0.36 + bodyOffsetZ * 0.25);
        dlR.userData.closedZ = dlR.position.z;
        const drR = new THREE.Mesh(dGeo, doorGlassMat);
        drR.position.set(1.48, 2.28, dz + 0.36 + bodyOffsetZ * 0.25);
        drR.userData.closedZ = drR.position.z;
        car.add(dlR, drR);
        doorsLeft.push(dlR);
        doorsRight.push(drR);
      });

      // Capture ALL Car 2 exterior shell meshes (body, roof, HVAC, green/red bands, solid windows, doors)
      // so entering Cabin Walkthrough hides EVERY clipping wall cleanly while showing panoramic glass outside!
      if (i === 1) {
        this.coachExtMeshes = car.children.filter(
          (ch) => ch !== this.passengerCoachInteriorGroup && ch.position.y >= 1.15
        );
      }

      // Accordion rubber gangway connector between cars
      if (i < TRAIN_CAR_COUNT - 1) {
        const gangway = new THREE.Mesh(new THREE.BoxGeometry(2.15, 2.65, CAR_GAP_M + 0.25), metalDark);
        gangway.position.set(0, 2.48, -CAR_LENGTH_M / 2 - CAR_GAP_M * 0.4);
        car.add(gangway);
      }

      // Pantograph assembly on car 1 and car 4
      if (i === 1) {
        const pGroup = new THREE.Group();
        pGroup.position.set(0, 4.42, 0);
        const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.14, 1.5), metalDark);
        const lowerArm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.25, 0.1), metalDark);
        lowerArm.position.set(0, 0.58, -0.3);
        lowerArm.rotation.x = 0.55;
        const upperArm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.25, 0.08), metalDark);
        upperArm.position.set(0, 1.48, -0.2);
        upperArm.rotation.x = -0.58;
        const collector = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 0.24), metalDark);
        collector.position.set(0, 1.98, 0.1);
        pGroup.add(base, lowerArm, upperArm, collector);
        car.add(pGroup);
        this.pantographArm = pGroup;
      }

      // Aerodynamic Lead Cab Nose, Headlights, Volumetric Beams, Exterior Wipers, Mirrors
      if (isLead) {
        const nose = new THREE.Mesh(noseGeo, this.cabFrameMat);
        nose.position.set(0, 1.02, CAR_LENGTH_M / 2 - 2.05);
        car.add(nose);
        this.leadNoseMesh = nose;

        // Front panoramic windshield
        const ws = new THREE.Mesh(new THREE.BoxGeometry(2.58, 1.38, 0.12), glassExtMat);
        ws.position.set(0, 3.05, CAR_LENGTH_M / 2 + 0.05);
        ws.rotation.x = -0.18;
        car.add(ws);
        this.leadWindshieldMesh = ws;

        // Front livery stripes + illuminated LED signature bar
        const noseRed = new THREE.Mesh(new THREE.BoxGeometry(2.94, 0.22, 0.28), this.accentStripeMat);
        noseRed.position.set(0, 1.68, CAR_LENGTH_M / 2 + 0.02);
        const noseGreen = new THREE.Mesh(new THREE.BoxGeometry(2.94, 0.34, 0.24), this.primaryStripeMat);
        noseGreen.position.set(0, 2.05, CAR_LENGTH_M / 2 + 0.02);
        const noseLed = new THREE.Mesh(new THREE.BoxGeometry(2.65, 0.065, 0.12), this.ledStripMat);
        noseLed.position.set(0, 2.29, CAR_LENGTH_M / 2 + 0.13);
        car.add(noseRed, noseGreen, noseLed);

        // Dual LED headlights + volumetric light cones
        [-0.95, 0.95].forEach((hx) => {
          const lens = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.14), this.headlightLensMat);
          lens.position.set(hx, 1.72, CAR_LENGTH_M / 2 + 0.18);
          car.add(lens);

          const coneGeo = new THREE.ConeGeometry(4.2, 34, 16, 1, true);
          coneGeo.rotateX(Math.PI / 2);
          coneGeo.translate(0, -1.2, 17);
          const cone = new THREE.Mesh(coneGeo, this.headlightBeamMat);
          cone.position.set(hx, 1.72, CAR_LENGTH_M / 2 + 0.2);
          cone.renderOrder = 3;
          car.add(cone);
          this.headlightCones.push(cone);
          this.geometriesToDispose.push(coneGeo);
        });

        // Real headlight SpotLight casting glow onto tracks & PSDs at night
        this.headlightSpot = new THREE.SpotLight(0xfff1cc, 18, 95, Math.PI / 6.2, 0.55, 1.4);
        this.headlightSpot.position.set(0, 2.2, CAR_LENGTH_M / 2 + 0.3);
        this.headlightSpot.target.position.set(0, 0.3, CAR_LENGTH_M / 2 + 38);
        car.add(this.headlightSpot, this.headlightSpot.target);

        // Exterior dual windshield wipers
        this.wiperExtLeft = new THREE.Group();
        this.wiperExtLeft.position.set(-0.55, 2.45, CAR_LENGTH_M / 2 + 0.16);
        const wblL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, 0.05), wiperMat);
        wblL.position.y = 0.45;
        this.wiperExtLeft.add(wblL);

        this.wiperExtRight = new THREE.Group();
        this.wiperExtRight.position.set(0.55, 2.45, CAR_LENGTH_M / 2 + 0.16);
        const wblR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, 0.05), wiperMat);
        wblR.position.y = 0.45;
        this.wiperExtRight.add(wblR);
        car.add(this.wiperExtLeft, this.wiperExtRight);

        // Side mirrors (left & right)
        [-1.62, 1.62].forEach((mx) => {
          const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.08), metalDark);
          arm.position.set(mx, 3.05, CAR_LENGTH_M / 2 - 0.55);
          const housing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.24), this.cabFrameMat);
          housing.position.set(mx + Math.sign(mx) * 0.12, 2.95, CAR_LENGTH_M / 2 - 0.55);
          const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.46), mirrorMat);
          glass.position.set(housing.position.x, 2.95, CAR_LENGTH_M / 2 - 0.68);
          glass.rotation.y = Math.PI;
          car.add(arm, housing, glass);
        });

        // Build detailed interactive 3D Driver Cab Interior
        this.buildCabInterior(car, wiperMat, metalDark, mirrorMat);
      }

      // Tail red marker lights
      if (isTail) {
        const tailNose = new THREE.Mesh(noseGeo, this.cabFrameMat);
        tailNose.rotation.y = Math.PI;
        tailNose.position.set(0, 1.02, -CAR_LENGTH_M / 2 + 2.05);
        car.add(tailNose);
        [-0.95, 0.95].forEach((hx) => {
          const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.14), ledRedMat);
          tl.position.set(hx, 1.72, -CAR_LENGTH_M / 2 - 0.18);
          car.add(tl);
        });
      }

      this.scene.add(car);
      this.trainCars.push({ group: car, doorsLeft, doorsRight, wheels });
    }
    this.geometriesToDispose.push(noseGeo);
  }

  private buildCabInterior(
    leadCar: THREE.Group,
    wiperMat: THREE.Material,
    metalDark: THREE.Material,
    mirrorMat: THREE.Material
  ): void {
    const cab = new THREE.Group();
    const cabZ = CAR_LENGTH_M / 2 - 1.15;
    cab.position.set(0, 1.2, cabZ);

    const dashMat = new THREE.MeshStandardMaterial({ color: 0x0b1f1a, roughness: 0.55, metalness: 0.22 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x164236, roughness: 0.42, metalness: 0.35 });
    const ebMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.35,
      roughness: 0.28,
    });
    const knobMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.3, metalness: 0.4 });
    this.materialsToDispose.push(dashMat, trimMat, ebMat, knobMat);

    // Wide slanted instrument desk
    const desk = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.62, 1.1), dashMat);
    desk.position.set(0, 0.72, 0.45);
    cab.add(desk);

    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(2.72, 0.08, 0.85), trimMat);
    deskTop.position.set(0, 1.05, 0.55);
    deskTop.rotation.x = 0.22;
    cab.add(deskTop);

    // Glowing Digital Instrument Cluster (live CanvasTexture)
    this.cabCluster = new CabClusterCanvas(this.maxAnisotropy);
    this.texturesToDispose.push(this.cabCluster.texture);
    const screenMat = new THREE.MeshBasicMaterial({ map: this.cabCluster.texture });
    this.materialsToDispose.push(screenMat);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.46), screenMat);
    screen.position.set(0.0, 1.24, 0.52);
    screen.rotation.x = -0.35;
    screen.rotation.y = Math.PI;
    cab.add(screen);

    // Physical-style 3D Master Controller Throttle/Brake Lever (left side)
    this.cabLeverPivot = new THREE.Group();
    this.cabLeverPivot.position.set(-0.62, 1.06, 0.32);
    const slotBase = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.42), metalDark);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.34, 8), metalDark);
    shaft.position.y = 0.17;
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 10), knobMat);
    handle.rotation.z = Math.PI / 2;
    handle.position.y = 0.34;
    this.cabLeverPivot.add(shaft, handle);
    const slotBaseWrap = slotBase.clone();
    slotBaseWrap.position.set(-0.62, 1.07, 0.32);
    cab.add(slotBaseWrap, this.cabLeverPivot);

    // Direction reverser switch
    this.cabDirLever = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.06), trimMat);
    this.cabDirLever.position.set(-0.92, 1.13, 0.34);
    cab.add(this.cabDirLever);

    // Big red Emergency Brake mushroom button
    this.cabEBrakeBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.07, 16), ebMat);
    this.cabEBrakeBtn.position.set(0.68, 1.08, 0.32);
    cab.add(this.cabEBrakeBtn);

    // Interactive 3D Cab Console Switches & Status Indicator Lamps
    const hornKnobMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.35 });
    const doorKnobMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x064e3b, emissiveIntensity: 0.35 });
    const sandKnobMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0c4a6e, emissiveIntensity: 0.35 });
    this.cabAlarmLampMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: 0xef4444, emissiveIntensity: 0.05 });
    this.cabSlipLampMat = new THREE.MeshStandardMaterial({ color: 0x78350f, emissive: 0xf59e0b, emissiveIntensity: 0.05 });
    this.materialsToDispose.push(hornKnobMat, doorKnobMat, sandKnobMat, this.cabAlarmLampMat, this.cabSlipLampMat);

    this.cabHeadlightKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.035, 0.045, 12), hornKnobMat);
    this.cabHeadlightKnob.position.set(-0.34, 1.09, 0.25);
    this.cabWiperKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.035, 0.045, 12), trimMat);
    this.cabWiperKnob.position.set(-0.2, 1.09, 0.25);
    this.cabDoorBtn = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.045, 0.08), doorKnobMat);
    this.cabDoorBtn.position.set(0.36, 1.09, 0.25);
    this.cabHornBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.05, 12), hornKnobMat);
    this.cabHornBtn.position.set(0.5, 1.09, 0.25);
    this.cabSandBtn = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.045, 0.075), sandKnobMat);
    this.cabSandBtn.position.set(0.2, 1.09, 0.25);

    const alarmLamp = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), this.cabAlarmLampMat);
    alarmLamp.position.set(-0.54, 1.24, 0.56);
    const slipLamp = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), this.cabSlipLampMat);
    slipLamp.position.set(0.54, 1.24, 0.56);

    cab.add(
      this.cabHeadlightKnob,
      this.cabWiperKnob,
      this.cabDoorBtn,
      this.cabHornBtn,
      this.cabSandBtn,
      alarmLamp,
      slipLamp
    );

    this.cabInteractiveTargets = [
      { mesh: this.cabEBrakeBtn, action: 'ebrake', label: 'Emergency Brake Toggle' },
      { mesh: this.cabDirLever, action: 'reverser', label: 'Direction Reverser (FWD/REV)' },
      { mesh: this.cabHeadlightKnob, action: 'headlights', label: 'Headlight Mode' },
      { mesh: this.cabWiperKnob, action: 'wipers', label: 'Windshield Wipers' },
      { mesh: this.cabDoorBtn, action: 'doors', label: 'Station / Train Doors' },
      { mesh: this.cabHornBtn, action: 'horn', label: 'Air Horn Blast' },
      { mesh: this.cabSandBtn, action: 'sand', label: 'Track Sand Valve' },
      { mesh: this.cabLeverPivot, action: 'throttle', label: 'Master Controller Step' },
    ];

    // Cab A-pillars & brow framing panoramic windshield
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.65, 0.22), dashMat);
    pillarL.position.set(-1.32, 1.85, 0.85);
    const pillarR = pillarL.clone();
    pillarR.position.x = 1.32;
    const brow = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 0.38), dashMat);
    brow.position.set(0, 2.58, 0.82);
    cab.add(pillarL, pillarR, brow);

    // Translucent Windshield Glass Sheen + Monsoon Rain Streaks overlays
    const glassSheenTex = createCabGlassReflectionTexture(this.maxAnisotropy);
    this.texturesToDispose.push(glassSheenTex);
    const glassSheenMat = new THREE.MeshBasicMaterial({
      map: glassSheenTex,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.materialsToDispose.push(glassSheenMat);
    this.cabGlassSheenOverlay = new THREE.Mesh(new THREE.PlaneGeometry(2.64, 1.48), glassSheenMat);
    this.cabGlassSheenOverlay.position.set(0, 1.98, 0.94);
    this.cabGlassSheenOverlay.rotation.y = Math.PI;
    cab.add(this.cabGlassSheenOverlay);

    const rainGlassTex = createWindshieldRainTexture(this.maxAnisotropy);
    this.texturesToDispose.push(rainGlassTex);
    const rainGlassMat = new THREE.MeshBasicMaterial({
      map: rainGlassTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.materialsToDispose.push(rainGlassMat);
    this.cabWindshieldRainOverlay = new THREE.Mesh(new THREE.PlaneGeometry(2.64, 1.48), rainGlassMat);
    this.cabWindshieldRainOverlay.position.set(0, 1.98, 0.96);
    this.cabWindshieldRainOverlay.rotation.y = Math.PI;
    this.cabWindshieldRainOverlay.visible = false;
    cab.add(this.cabWindshieldRainOverlay);

    // Interior working dual windshield wipers visible from driver seat!
    this.wiperLeft = new THREE.Group();
    this.wiperLeft.position.set(-0.55, 1.28, 1.02);
    const inBladeL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.05, 0.04), wiperMat);
    inBladeL.position.y = 0.52;
    this.wiperLeft.add(inBladeL);

    this.wiperRight = new THREE.Group();
    this.wiperRight.position.set(0.55, 1.28, 1.02);
    const inBladeR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.05, 0.04), wiperMat);
    inBladeR.position.y = 0.52;
    this.wiperRight.add(inBladeR);
    cab.add(this.wiperLeft, this.wiperRight);

    // Rearview/side interior monitors
    [-1.12, 1.12].forEach((mx) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.04), mirrorMat);
      m.position.set(mx, 2.28, 0.72);
      m.rotation.y = Math.PI + Math.sign(mx) * 0.22;
      cab.add(m);
    });

    this.cabInteriorGroup = cab;
    leadCar.add(cab);
  }

  /** Detailed interactive 3D Dhaka MRT Line-6 Passenger Coach Interior (Car 2) */
  private buildPassengerCoachInterior(coachCar: THREE.Group): void {
    const g = new THREE.Group();
    const len = CAR_LENGTH_M - 0.35;

    const floorMat = new THREE.MeshStandardMaterial({ color: 0xbac4c6, roughness: 0.56, metalness: 0.06 });
    this.coachFloorMat = floorMat;
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6ecea, roughness: 0.5, metalness: 0.08 });
    const ceilingMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f4, roughness: 0.62 });
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xeffcf6,
      emissiveIntensity: 1.2,
      roughness: 0.18,
    });
    this.coachLedMat = ledMat;
    const benchBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d70b8, roughness: 0.38, metalness: 0.1 });
    const benchGreenMat = new THREE.MeshStandardMaterial({ color: 0x008c45, roughness: 0.36, metalness: 0.1 });
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2ebee, roughness: 0.16, metalness: 0.94 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.52 });
    const winGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xaad8e6,
      transparent: true,
      opacity: 0.12,
      roughness: 0.05,
      metalness: 0.25,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const routeStripTex = createMrtRouteStripTexture(STATIONS, this.maxAnisotropy);
    this.texturesToDispose.push(routeStripTex);
    const routeStripMat = new THREE.MeshStandardMaterial({
      map: routeStripTex,
      emissiveMap: routeStripTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.28,
      roughness: 0.22,
    });
    // Interior lighting reacts dynamically to cabinLightsOn toggle!
    const coachLight = new THREE.PointLight(0xf3fff8, 1.85, 20, 1.2);
    coachLight.position.set(0, 3.45, 0);
    g.add(coachLight);
    this.coachPointLight = coachLight;
    const skinMat = new THREE.MeshStandardMaterial({ color: 0x8c5a3c, roughness: 0.72 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.85 });
    const pantMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 });
    const shirtPalette = [0x0ea5e9, 0xd946ef, 0xf97316, 0x10b981, 0xe11d48, 0xfacc15, 0x6366f1, 0xf8fafc, 0x14b8a6];

    this.materialsToDispose.push(
      floorMat,
      wallMat,
      ceilingMat,
      ledMat,
      benchBlueMat,
      benchGreenMat,
      poleMat,
      strapMat,
      winGlassMat,
      yellowLineMat,
      routeStripMat,
      skinMat,
      hairMat,
      pantMat
    );

    // Anti-slip floor & yellow doorway strips
    const floor = new THREE.Mesh(new THREE.BoxGeometry(2.86, 0.14, len), floorMat);
    floor.position.set(0, 1.06, 0);
    g.add(floor);
    [-4.6, 0, 4.6].forEach((dz) => {
      const ys = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 1.4), yellowLineMat);
      ys.position.set(1.25, 1.14, dz);
      const ysL = ys.clone();
      ysL.position.x = -1.25;
      g.add(ys, ysL);
    });

    // Ceiling & bright fluorescent LED light strips
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(2.84, 0.16, len), ceilingMat);
    ceiling.position.set(0, 3.88, 0);
    g.add(ceiling);
    [-0.65, 0.65].forEach((lx) => {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, len - 0.8), ledMat);
      led.position.set(lx, 3.78, 0);
      g.add(led);
    });

    // Lower side walls + upper header + transparent panoramic side windows
    [-1.4, 1.4].forEach((wx) => {
      const lowWall = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.15, len), wallMat);
      lowWall.position.set(wx, 1.68, 0);
      const topWall = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.56, len), wallMat);
      topWall.position.set(wx, 3.55, 0);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.05), winGlassMat);
      glass.rotation.y = wx > 0 ? -Math.PI / 2 : Math.PI / 2;
      glass.position.set(wx - Math.sign(wx) * 0.02, 2.76, 0);
      // Crisp aluminum vertical window mullions so panoramic view feels like a real metro coach
      [-5.6, -1.8, 1.8, 5.6].forEach((mz) => {
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.06, 0.12), poleMat);
        mullion.position.set(wx - Math.sign(wx) * 0.03, 2.76, mz);
        g.add(mullion);
      });
      // Authentic 16-station Dhaka MRT Line-6 LED Route Strip Map above doorways
      [-4.6, 0, 4.6].forEach((sz) => {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 1.92), routeStripMat);
        strip.position.set(wx - Math.sign(wx) * 0.075, 3.45, sz);
        g.add(strip);
      });
      g.add(lowWall, topWall, glass);
    });

    // Front & rear gangway bulkheads with glass pass-through window
    [-len / 2, len / 2].forEach((bz) => {
      const bhL = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.75, 0.12), wallMat);
      bhL.position.set(-0.96, 2.48, bz);
      const bhR = bhL.clone();
      bhR.position.x = 0.96;
      const bhTop = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 0.12), wallMat);
      bhTop.position.set(0, 3.52, bz);
      g.add(bhL, bhR, bhTop);
    });

    // Iconic Dhaka MRT Longitudinal Benches (Green Priority + Blue Standard)
    const benchZones = [
      { z: -6.9, l: 3.1, mat: benchGreenMat },
      { z: -2.3, l: 2.8, mat: benchBlueMat },
      { z: 2.3, l: 2.8, mat: benchBlueMat },
      { z: 6.9, l: 3.1, mat: benchGreenMat },
    ];
    benchZones.forEach((bz) => {
      [-1.08, 1.08].forEach((bx) => {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, bz.l), bz.mat);
        seat.position.set(bx, 1.56, bz.z);
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.55, bz.l), bz.mat);
        back.position.set(bx + Math.sign(bx) * 0.22, 1.88, bz.z);
        g.add(seat, back);
      });
    });

    // Vertical stainless-steel grab poles + horizontal overhead grab rails + straps
    const poleGeo = new THREE.CylinderGeometry(0.025, 0.025, 2.66, 8);
    [-6.9, -2.3, 0, 2.3, 6.9].forEach((pz) => {
      if (pz === 0) {
        const centerPole = new THREE.Mesh(poleGeo, poleMat);
        centerPole.position.set(0, 2.46, pz);
        g.add(centerPole);
      } else {
        [-0.75, 0.75].forEach((px) => {
          const pole = new THREE.Mesh(poleGeo, poleMat);
          pole.position.set(px, 2.46, pz);
          g.add(pole);
        });
      }
    });
    [-0.72, 0.72].forEach((rx) => {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len - 1.2, 8), poleMat);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(rx, 3.18, 0);
      g.add(rail);
      for (let sz = -7.2; sz <= 7.2; sz += 1.8) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.12), strapMat);
        strap.position.set(rx, 2.98, sz);
        g.add(strap);
      }
    });

    // Helper to build a seated or standing passenger inside the coach
    const makePassenger = (shirtHex: number, seated: boolean): THREE.Group => {
      const p = new THREE.Group();
      const sMat = new THREE.MeshStandardMaterial({ color: shirtHex, roughness: 0.72 });
      this.materialsToDispose.push(sMat);
      if (seated) {
        const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.36), pantMat);
        thigh.position.set(0, 0.44, 0.12);
        const shin = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.42, 0.18), pantMat);
        shin.position.set(0, 0.22, 0.24);
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.56, 0.24), sMat);
        torso.position.set(0, 0.78, 0);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 10, 10), skinMat);
        head.position.set(0, 1.22, 0);
        const hair = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
        hair.position.set(0, 1.24, -0.01);
        p.add(thigh, shin, torso, head, hair);
      } else {
        const legs = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.78, 0.22), pantMat);
        legs.position.y = 0.39;
        const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.62, 0.25), sMat);
        torso.position.y = 1.08;
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), skinMat);
        head.position.y = 1.54;
        const hair = new THREE.Mesh(new THREE.SphereGeometry(0.155, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
        hair.position.set(0, 1.56, -0.01);
        p.add(legs, torso, head, hair);
      }
      return p;
    };

    // 10 Seated passengers facing across the aisle
    const seatCoords = [
      [-1.06, -7.6, Math.PI / 2],
      [-1.06, -6.2, Math.PI / 2],
      [1.06, -7.1, -Math.PI / 2],
      [-1.06, -2.5, Math.PI / 2],
      [1.06, -2.9, -Math.PI / 2],
      [1.06, -1.7, -Math.PI / 2],
      [-1.06, 2.2, Math.PI / 2],
      [1.06, 2.6, -Math.PI / 2],
      [-1.06, 6.4, Math.PI / 2],
      [1.06, 7.2, -Math.PI / 2],
    ];
    seatCoords.forEach(([x, z, rotY], idx) => {
      const sp = makePassenger(shirtPalette[idx % shirtPalette.length], true);
      sp.position.set(x, 1.18, z);
      sp.rotation.y = rotY;
      g.add(sp);
    });

    // 8 Standing passengers holding poles/straps (gently sway with train physics!)
    const standCoords = [
      [-0.45, -5.0],
      [0.48, -3.7],
      [-0.42, -0.9],
      [0.46, 0.7],
      [-0.46, 3.8],
      [0.42, 4.9],
      [-0.44, 7.9],
      [0.48, -7.9],
    ];
    standCoords.forEach(([x, z], idx) => {
      const stp = makePassenger(shirtPalette[(idx + 4) % shirtPalette.length], false);
      stp.position.set(x, 1.14, z);
      stp.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(stp);
      this.coachStandingPassengers.push({ group: stp, phase: idx * 1.1, baseX: x });
    });

    g.visible = false;
    this.passengerCoachInteriorGroup = g;
    coachCar.add(g);
  }

  private buildOncomingTrainAndSignals(): void {
    // 1. Opposite-bound 6-car MRT Line-6 sister train running northward on left track
    const oncBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xd6dee0,
      metalness: 0.72,
      roughness: 0.28,
      clearcoat: 0.5,
    });
    const oncGreenMat = new THREE.MeshStandardMaterial({ color: 0x008c45, roughness: 0.35, metalness: 0.2 });
    const oncRedMat = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.35, metalness: 0.2 });
    const oncRoofMat = new THREE.MeshStandardMaterial({ color: 0x5b676b, roughness: 0.5, metalness: 0.4 });
    const oncDarkMat = new THREE.MeshStandardMaterial({ color: 0x1d2528, roughness: 0.65, metalness: 0.5 });
    const oncWinMat = new THREE.MeshStandardMaterial({
      color: 0x1a2c35,
      emissive: 0xffe9be,
      emissiveIntensity: 0.45,
      roughness: 0.14,
      metalness: 0.65,
    });
    const oncHeadlightMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    this.materialsToDispose.push(oncBodyMat, oncGreenMat, oncRedMat, oncRoofMat, oncDarkMat, oncWinMat, oncHeadlightMat);

    const bodyGeo = new THREE.BoxGeometry(2.92, 3.08, CAR_LENGTH_M - 0.15);
    const roofGeo = new THREE.BoxGeometry(2.72, 0.36, CAR_LENGTH_M);
    const greenGeo = new THREE.BoxGeometry(2.97, 0.46, CAR_LENGTH_M);
    const redGeo = new THREE.BoxGeometry(2.98, 0.16, CAR_LENGTH_M);
    const winGeo = new THREE.BoxGeometry(0.06, 1.0, 1.75);
    const chassisGeo = new THREE.BoxGeometry(2.72, 0.65, CAR_LENGTH_M - 0.4);
    const hlGeo = new THREE.BoxGeometry(0.45, 0.25, 0.14);
    this.geometriesToDispose.push(bodyGeo, roofGeo, greenGeo, redGeo, winGeo, chassisGeo, hlGeo);

    for (let i = 0; i < TRAIN_CAR_COUNT; i++) {
      const car = new THREE.Group();
      const ch = new THREE.Mesh(chassisGeo, oncDarkMat);
      ch.position.y = 0.78;
      const body = new THREE.Mesh(bodyGeo, oncBodyMat);
      body.position.y = 2.55;
      const roof = new THREE.Mesh(roofGeo, oncRoofMat);
      roof.position.y = 4.22;
      const gBand = new THREE.Mesh(greenGeo, oncGreenMat);
      gBand.position.y = 2.02;
      const rBand = new THREE.Mesh(redGeo, oncRedMat);
      rBand.position.y = 1.62;
      car.add(ch, body, roof, gBand, rBand);

      for (let wz = -6.8; wz <= 6.8; wz += 4.5) {
        const wR = new THREE.Mesh(winGeo, oncWinMat);
        wR.position.set(1.47, 2.95, wz);
        const wL = wR.clone();
        wL.position.x = -1.47;
        car.add(wR, wL);
      }

      if (i === 0) {
        [-0.9, 0.9].forEach((hx) => {
          const hl = new THREE.Mesh(hlGeo, oncHeadlightMat);
          hl.position.set(hx, 1.72, -CAR_LENGTH_M / 2 - 0.08);
          car.add(hl);
        });
      }
      this.scene.add(car);
      this.oncomingCars.push(car);
    }

    // 2. Live 3-Aspect LED Block Signals approaching each station along the viaduct
    const postGeo = new THREE.CylinderGeometry(0.09, 0.11, 4.4, 8);
    const boxGeo = new THREE.BoxGeometry(0.46, 1.25, 0.28);
    const lensGeo = new THREE.CircleGeometry(0.14, 12);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x2c3437, roughness: 0.5, metalness: 0.7 });
    this.geometriesToDispose.push(postGeo, boxGeo, lensGeo);
    this.materialsToDispose.push(postMat);

    for (let i = 1; i < STATIONS.length; i++) {
      const sz = STATIONS[i].distanceM - 240;
      const cx = getTrackCenterX(sz);
      const yaw = getTrackYaw(sz);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);

      const sg = new THREE.Group();
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.y = 2.2;
      const head = new THREE.Mesh(boxGeo, postMat);
      head.position.set(0, 4.2, 0);

      const green = new THREE.MeshBasicMaterial({ color: 0x10b981 });
      const yellow = new THREE.MeshBasicMaterial({ color: 0x29230b });
      const red = new THREE.MeshBasicMaterial({ color: 0x290d0d });
      this.materialsToDispose.push(green, yellow, red);

      const redL = new THREE.Mesh(lensGeo, red);
      redL.position.set(0, 4.55, -0.15);
      redL.rotation.y = Math.PI;
      const yelL = new THREE.Mesh(lensGeo, yellow);
      yelL.position.set(0, 4.2, -0.15);
      yelL.rotation.y = Math.PI;
      const grnL = new THREE.Mesh(lensGeo, green);
      grnL.position.set(0, 3.85, -0.15);
      grnL.rotation.y = Math.PI;

      sg.add(post, head, redL, yelL, grnL);
      sg.position.set(cx + 4.05 * cos, VIADUCT_HEIGHT_M, sz - 4.05 * sin);
      sg.rotation.y = yaw;
      this.scene.add(sg);
      this.blockSignals.push({
        z: sz,
        green,
        yellow,
        red,
        holdSec: 0,
        holdArmed: false,
        tripped: false,
      });
    }
  }

  private updateOncomingAndSignals(dt: number): void {
    // Move opposite-bound train northward along left track (-TRACK_GAUGE_OFFSET_X)
    const oncSpeed = this.screen === 'menu' ? 0 : 21.5;
    this.oncomingZ -= oncSpeed * dt;

    if (this.oncomingZ < this.zMeters - 460) {
      this.oncomingZ = this.zMeters + 560 + Math.random() * 260;
      this.oncomingWhooshPlayed = false;
    }

    const relZ = this.oncomingZ - this.zMeters;
    const isNearPlayer = Math.abs(relZ) < 520;
    if (isNearPlayer && !this.oncomingWhooshPlayed && relZ < 28 && relZ > -8 && Math.abs(this.speedMs) > 2 && this.screen === 'playing') {
      this.oncomingWhooshPlayed = true;
      this.audio.playPassByWhoosh();
    }

    for (let i = 0; i < this.oncomingCars.length; i++) {
      const car = this.oncomingCars[i];
      car.visible = isNearPlayer && this.oncomingZ > 0 && this.oncomingZ < TOTAL_LINE_LENGTH_M + 200;
      if (!car.visible) continue;
      const carZ = this.oncomingZ + CAR_LENGTH_M / 2 + i * (CAR_LENGTH_M + CAR_GAP_M);
      const cx = getTrackCenterX(carZ);
      const yaw = getTrackYaw(carZ);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      car.position.set(
        cx - TRACK_GAUGE_OFFSET_X * cos,
        VIADUCT_HEIGHT_M + 0.16,
        carZ + TRACK_GAUGE_OFFSET_X * sin
      );
      car.rotation.set(0, yaw, 0);
    }

    // Update 3-aspect block signal LEDs + Dynamic Red Signal Holds
    let nextSigAspect: SignalAspect = 'green';
    let nextSigDist: number | null = null;
    for (const sig of this.blockSignals) {
      const dist = sig.z - this.zMeters;

      if (sig.holdArmed && dist < 480 && dist > 220 && this.screen === 'playing') {
        sig.holdArmed = false;
        sig.holdSec = 10 + Math.random() * 6;
        this.showWarning('Dispatch Hold: RED Signal Ahead — Slow to Stop');
        this.audio.playAtpAlarm(false);
      }

      if (sig.holdSec > 0 && dist < 480 && dist > -20) {
        sig.holdSec = Math.max(0, sig.holdSec - dt);
        if (sig.holdSec === 0 && this.screen === 'playing' && dist > 0 && dist < 280) {
          this.showWarning('Signal Cleared to GREEN — Proceed');
        }
      }

      if (this.screen === 'playing' && sig.holdSec > 0 && dist <= 0 && dist > -14 && this.speedMs > 1.2 && !sig.tripped) {
        sig.tripped = true;
        this.eBrakeActive = true;
        this.notch = 0;
        this.atpAlarm = 'red_signal';
        this.audio.playAtpAlarm(true);
        this.audio.playBrakeHiss(0.75);
        this.showWarning('ATP SPAD! Passed RED Signal — Emergency Brake Engaged');
      }

      let aspect: SignalAspect = 'green';
      if (sig.holdSec > 0 && dist > -30) {
        aspect = 'red';
      } else if (dist > 0 && dist < 320) {
        aspect = 'yellow';
      } else if (dist <= 0 && dist > -60) {
        aspect = 'red';
      }

      if (aspect === 'red') {
        sig.green.color.setHex(0x0b261b);
        sig.yellow.color.setHex(0x29230b);
        sig.red.color.setHex(0xef4444);
      } else if (aspect === 'yellow') {
        sig.green.color.setHex(0x0b261b);
        sig.yellow.color.setHex(0xfbbf24);
        sig.red.color.setHex(0x290d0d);
      } else {
        sig.green.color.setHex(0x10b981);
        sig.yellow.color.setHex(0x29230b);
        sig.red.color.setHex(0x290d0d);
      }

      if (dist > 0 && dist < 680 && (nextSigDist === null || dist < nextSigDist)) {
        nextSigDist = dist;
        nextSigAspect = aspect;
      }
    }
    this.signalAspect = nextSigAspect;
    this.signalDistanceM = nextSigDist;
  }

  private buildWeatherAndSparks(): void {
    // Animated pantograph electric sparks
    this.sparkGroup = new THREE.Group();
    const sparkCount = 28;
    const spPos = new Float32Array(sparkCount * 3);
    const spGeo = new THREE.BufferGeometry();
    spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
    const spMat = new THREE.PointsMaterial({
      color: 0x67e8f9,
      size: 0.42,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new THREE.Points(spGeo, spMat);
    this.sparkPoints.frustumCulled = false;
    this.sparkLight = new THREE.PointLight(0x7dd3fc, 0, 14, 2);
    this.sparkGroup.add(this.sparkPoints, this.sparkLight);
    this.scene.add(this.sparkGroup);
    this.geometriesToDispose.push(spGeo);
    this.materialsToDispose.push(spMat);

    // 3D Monsoon Raindrop streaks
    const rainCount = 520;
    this.rainPositions = new Float32Array(rainCount * 2 * 3);
    for (let i = 0; i < rainCount; i++) {
      const rx = (Math.random() - 0.5) * 90;
      const ry = Math.random() * 44;
      const rz = (Math.random() - 0.5) * 110;
      const base = i * 6;
      this.rainPositions[base] = rx;
      this.rainPositions[base + 1] = ry;
      this.rainPositions[base + 2] = rz;
      this.rainPositions[base + 3] = rx - 0.16;
      this.rainPositions[base + 4] = ry - 1.6;
      this.rainPositions[base + 5] = rz - 0.35;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xc2d8e8,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.visible = false;
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);
    this.geometriesToDispose.push(rainGeo);
    this.materialsToDispose.push(rainMat);

    // High-speed peripheral motion-blur streaks (subtle cockpit peripheral speed cue > 62 km/h)
    const streakCount = 32;
    const streakPos = new Float32Array(streakCount * 2 * 3);
    for (let i = 0; i < streakCount; i++) {
      const ang = (i / streakCount) * Math.PI * 2;
      const rad = 2.6 + (i % 3) * 0.65;
      const x = Math.cos(ang) * rad;
      const y = Math.sin(ang) * rad * 0.65;
      const zStart = -2.2 - (i % 4) * 1.4;
      const b = i * 6;
      streakPos[b] = x;
      streakPos[b + 1] = y;
      streakPos[b + 2] = zStart;
      streakPos[b + 3] = x * 1.04;
      streakPos[b + 4] = y * 1.04;
      streakPos[b + 5] = zStart - 3.6;
    }
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
    this.motionStreaksMat = new THREE.LineBasicMaterial({
      color: 0xdbeafe,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.motionStreaksLines = new THREE.LineSegments(streakGeo, this.motionStreaksMat);
    this.motionStreaksLines.visible = false;
    this.motionStreaksLines.frustumCulled = false;
    this.scene.add(this.motionStreaksLines);
    this.geometriesToDispose.push(streakGeo);
    this.materialsToDispose.push(this.motionStreaksMat);
  }

  private updateCorridorGeometry(centerZ: number, force = false): void {
    const snappedZ = Math.floor(centerZ / VIADUCT_SEG_LEN) * VIADUCT_SEG_LEN;
    if (!force && snappedZ === this.lastCorridorSnapZ) return;
    this.lastCorridorSnapZ = snappedZ;

    // Update ground, sky dome, parallax Dhaka skyline cylinders & sun shafts
    const trackCx = getTrackCenterX(centerZ);
    this.groundPlane.position.set(trackCx, 0, centerZ);
    this.skyDome.position.set(trackCx, 0, centerZ);
    if (this.skylineNearMesh) {
      this.skylineNearMesh.position.set(trackCx, 44, centerZ);
      if (this.skylineNearMat.map) {
        this.skylineNearMat.map.offset.x = (centerZ * 0.00018) % 1;
        if (this.skylineNearMat.emissiveMap) this.skylineNearMat.emissiveMap.offset.x = this.skylineNearMat.map.offset.x;
      }
    }
    if (this.skylineFarMesh) {
      this.skylineFarMesh.position.set(trackCx, 66, centerZ);
      if (this.skylineFarMat.map) {
        this.skylineFarMat.map.offset.x = (centerZ * 0.00009) % 1;
        if (this.skylineFarMat.emissiveMap) this.skylineFarMat.emissiveMap.offset.x = this.skylineFarMat.map.offset.x;
      }
    }
    if (this.sunShaftsGroup) {
      this.sunShaftsGroup.position.set(trackCx, 0, centerZ);
    }
    if (this.depotGroup) {
      this.depotGroup.visible = centerZ < 450;
    }

    // 1. Viaduct deck, parapets, steel rails, third rail, road, catenary wires
    for (let i = 0; i < VIADUCT_COUNT; i++) {
      const z = snappedZ - CORRIDOR_HALF_SPAN + i * VIADUCT_SEG_LEN;
      const cx = getTrackCenterX(z);
      const yaw = getTrackYaw(z);

      // Deck
      _dummy.position.set(cx, VIADUCT_HEIGHT_M - 0.78, z);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.viaductSpans.setMatrixAt(i, _dummy.matrix);

      // Road directly beneath viaduct
      _dummy.position.set(cx, 0.04, z);
      _dummy.updateMatrix();
      this.roadMesh.setMatrixAt(i, _dummy.matrix);

      // Left / Right parapets
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      _dummy.position.set(cx - 4.58 * cos, VIADUCT_HEIGHT_M + 0.58, z + 4.58 * sin);
      _dummy.updateMatrix();
      this.parapetLeft.setMatrixAt(i, _dummy.matrix);
      _dummy.position.set(cx + 4.58 * cos, VIADUCT_HEIGHT_M + 0.58, z - 4.58 * sin);
      _dummy.updateMatrix();
      this.parapetRight.setMatrixAt(i, _dummy.matrix);

      // Standard gauge (1.435m) rails for both tracks
      const rOffs = [
        -TRACK_GAUGE_OFFSET_X - 0.72,
        -TRACK_GAUGE_OFFSET_X + 0.72,
        TRACK_GAUGE_OFFSET_X - 0.72,
        TRACK_GAUGE_OFFSET_X + 0.72,
      ];
      const railMeshes = [this.railLeftA, this.railLeftB, this.railRightA, this.railRightB];
      for (let r = 0; r < 4; r++) {
        _dummy.position.set(cx + rOffs[r] * cos, VIADUCT_HEIGHT_M + 0.12, z - rOffs[r] * sin);
        _dummy.updateMatrix();
        railMeshes[r].setMatrixAt(i, _dummy.matrix);
      }

      // Third rail power beams
      _dummy.position.set(cx - 3.35 * cos, VIADUCT_HEIGHT_M + 0.2, z + 3.35 * sin);
      _dummy.updateMatrix();
      this.thirdRailL.setMatrixAt(i, _dummy.matrix);
      _dummy.position.set(cx + 3.35 * cos, VIADUCT_HEIGHT_M + 0.2, z - 3.35 * sin);
      _dummy.updateMatrix();
      this.thirdRailR.setMatrixAt(i, _dummy.matrix);

      // Overhead catenary wires (y = VIADUCT_HEIGHT_M + 6.42)
      _dummy.position.set(cx - TRACK_GAUGE_OFFSET_X * cos, VIADUCT_HEIGHT_M + 6.42, z + TRACK_GAUGE_OFFSET_X * sin);
      _dummy.updateMatrix();
      this.catenaryWires.setMatrixAt(i * 2, _dummy.matrix);
      _dummy.position.set(cx + TRACK_GAUGE_OFFSET_X * cos, VIADUCT_HEIGHT_M + 6.42, z - TRACK_GAUGE_OFFSET_X * sin);
      _dummy.updateMatrix();
      this.catenaryWires.setMatrixAt(i * 2 + 1, _dummy.matrix);
    }

    [
      this.viaductSpans,
      this.roadMesh,
      this.parapetLeft,
      this.parapetRight,
      this.railLeftA,
      this.railLeftB,
      this.railRightA,
      this.railRightB,
      this.thirdRailL,
      this.thirdRailR,
      this.catenaryWires,
    ].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
    });

    // 2. Viaduct support pillars & caps
    const pSnap = Math.floor(centerZ / PILLAR_SPACING) * PILLAR_SPACING;
    for (let i = 0; i < PILLAR_COUNT; i++) {
      const z = pSnap - Math.floor(PILLAR_COUNT / 2) * PILLAR_SPACING + i * PILLAR_SPACING;
      const cx = getTrackCenterX(z);
      const yaw = getTrackYaw(z);
      _dummy.position.set(cx, (VIADUCT_HEIGHT_M - 1.1) / 2, z);
      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      this.pillars.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(cx, VIADUCT_HEIGHT_M - 1.9, z);
      _dummy.updateMatrix();
      this.pillarCaps.setMatrixAt(i, _dummy.matrix);
    }
    this.pillars.instanceMatrix.needsUpdate = true;
    this.pillarCaps.instanceMatrix.needsUpdate = true;

    // 3. Catenary masts, cross arms, and street lamps
    const mSnap = Math.floor(centerZ / MAST_SPACING) * MAST_SPACING;
    for (let i = 0; i < MAST_COUNT; i++) {
      const z = mSnap - Math.floor(MAST_COUNT / 2) * MAST_SPACING + i * MAST_SPACING;
      const cx = getTrackCenterX(z);
      const yaw = getTrackYaw(z);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);

      _dummy.rotation.set(0, yaw, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.position.set(cx - 4.7 * cos, VIADUCT_HEIGHT_M + 3.6, z + 4.7 * sin);
      _dummy.updateMatrix();
      this.catenaryMasts.setMatrixAt(i * 2, _dummy.matrix);
      _dummy.position.set(cx + 4.7 * cos, VIADUCT_HEIGHT_M + 3.6, z - 4.7 * sin);
      _dummy.updateMatrix();
      this.catenaryMasts.setMatrixAt(i * 2 + 1, _dummy.matrix);

      _dummy.position.set(cx, VIADUCT_HEIGHT_M + 6.55, z);
      _dummy.updateMatrix();
      this.catenaryArms.setMatrixAt(i, _dummy.matrix);

      // Street lamps flanking the boulevard below
      _dummy.position.set(cx - 11.4 * cos, 3.5, z + 11.4 * sin);
      _dummy.updateMatrix();
      this.streetLamps.setMatrixAt(i * 2, _dummy.matrix);
      _dummy.position.set(cx + 11.4 * cos, 3.5, z - 11.4 * sin);
      _dummy.updateMatrix();
      this.streetLamps.setMatrixAt(i * 2 + 1, _dummy.matrix);
    }
    this.catenaryMasts.instanceMatrix.needsUpdate = true;
    this.catenaryArms.instanceMatrix.needsUpdate = true;
    this.streetLamps.instanceMatrix.needsUpdate = true;

    // 4. Diverse Dhaka Architectural Skyline (Brick Apartments, Glass Corporate Towers, Commercial Plazas + Signs, Construction Sites + Cranes)
    const brickPalette = [0xf5ede3, 0xe8d5c4, 0xd8c3b0, 0xe3dfd5, 0xd6b8a2, 0xcfdad6];
    const glassPalette = [0xffffff, 0xd4eefc, 0xc7f5e8, 0xdce4f7];
    const commPalette = [0xf7f2e8, 0xe8eff5, 0xf3e5d8];
    const bSpacing = 18;
    const bRowStart = Math.floor((centerZ - 420) / bSpacing);

    let brickIdx = 0;
    let glassIdx = 0;
    let commIdx = 0;
    let constIdx = 0;

    for (let r = 0; r < 45; r++) {
      const rowId = bRowStart + r;
      const z = rowId * bSpacing;
      const cx = getTrackCenterX(z);
      const yaw = getTrackYaw(z);

      // Keep clear of station canopies
      const nearStation = STATIONS.some((s) => Math.abs(z - (s.distanceM - 48)) < 85);
      for (const side of [-1, 1]) {
        for (const layer of [0, 1]) {
          const seed = Math.abs(Math.sin(rowId * 12.9898 + side * 78.233 + layer * 41.31) * 43758.5453) % 1;
          const seed2 = Math.abs(Math.sin(rowId * 31.123 + side * 19.7 + layer * 97.1) * 19453.21) % 1;
          const seed3 = Math.abs(Math.sin(rowId * 67.41 + side * 43.1 + layer * 17.9) * 28913.7) % 1;

          const minOffset = nearStation ? 34 : 23;
          const xDist = minOffset + layer * 24 + seed * 14;
          const width = 10 + seed2 * 11;
          const depth = 11 + seed * 9;
          const isCBD = z > 10500;
          const districtBoost = z > 13500 ? 1.65 : z > 8200 ? 1.28 : 0.94;

          const wx = cx + side * xDist;
          const wz = z + (seed2 - 0.5) * 6;
          const rotY = yaw + (seed - 0.5) * 0.08;

          // Assign distinct Dhaka architectural archetype deterministically
          const archetypeRoll = seed3;
          if (archetypeRoll < 0.09 && constIdx < 20) {
            // Under-Construction Building + Tower Crane
            const height = (15 + seed * 24) * districtBoost;
            _dummy.position.set(wx, 0, wz);
            _dummy.rotation.set(0, rotY, 0);
            _dummy.scale.set(width, height, depth);
            _dummy.updateMatrix();
            this.constructionTowers.setMatrixAt(constIdx, _dummy.matrix);

            _dummy.position.set(wx + (seed2 - 0.5) * 3, height, wz);
            _dummy.rotation.set(0, rotY + seed * Math.PI, 0);
            _dummy.scale.set(1, 1, 1);
            _dummy.updateMatrix();
            this.craneMasts.setMatrixAt(constIdx, _dummy.matrix);

            _dummy.position.set(wx + (seed2 - 0.5) * 3, height + 13.5, wz);
            _dummy.rotation.set(0, rotY + seed * Math.PI + this.simTimeSec * 0.04, 0);
            _dummy.scale.set(1, 1, 1);
            _dummy.updateMatrix();
            this.craneJibs.setMatrixAt(constIdx, _dummy.matrix);
            constIdx++;
          } else if ((archetypeRoll < (isCBD ? 0.56 : 0.34)) && glassIdx < 70) {
            // Modern Reflective Tinted Glass Corporate Tower
            const height = (22 + seed * 36 + layer * 10) * districtBoost;
            _dummy.position.set(wx, 0, wz);
            _dummy.rotation.set(0, rotY, 0);
            _dummy.scale.set(width * 0.92, height, depth * 0.92);
            _dummy.updateMatrix();
            this.glassTowers.setMatrixAt(glassIdx, _dummy.matrix);
            _color.setHex(glassPalette[Math.floor(seed * glassPalette.length) % glassPalette.length]);
            this.glassTowers.setColorAt(glassIdx, _color);
            glassIdx++;
          } else if (archetypeRoll < 0.72 && layer === 0 && commIdx < 48) {
            // Roadside Commercial Shopping Complex + Vibrant Dhaka Neon Signboard
            const height = (11 + seed * 14) * (z > 13000 ? 1.25 : 1.0);
            _dummy.position.set(wx, 0, wz);
            _dummy.rotation.set(0, rotY, 0);
            _dummy.scale.set(width * 1.12, height, depth * 1.06);
            _dummy.updateMatrix();
            this.commercialPlazas.setMatrixAt(commIdx, _dummy.matrix);
            _color.setHex(commPalette[Math.floor(seed2 * commPalette.length) % commPalette.length]);
            this.commercialPlazas.setColorAt(commIdx, _color);

            // Facing billboard on rooftop facing track
            _dummy.position.set(wx - side * (width * 0.42), height + 0.1, wz);
            _dummy.rotation.set(0, rotY + (side > 0 ? -Math.PI / 2 : Math.PI / 2), 0);
            _dummy.scale.set(depth * 0.86, 3.8, 1);
            _dummy.updateMatrix();
            this.rooftopBillboards.setMatrixAt(commIdx, _dummy.matrix);
            commIdx++;
          } else if (brickIdx < 100) {
            // Brick & Concrete Dhaka Residential Apartment + Water Tank + Rooftop Garden Terrace
            const height = (14 + seed * 24 + layer * 6) * districtBoost;
            _dummy.position.set(wx, 0, wz);
            _dummy.rotation.set(0, rotY, 0);
            _dummy.scale.set(width, height, depth);
            _dummy.updateMatrix();
            this.buildings.setMatrixAt(brickIdx, _dummy.matrix);

            _dummy.position.set(wx + (seed - 0.5) * 2.5, height, wz + (seed2 - 0.5) * 3.0);
            _dummy.rotation.set(0, rotY, 0);
            _dummy.scale.set(0.9 + seed2 * 0.4, 0.9 + seed * 0.35, 0.9 + seed2 * 0.4);
            _dummy.updateMatrix();
            this.waterTanks.setMatrixAt(brickIdx, _dummy.matrix);

            if (seed2 > 0.42) {
              _dummy.position.set(wx, height, wz);
              _dummy.rotation.set(0, rotY, 0);
              _dummy.scale.set(width * 0.72, 1, depth * 0.72);
            } else {
              _dummy.position.set(0, -100, 0);
              _dummy.scale.set(0.01, 0.01, 0.01);
            }
            _dummy.updateMatrix();
            this.rooftopGardens.setMatrixAt(brickIdx, _dummy.matrix);

            _color.setHex(brickPalette[Math.floor(seed * brickPalette.length) % brickPalette.length]);
            this.buildings.setColorAt(brickIdx, _color);
            brickIdx++;
          }
        }
      }
    }

    // Hide unused pool slots cleanly below ground
    _dummy.position.set(0, -200, 0);
    _dummy.scale.set(0.01, 0.01, 0.01);
    _dummy.updateMatrix();
    for (let i = brickIdx; i < 100; i++) {
      this.buildings.setMatrixAt(i, _dummy.matrix);
      this.waterTanks.setMatrixAt(i, _dummy.matrix);
      this.rooftopGardens.setMatrixAt(i, _dummy.matrix);
    }
    for (let i = glassIdx; i < 70; i++) this.glassTowers.setMatrixAt(i, _dummy.matrix);
    for (let i = commIdx; i < 48; i++) {
      this.commercialPlazas.setMatrixAt(i, _dummy.matrix);
      this.rooftopBillboards.setMatrixAt(i, _dummy.matrix);
    }
    for (let i = constIdx; i < 20; i++) {
      this.constructionTowers.setMatrixAt(i, _dummy.matrix);
      this.craneMasts.setMatrixAt(i, _dummy.matrix);
      this.craneJibs.setMatrixAt(i, _dummy.matrix);
    }

    this.buildings.instanceMatrix.needsUpdate = true;
    this.waterTanks.instanceMatrix.needsUpdate = true;
    this.rooftopGardens.instanceMatrix.needsUpdate = true;
    this.glassTowers.instanceMatrix.needsUpdate = true;
    this.commercialPlazas.instanceMatrix.needsUpdate = true;
    this.rooftopBillboards.instanceMatrix.needsUpdate = true;
    this.constructionTowers.instanceMatrix.needsUpdate = true;
    this.craneMasts.instanceMatrix.needsUpdate = true;
    this.craneJibs.instanceMatrix.needsUpdate = true;
    if (this.buildings.instanceColor) this.buildings.instanceColor.needsUpdate = true;
    if (this.glassTowers.instanceColor) this.glassTowers.instanceColor.needsUpdate = true;
    if (this.commercialPlazas.instanceColor) this.commercialPlazas.instanceColor.needsUpdate = true;

    // 5. Roadside Trees along Dhaka boulevards
    const tSpacing = 15;
    const tStart = Math.floor((centerZ - 410) / tSpacing);
    let tIdx = 0;
    for (let r = 0; r < 55 && tIdx < 110; r++) {
      const rowId = tStart + r;
      const z = rowId * tSpacing;
      const cx = getTrackCenterX(z);
      const nearStation = STATIONS.some((s) => Math.abs(z - (s.distanceM - 48)) < 80);
      for (const side of [-1, 1]) {
        if (tIdx >= 110) break;
        const seed = Math.abs(Math.sin(rowId * 91.7 + side * 14.3) * 12345.67) % 1;
        const xOff = (nearStation ? 22 : 14.5) + seed * 3.5;
        const sc = 0.85 + seed * 0.38;
        _dummy.position.set(cx + side * xOff, 0, z + (seed - 0.5) * 4);
        _dummy.rotation.set(0, seed * Math.PI * 2, 0);
        _dummy.scale.set(sc, sc, sc);
        _dummy.updateMatrix();
        this.treeTrunks.setMatrixAt(tIdx, _dummy.matrix);
        this.treeCanopies.setMatrixAt(tIdx, _dummy.matrix);
        _color.setHSL(0.32 + (seed - 0.5) * 0.05, 0.44, 0.24 + seed * 0.12);
        this.treeCanopies.setColorAt(tIdx, _color);
        tIdx++;
      }
    }
    this.treeTrunks.instanceMatrix.needsUpdate = true;
    this.treeCanopies.instanceMatrix.needsUpdate = true;
    if (this.treeCanopies.instanceColor) this.treeCanopies.instanceColor.needsUpdate = true;

    // 6. Toggle visibility of the 16 stations cleanly by proximity
    for (const st of this.stations) {
      st.group.visible = Math.abs(st.def.distanceM - centerZ) < 620;
    }
  }

  private updateTraffic(dt: number): void {
    const isNightish = this.weather === 'night' || this.weather === 'monsoon' || this.weather === 'sunset';
    this.trafficLights.visible = isNightish;

    for (let i = 0; i < this.trafficVehicles.length; i++) {
      const v = this.trafficVehicles[i];
      v.zOffset += v.speed * dt;
      if (v.zOffset > 390) v.zOffset -= 780;
      if (v.zOffset < -390) v.zOffset += 780;

      const worldZ = this.zMeters + v.zOffset;
      const cx = getTrackCenterX(worldZ);
      const yaw = getTrackYaw(worldZ);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);

      const wx = cx + v.laneX * cos;
      const wz = worldZ - v.laneX * sin;

      const w = v.type === 0 ? 2.45 : v.type === 2 ? 1.35 : 1.85;
      const h = v.type === 0 ? 3.1 : v.type === 2 ? 1.75 : 1.48;
      const len = v.type === 0 ? 9.2 : v.type === 2 ? 2.65 : 4.4;

      _dummy.position.set(wx, 0.08, wz);
      _dummy.rotation.set(0, yaw + (v.speed < 0 ? Math.PI : 0), 0);
      _dummy.scale.set(w, h, len);
      _dummy.updateMatrix();
      this.trafficMeshes.setMatrixAt(i, _dummy.matrix);

      if (isNightish) {
        const dir = Math.sign(v.speed);
        _dummy.position.set(wx + dir * (len * 0.52) * sin, 0.72, wz + dir * (len * 0.52) * cos);
        _dummy.scale.set(w * 0.75, 1, 1);
        _dummy.updateMatrix();
        this.trafficLights.setMatrixAt(i, _dummy.matrix);
      }
    }
    this.trafficMeshes.instanceMatrix.needsUpdate = true;
    if (isNightish) this.trafficLights.instanceMatrix.needsUpdate = true;
  }

  private updateTrainTransform(dt: number): void {
    const wheelSpin = this.speedMs * dt * 2.1;

    for (let i = 0; i < TRAIN_CAR_COUNT; i++) {
      const carZ = this.zMeters - CAR_LENGTH_M / 2 - i * (CAR_LENGTH_M + CAR_GAP_M);
      const cx = getTrackCenterX(carZ);
      const yaw = getTrackYaw(carZ);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);

      const car = this.trainCars[i];
      car.group.position.set(cx + TRACK_GAUGE_OFFSET_X * cos, VIADUCT_HEIGHT_M + 0.16, carZ - TRACK_GAUGE_OFFSET_X * sin);
      car.group.rotation.set(0, yaw, 0);

      for (const w of car.wheels) {
        w.rotation.x += wheelSpin;
      }

      // Smooth sliding train doors synced with PSDs
      const slide = this.doorProgress * 0.68;
      car.doorsLeft.forEach((d) => {
        d.position.z = (d.userData.closedZ as number) - slide;
      });
      car.doorsRight.forEach((d) => {
        d.position.z = (d.userData.closedZ as number) + slide;
      });
    }

    // Smooth hydraulic Pantograph lift animation on Car 2 roof
    this.pantographLift = THREE.MathUtils.damp(this.pantographLift, this.pantographUp ? 1 : 0, 8.5, dt);
    if (this.pantographArm) {
      this.pantographArm.scale.y = 0.28 + 0.72 * this.pantographLift;
    }
  }

  private updateStationsAndPassengers(dt: number): void {
    const nearIdx = this.getNearestStationIndex(this.zMeters);
    const doorSlide = this.doorProgress * 0.72;

    for (const st of this.stations) {
      if (!st.group.visible) continue;

      const isActiveStation = st.def.index === nearIdx && Math.abs(this.zMeters - st.def.distanceM) < 28;
      const psdTarget = isActiveStation ? doorSlide : 0;

      for (let k = 0; k < st.psdDoorsLeft.length; k++) {
        const dl = st.psdDoorsLeft[k];
        const dr = st.psdDoorsRight[k];
        dl.position.z = (dl.userData.closedZ as number) - psdTarget;
        dr.position.z = (dr.userData.closedZ as number) + psdTarget;
        st.psdIndicators[k].color.setHex(isActiveStation && this.doorsOpen ? 0x10b981 : 0xef4444);
        st.psdIndicators[k].emissive.setHex(isActiveStation && this.doorsOpen ? 0x10b981 : 0xef4444);
      }

      // Dynamic Illuminated Stop Target Beacons & Alignment Light Feedback
      const nextIdx = this.getNextStationIndex();
      const isTargetNext = st.def.index === nextIdx;
      const isExpressSkipped =
        this.isExpressMode &&
        st.def.index > this.startStationIndex &&
        st.def.index < this.endStationIndex &&
        !this.stoppingStations.has(st.def.index);
      const errToStop = this.zMeters - st.def.distanceM; // 0 = exact nose alignment; >0 = overshot; <0 = short
      const absErr = Math.abs(errToStop);

      if (isExpressSkipped) {
        st.stopMarkerMat.color.setHex(0x0f766e);
        st.stopBeaconMat.color.setHex(0x14b8a6);
        st.stopBeaconMat.emissive.setHex(0x0f766e);
        st.stopBeaconMat.emissiveIntensity = 0.25;
        st.stopApproachMat.emissiveIntensity = 0.15;
      } else if (isTargetNext) {
        const pulse = 1.55 + Math.sin(this.simTimeSec * 5.2) * 0.45;
        let beaconColor = 0xfbbf24;
        let beaconEmissive = 0xf59e0b;
        let beaconIntensity = pulse;
        let approachHex = 0xfbbf24;

        if (absErr <= 0.55) {
          // PERFECT ±0.5m sweet spot!
          beaconColor = 0x34d399;
          beaconEmissive = 0x10b981;
          beaconIntensity = 2.8;
          approachHex = 0x34d399;
        } else if (errToStop > 1.8 && errToStop < 24) {
          // Overshot stop target
          beaconColor = 0xf87171;
          beaconEmissive = 0xef4444;
          beaconIntensity = 2.35;
          approachHex = 0xef4444;
        } else if (absErr <= 2.5) {
          // GOOD stopping zone
          beaconColor = 0x6ee7b7;
          beaconEmissive = 0x059669;
          beaconIntensity = 2.1;
          approachHex = 0x10b981;
        }

        st.stopMarkerMat.color.setHex(beaconColor);
        st.stopBeaconMat.color.setHex(beaconColor);
        st.stopBeaconMat.emissive.setHex(beaconEmissive);
        st.stopBeaconMat.emissiveIntensity = beaconIntensity;
        st.stopApproachMat.color.setHex(approachHex);
        st.stopApproachMat.emissive.setHex(approachHex);
        st.stopApproachMat.emissiveIntensity = absErr <= 40 ? 1.25 : 0.75;

        // Cast live stop-zone spotlight onto track & nose when within 180m
        if (this.stopZonePointLight) {
          const distAbs = Math.abs(st.def.distanceM - this.zMeters);
          if (distAbs < 180) {
            const stopWorldX = getTrackCenterX(st.def.distanceM) + TRACK_GAUGE_OFFSET_X;
            this.stopZonePointLight.position.set(stopWorldX, VIADUCT_HEIGHT_M + 2.8, st.def.distanceM);
            this.stopZonePointLight.color.setHex(beaconEmissive);
            this.stopZonePointLight.intensity = this.weather === 'night' || this.weather === 'monsoon' ? 14 : 7;
          } else {
            this.stopZonePointLight.intensity = 0;
          }
        }
      } else {
        st.stopMarkerMat.color.setHex(0x059669);
        st.stopBeaconMat.color.setHex(0x10b981);
        st.stopBeaconMat.emissive.setHex(0x059669);
        st.stopBeaconMat.emissiveIntensity = 0.55;
        st.stopApproachMat.color.setHex(0x10b981);
        st.stopApproachMat.emissive.setHex(0x059669);
        st.stopApproachMat.emissiveIntensity = 0.35;
      }

      // Animate AFC Smart Card Gate readers & swing flaps during passenger exchange
      const tapPulse = isActiveStation && this.doorsOpen ? 0.55 + Math.max(0, Math.sin(this.simTimeSec * 12)) * 1.45 : 0.35;
      for (let m = 0; m < st.afcReaderMats.length; m++) {
        const rm = st.afcReaderMats[m];
        if (isActiveStation && this.doorsOpen) {
          const isRapidFlash = (Math.floor(this.simTimeSec * 5) + m) % 3 !== 0;
          rm.color.setHex(isRapidFlash ? 0x34d399 : 0x38bdf8);
          rm.emissive.setHex(isRapidFlash ? 0x10b981 : 0x0ea5e9);
          rm.emissiveIntensity = tapPulse;
        } else {
          rm.color.setHex(0x10b981);
          rm.emissive.setHex(0x059669);
          rm.emissiveIntensity = 0.35;
        }
      }
      for (let f = 0; f < st.afcFlaps.length; f++) {
        const fl = st.afcFlaps[f];
        fl.position.z = (fl.userData.baseZ as number) + (isActiveStation && this.doorsOpen ? 0.28 : 0);
      }

      // Animate 3D passengers boarding / exiting smoothly when doors are open
      for (const p of st.passengers) {
        if (isActiveStation && this.doorsOpen) {
          p.walkPhase += dt * 4.2;
          const bob = Math.abs(Math.sin(p.walkPhase)) * 0.08;
          const shift = Math.sin(this.boardingProgress * Math.PI) * 1.35 * p.walkDir;
          p.group.position.x = THREE.MathUtils.clamp(p.baseLocalX + shift, 4.45, 7.6);
          p.group.position.y = VIADUCT_HEIGHT_M + 1.51 + bob;
        } else {
          p.group.position.x = THREE.MathUtils.damp(p.group.position.x, p.baseLocalX, 4.5, dt);
          p.group.position.y = VIADUCT_HEIGHT_M + 1.51;
        }
      }
    }
  }

  private updateCabAndWipers(dt: number): void {
    const showCab = (this.cameraMode === 'cab' || this.cameraMode === 'desk') && this.screen !== 'menu';
    this.cabInteriorGroup.visible = showCab;
    if (this.leadNoseMesh) this.leadNoseMesh.visible = !showCab;
    if (this.leadWindshieldMesh) this.leadWindshieldMesh.visible = !showCab;
    if (this.wiperExtLeft) this.wiperExtLeft.visible = !showCab;
    if (this.wiperExtRight) this.wiperExtRight.visible = !showCab;

    // Show rich passenger coach interior & hide ALL Car 2 outer shell meshes during 'cabin' walkthrough
    const showCabin = this.cameraMode === 'cabin' && this.screen !== 'menu';
    if (this.passengerCoachInteriorGroup) {
      this.passengerCoachInteriorGroup.visible = showCabin;
    }
    for (const ext of this.coachExtMeshes) {
      ext.visible = !showCabin;
    }
    if (this.coachPointLight) {
      this.coachPointLight.intensity = showCabin && this.cabinLightsOn ? 2.1 : 0.0;
    }
    if (this.coachLedMat) {
      this.coachLedMat.emissiveIntensity = this.cabinLightsOn ? 1.25 : 0.12;
    }
    if (showCabin) {
      const sway = THREE.MathUtils.clamp(this.lastAccelMs2 * 0.045, -0.06, 0.06);
      for (const sp of this.coachStandingPassengers) {
        const gentle = Math.sin(this.simTimeSec * 2.1 + sp.phase) * (Math.abs(this.speedMs) > 1 ? 0.025 : 0.006);
        sp.group.rotation.z = sway + gentle;
      }
    }

    // Smooth master controller lever rotation across B4..N..P4
    const effectiveInput = this.eBrakeActive
      ? -1.25
      : this.controlMode === 'pro'
        ? this.notch / 4
        : this.casualThrottle;
    const targetLeverRotX = -effectiveInput * 0.62;
    this.cabLeverPivot.rotation.x = THREE.MathUtils.damp(this.cabLeverPivot.rotation.x, targetLeverRotX, 14, dt);
    this.cabDirLever.rotation.x = this.direction === 'FWD' ? -0.35 : 0.35;
    this.cabEBrakeBtn.position.y = this.eBrakeActive ? 1.04 : 1.08;

    // Interactive 3D switch animations, warning lamps & monsoon windshield overlay
    if (this.cabHeadlightKnob) this.cabHeadlightKnob.rotation.y = this.headlightMode * 0.85;
    if (this.cabWiperKnob) this.cabWiperKnob.rotation.y = this.wipersOn || this.weather === 'monsoon' ? 0.9 : 0;
    if (this.cabDoorBtn) this.cabDoorBtn.position.y = this.doorsOpen ? 1.065 : 1.09;
    if (this.cabHornBtn) this.cabHornBtn.position.y = this.hornActive ? 1.065 : 1.09;
    if (this.cabSandBtn) this.cabSandBtn.position.y = this.sandActive ? 1.065 : 1.09;
    if (this.cabAlarmLampMat) {
      const pulse = this.atpAlarm !== 'none' ? 0.6 + Math.abs(Math.sin(this.simTimeSec * 8)) * 1.4 : 0.05;
      this.cabAlarmLampMat.emissiveIntensity = pulse;
    }
    if (this.cabSlipLampMat) {
      this.cabSlipLampMat.emissiveIntensity =
        this.wheelSlipActive || this.sandActive ? 0.9 + Math.abs(Math.sin(this.simTimeSec * 10)) * 0.9 : 0.05;
    }
    if (this.cabWindshieldRainOverlay) {
      this.cabWindshieldRainOverlay.visible = showCab && this.weather === 'monsoon';
      const mat = this.cabWindshieldRainOverlay.material as THREE.MeshBasicMaterial;
      if (mat.map && this.weather === 'monsoon') {
        mat.map.offset.y = (mat.map.offset.y + dt * 0.38) % 1;
        mat.opacity = this.wipersOn ? 0.42 : 0.78;
      }
    }
    if (this.cabSwitchNoticeTimer > 0) {
      this.cabSwitchNoticeTimer -= dt;
      if (this.cabSwitchNoticeTimer <= 0) this.cabSwitchNotice = null;
    }

    // Dual working windshield wipers (both interior cab view and exterior view!)
    if (this.wipersOn || this.weather === 'monsoon') {
      const speed = this.weather === 'monsoon' ? 3.8 : 2.5;
      this.wiperAngle += dt * speed;
      const sweep = Math.sin(this.wiperAngle) * 0.92;
      this.wiperLeft.rotation.z = sweep;
      this.wiperRight.rotation.z = sweep;
      this.wiperExtLeft.rotation.z = sweep;
      this.wiperExtRight.rotation.z = sweep;
    } else {
      this.wiperLeft.rotation.z = THREE.MathUtils.damp(this.wiperLeft.rotation.z, -0.78, 8, dt);
      this.wiperRight.rotation.z = THREE.MathUtils.damp(this.wiperRight.rotation.z, -0.78, 8, dt);
      this.wiperExtLeft.rotation.z = THREE.MathUtils.damp(this.wiperExtLeft.rotation.z, -0.78, 8, dt);
      this.wiperExtRight.rotation.z = THREE.MathUtils.damp(this.wiperExtRight.rotation.z, -0.78, 8, dt);
    }

    // Live digital cluster canvas inside cab
    if (showCab && this.simTimeSec - this.lastClusterUpdate > 0.14) {
      this.lastClusterUpdate = this.simTimeSec;
      const nextSt = STATIONS[this.getNextStationIndex()] ?? STATIONS[STATIONS.length - 1];
      const equippedTrain = getLiveryById(this.currentSave.equippedLivery);
      this.cabCluster.render(
        this.speedMs * 3.6,
        getSpeedLimitAtZ(this.zMeters, equippedTrain.topSpeedKmh),
        this.notch,
        this.direction,
        this.doorsOpen,
        this.eBrakeActive,
        nextSt.nameEn,
        {
          atpAlarm: this.atpAlarm,
          wheelSlip: this.wheelSlipActive,
          signalAspect: this.signalAspect,
          modeTag: this.isShuntingMode ? 'DEPOT' : this.isExpressMode ? 'EXPRESS' : 'LOCAL',
        }
      );
    }
  }

  private updateSparksAndRain(dt: number): void {
    // Pantograph contact sparks during acceleration or wet monsoon weather
    const pantoZ = this.zMeters - CAR_LENGTH_M * 1.5 - CAR_GAP_M;
    const pcx = getTrackCenterX(pantoZ);
    const pyaw = getTrackYaw(pantoZ);
    const pPosX = pcx + TRACK_GAUGE_OFFSET_X * Math.cos(pyaw);
    const pPosZ = pantoZ - TRACK_GAUGE_OFFSET_X * Math.sin(pyaw);
    this.sparkGroup.position.set(pPosX, VIADUCT_HEIGHT_M + 6.45, pPosZ);

    const speedKmh = Math.abs(this.speedMs * 3.6);
    const triggerChance = this.pantographUp
      ? (this.weather === 'monsoon' ? 0.35 : 0.08) * (this.notch > 0 ? 1.5 : 0.5) * Math.min(1, speedKmh / 25)
      : 0;
    this.rainDropSparkCooldown = Math.max(0, this.rainDropSparkCooldown - dt);
    let activeSparks = 0;

    const attr = this.sparkPoints.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < this.sparkLife.length; i++) {
      if (this.sparkLife[i] <= 0 && Math.random() < triggerChance * dt * 10) {
        this.sparkLife[i] = 0.15 + Math.random() * 0.25;
        attr.setXYZ(i, (Math.random() - 0.5) * 0.35, 0, (Math.random() - 0.5) * 0.35);
        this.sparkVel[i * 3] = (Math.random() - 0.5) * 6;
        this.sparkVel[i * 3 + 1] = 1.2 + Math.random() * 3.5;
        this.sparkVel[i * 3 + 2] = -this.speedMs * 0.4 + (Math.random() - 0.5) * 4;
        if (this.rainDropSparkCooldown <= 0 && this.screen === 'playing') {
          this.audio.playSparkCrack();
          this.rainDropSparkCooldown = 0.4;
        }
      }
      if (this.sparkLife[i] > 0) {
        this.sparkLife[i] -= dt;
        const x = attr.getX(i) + this.sparkVel[i * 3] * dt;
        const y = attr.getY(i) + this.sparkVel[i * 3 + 1] * dt;
        const z = attr.getZ(i) + this.sparkVel[i * 3 + 2] * dt;
        this.sparkVel[i * 3 + 1] -= 9.8 * dt;
        attr.setXYZ(i, x, y, z);
        activeSparks++;
      } else {
        attr.setXYZ(i, 0, -999, 0);
      }
    }
    attr.needsUpdate = true;
    this.sparkLight.intensity = activeSparks > 0 ? Math.min(8, activeSparks * 1.4) : 0;

    // 3D Monsoon raindrops
    const isRain = this.weather === 'monsoon';
    this.rainLines.visible = isRain;
    if (isRain) {
      this.rainLines.position.copy(this.camera.position);
      for (let i = 0; i < this.rainPositions.length; i += 6) {
        this.rainPositions[i + 1] -= 36 * dt;
        this.rainPositions[i + 4] -= 36 * dt;
        this.rainPositions[i + 2] -= (this.speedMs * 0.65 + 4) * dt;
        this.rainPositions[i + 5] -= (this.speedMs * 0.65 + 4) * dt;

        if (this.rainPositions[i + 1] < -16) {
          const rx = (Math.random() - 0.5) * 90;
          const ry = 22 + Math.random() * 14;
          const rz = (Math.random() - 0.5) * 100;
          this.rainPositions[i] = rx;
          this.rainPositions[i + 1] = ry;
          this.rainPositions[i + 2] = rz;
          this.rainPositions[i + 3] = rx - 0.16;
          this.rainPositions[i + 4] = ry - 1.65;
          this.rainPositions[i + 5] = rz - 0.35;
        }
      }
      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    // Headlight volumetric cones & spot light intensity (0=Off, 1=Low, 2=High)
    const hlBoost = 0.75 + (this.currentSave.upgrades.headlights - 1) * 0.25;
    const beamScale = this.headlightMode === 2 ? 1.45 : this.headlightMode === 1 ? 1.0 : 0.0;
    const isDark = this.weather === 'night' || this.weather === 'monsoon' || this.weather === 'sunset';
    const isInsideCab = this.cameraMode === 'cab' || this.cameraMode === 'desk';
    this.headlightCones.forEach((c) => {
      c.visible = this.headlightMode > 0 && (isDark || this.headlightMode === 2) && !isInsideCab;
    });
    this.headlightBeamMat.opacity = (this.weather === 'night' ? 0.1 : 0.055) * hlBoost * beamScale;
    this.headlightSpot.intensity = (isDark ? 36 : 12) * hlBoost * beamScale;
    this.headlightSpot.distance = this.headlightMode === 2 ? 155 : 95;
    this.headlightLensMat.color.setHex(this.headlightMode > 0 ? 0xfff8dc : 0x55585a);

    // Cabin window interior lighting
    const targetWinGlow = this.cabinLightsOn
      ? this.weather === 'night'
        ? 1.35
        : this.weather === 'monsoon'
          ? 0.9
          : this.weather === 'sunset'
            ? 0.65
            : 0.18
      : 0.04;
    this.windowEmissiveMat.emissiveIntensity = targetWinGlow;

    // Speed-sensitive peripheral motion-blur streaks above 62 km/h
    if (this.motionStreaksLines) {
      const showStreaks =
        this.screen === 'playing' &&
        speedKmh > 62 &&
        (this.cameraMode === 'cab' || this.cameraMode === 'desk' || this.cameraMode === 'nose');
      this.motionStreaksLines.visible = showStreaks;
      if (showStreaks) {
        this.motionStreaksLines.position.copy(this.camera.position);
        this.motionStreaksLines.quaternion.copy(this.camera.quaternion);
        const norm = Math.min(1, (speedKmh - 62) / 68);
        this.motionStreaksMat.opacity = norm * 0.22;
      }
    }
  }

  private updateCamera(dt: number): void {
    const leadCarGroup = this.trainCars[0]?.group;
    const coachCarGroup = this.trainCars[1]?.group;
    if (!leadCarGroup) return;
    leadCarGroup.updateMatrixWorld(true);

    // Gentle speed-based FOV cue + User Cab FOV preference
    const speedFrac = Math.min(1, Math.abs(this.speedMs * 3.6) / 100);
    const userCabFov = this.currentSave.settings.cabFov ?? 64;
    const baseFov =
      this.cameraMode === 'cabin'
        ? Math.min(86, userCabFov + 10)
        : this.cameraMode === 'cab' || this.cameraMode === 'desk'
          ? userCabFov
          : Math.max(48, userCabFov - 8);
    const targetFov = baseFov + speedFrac * 4.2;
    const nextFov = THREE.MathUtils.damp(this.camera.fov, targetFov, 4, dt);
    if (Math.abs(nextFov - this.camera.fov) > 0.02) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    if (this.screen === 'menu') {
      if (this.showcaseActive) {
        if (!this.isDraggingCam) {
          this.showcaseYaw += dt * 0.24;
        }
        const r = 19.5 * this.showcaseZoom;
        const elev = THREE.MathUtils.clamp(this.showcasePitch, 0.03, 0.85);
        _vA.set(
          Math.sin(this.showcaseYaw) * Math.cos(elev) * r,
          2.6 + Math.sin(elev) * r,
          -2.5 + Math.cos(this.showcaseYaw) * Math.cos(elev) * r
        );
        _vB.set(0, 2.35, -3.5);
      } else {
        const pan = Math.sin(this.simTimeSec * 0.22) * 14;
        _vA.set(17 + Math.cos(this.simTimeSec * 0.15) * 6, 8.2, 22 + pan * 0.6);
        _vB.set(-1.5, 2.6, -14);
      }
      leadCarGroup.localToWorld(_vA);
      leadCarGroup.localToWorld(_vB);
      this.camera.position.copy(_vA);
      this.camera.lookAt(_vB);
      this.sunLight.position.set(_vB.x + 55, 92, _vB.z + 38);
      this.sunLight.target.position.copy(_vB);
      return;
    }

    // PASSENGER COACH INTERIOR WALKTHROUGH (free 360° look + walk forward/back inside Car 2!)
    if (this.cameraMode === 'cabin' && coachCarGroup) {
      coachCarGroup.updateMatrixWorld(true);
      _vA.set(0.0, 2.58, this.cabinWalkZ);
      const lookDist = 8.0;
      const cosP = Math.cos(this.lookPitch);
      // Default looking backward down the coach (toward passengers) so interior greets you immediately
      const yaw = Math.PI + this.lookYaw;
      _vB.set(
        Math.sin(yaw) * cosP * lookDist,
        2.58 + Math.sin(this.lookPitch) * lookDist,
        this.cabinWalkZ + Math.cos(yaw) * cosP * lookDist
      );
      coachCarGroup.localToWorld(_vA);
      coachCarGroup.localToWorld(_vB);
      this.camera.position.copy(_vA);
      this.camera.lookAt(_vB);
      this.sunLight.position.set(coachCarGroup.position.x + 55, 92, coachCarGroup.position.z + 38);
      this.sunLight.target.position.set(coachCarGroup.position.x, VIADUCT_HEIGHT_M, coachCarGroup.position.z);
      this.lastCameraMode = this.cameraMode;
      return;
    }

    // First-person free-look inside Cab / Control Desk
    if (this.cameraMode === 'cab' || this.cameraMode === 'desk') {
      if (this.cameraMode === 'cab') {
        _vA.set(0.0, 2.98, 8.28);
        const lookDist = 60.0;
        const cosP = Math.cos(this.lookPitch - 0.012);
        _vB.set(
          Math.sin(this.lookYaw) * cosP * lookDist,
          2.98 + Math.sin(this.lookPitch - 0.012) * lookDist,
          8.28 + Math.cos(this.lookYaw) * cosP * lookDist
        );
      } else {
        // Desk view
        _vA.set(0.28, 2.54, 7.62);
        const cosP = Math.cos(this.lookPitch - 0.36);
        _vB.set(
          0.28 + Math.sin(this.lookYaw - 0.1) * cosP * 3.2,
          2.54 + Math.sin(this.lookPitch - 0.36) * 3.2,
          7.62 + Math.cos(this.lookYaw - 0.1) * cosP * 3.2
        );
      }
      leadCarGroup.localToWorld(_vA);
      leadCarGroup.localToWorld(_vB);
      this.camera.position.copy(_vA);
      this.camera.lookAt(_vB);
      this.sunLight.position.set(leadCarGroup.position.x + 55, 92, leadCarGroup.position.z + 38);
      this.sunLight.target.position.set(leadCarGroup.position.x, VIADUCT_HEIGHT_M, leadCarGroup.position.z);
      this.lastCameraMode = this.cameraMode;
      return;
    }

    // Exterior camera presets with FULL 360° interactive touch/mouse orbit + pinch/wheel zoom!
    let baseRadius = 26.5;
    let baseYaw = 0.43;
    let baseElev = 0.24;
    let targetZ = 0.0;
    let targetY = 2.6;

    if (this.cameraMode === 'chase') {
      baseRadius = 26.0;
      baseYaw = Math.PI + 0.42; // 3/4 rear
      baseElev = 0.24;
      targetZ = 4.0;
    } else if (this.cameraMode === 'drone') {
      baseRadius = 46.0;
      baseYaw = Math.PI + 0.96;
      baseElev = 0.56;
      targetZ = -10.0;
    } else if (this.cameraMode === 'nose') {
      baseRadius = 3.2;
      baseYaw = 0.0;
      baseElev = 0.02;
      targetZ = 10.5;
      targetY = 1.25;
      if (Math.abs(this.lookYaw) < 0.02 && Math.abs(this.lookPitch) < 0.02) {
        _vA.set(0.0, 1.18, 11.4);
        _vB.set(0.0, 1.25, 95.0);
        leadCarGroup.localToWorld(_vA);
        leadCarGroup.localToWorld(_vB);
        this.camera.position.copy(_vA);
        this.camera.lookAt(_vB);
        this.lastCameraMode = this.cameraMode;
        return;
      }
    } else {
      // Platform side angle watching train glide past PSDs & AFC smart card gates
      baseRadius = 18.0;
      baseYaw = 0.34;
      baseElev = 0.14;
      targetZ = 8.0;
    }

    const r = baseRadius * this.orbitZoom;
    const yaw = baseYaw + this.lookYaw;
    const elev = THREE.MathUtils.clamp(baseElev + this.lookPitch, -0.18, 1.32);

    _targetCamPos.set(
      Math.sin(yaw) * Math.cos(elev) * r,
      targetY + Math.sin(elev) * r,
      targetZ + Math.cos(yaw) * Math.cos(elev) * r
    );
    _targetLookAt.set(0.0, targetY, targetZ);

    if (this.lastCameraMode !== this.cameraMode || this.isDraggingCam) {
      this.smoothCamOffset.copy(_targetCamPos);
      this.smoothLookOffset.copy(_targetLookAt);
    } else {
      this.smoothCamOffset.x = THREE.MathUtils.damp(this.smoothCamOffset.x, _targetCamPos.x, 9, dt);
      this.smoothCamOffset.y = THREE.MathUtils.damp(this.smoothCamOffset.y, _targetCamPos.y, 9, dt);
      this.smoothCamOffset.z = THREE.MathUtils.damp(this.smoothCamOffset.z, _targetCamPos.z, 9, dt);
      this.smoothLookOffset.x = THREE.MathUtils.damp(this.smoothLookOffset.x, _targetLookAt.x, 9, dt);
      this.smoothLookOffset.y = THREE.MathUtils.damp(this.smoothLookOffset.y, _targetLookAt.y, 9, dt);
      this.smoothLookOffset.z = THREE.MathUtils.damp(this.smoothLookOffset.z, _targetLookAt.z, 9, dt);
    }
    this.lastCameraMode = this.cameraMode;

    _vA.copy(this.smoothCamOffset);
    _vB.copy(this.smoothLookOffset);
    leadCarGroup.localToWorld(_vA);
    leadCarGroup.localToWorld(_vB);

    this.camera.position.copy(_vA);
    this.camera.lookAt(_vB);

    // Keep directional shadow frustum pinned smoothly around train
    this.sunLight.position.set(leadCarGroup.position.x + 55, 92, leadCarGroup.position.z + 38);
    this.sunLight.target.position.set(leadCarGroup.position.x, VIADUCT_HEIGHT_M, leadCarGroup.position.z);
  }

  private stepPhysics(dt: number): void {
    if (this.screen !== 'playing') {
      this.audio.update(0, 0, false, this.weather === 'monsoon', this.cameraMode === 'cab', false, 0);
      return;
    }

    this.runElapsedSec += dt;
    if (this.errorBannerTimer > 0) {
      this.errorBannerTimer -= dt;
      if (this.errorBannerTimer <= 0) this.errorBanner = null;
    }

    // Track Sand valve timer
    if (this.sandActive) {
      this.sandTimer -= dt;
      this.sandRemaining = Math.max(0, this.sandRemaining - dt * 13);
      if (this.sandTimer <= 0 || this.sandRemaining <= 0) {
        this.sandActive = false;
        this.sandTimer = 0;
      }
    }

    // Welcome / Depot Ready announcement at mission start
    if (!this.announcedWelcome && this.runElapsedSec > 0.6) {
      this.announcedWelcome = true;
      if (this.isShuntingMode && this.zMeters < -40) {
        this.audio.announceDepotReady();
      } else {
        this.audio.announceWelcome(STATIONS[this.endStationIndex] ?? STATIONS[STATIONS.length - 1]);
      }
    }

    const equippedTrain = getLiveryById(this.currentSave.equippedLivery);
    const trainMaxKmh = equippedTrain.topSpeedKmh;

    // ATO (Automatic Train Operation / CBTC Autopilot + Signal Hold compliance) smooth driving controller
    if (this.atoEnabled && !this.eBrakeActive) {
      const nextIdx = this.getNextStationIndex();
      const targetSt = STATIONS[nextIdx] ?? STATIONS[STATIONS.length - 1];
      const distRemaining = targetSt.distanceM - this.zMeters;
      const limitKmhNow = getSpeedLimitAtZ(this.zMeters, trainMaxKmh);

      if (this.doorsOpen) {
        this.notch = 0;
        this.casualThrottle = 0;
        if (this.boardingProgress >= 1) {
          this.atoDwellTimer += dt;
          if (this.atoDwellTimer > 1.0) {
            this.atoDwellTimer = 0;
            this.toggleDoors();
          }
        }
      } else if (distRemaining <= 1.2 && Math.abs(this.speedMs) < 0.8) {
        this.speedMs = 0;
        this.notch = 0;
        this.casualThrottle = 0;
        if (!this.servedStations.has(nextIdx)) {
          this.toggleDoors();
        }
      } else {
        const redStopDist =
          this.signalAspect === 'red' && this.signalDistanceM !== null
            ? Math.max(0, this.signalDistanceM - 16)
            : Infinity;
        const effectiveStopDist = Math.min(Math.max(0, distRemaining - 0.1), redStopDist);
        const targetStopMs = Math.sqrt(Math.max(0, 2 * 1.18 * effectiveStopDist));
        const maxCruiseMs = (limitKmhNow - 3) / 3.6;
        const desiredMs = Math.min(maxCruiseMs, targetStopMs);
        const errMs = desiredMs - this.speedMs;

        if (errMs > 3.5) {
          this.notch = 4;
          this.casualThrottle = 1.0;
        } else if (errMs > 1.8) {
          this.notch = 2;
          this.casualThrottle = 0.55;
        } else if (errMs > 0.35) {
          this.notch = 1;
          this.casualThrottle = 0.25;
        } else if (errMs > -0.45) {
          this.notch = 0;
          this.casualThrottle = 0;
        } else if (errMs > -1.8) {
          this.notch = -1;
          this.casualThrottle = -0.35;
        } else if (errMs > -3.5) {
          this.notch = -2;
          this.casualThrottle = -0.65;
        } else {
          this.notch = -3;
          this.casualThrottle = -0.9;
        }
      }
    }

    const baseWetGrip = WEATHER_META[this.weather].wetGrip;
    const wetGrip = this.sandActive ? Math.max(baseWetGrip, 0.98) : baseWetGrip;
    const loadFactor = this.getPassengerLoadFactor();
    const trainAccelBoost = 0.85 + (equippedTrain.accelRating / 100) * 0.4;
    const trainBrakeBoost = 0.88 + (equippedTrain.brakeRating / 100) * 0.45;
    const accelScale = ((1 + (this.currentSave.upgrades.acceleration - 1) * 0.12) * trainAccelBoost) / Math.pow(loadFactor, 0.5);
    const brakeScale = ((1 + (this.currentSave.upgrades.braking - 1) * 0.14) * trainBrakeBoost) / Math.pow(loadFactor, 0.55);

    const rawInput = this.controlMode === 'pro' ? this.notch / 4 : this.casualThrottle;

    // Monsoon Wet-Rail Wheel Slip Simulation (mitigated by Track Sand, Slip Assist setting, or easing power)
    const isWet = this.weather === 'monsoon' || this.weatherCondition === 'rain';
    const slipAssist = this.currentSave.settings.slipAssist ?? true;
    const slipTriggerRate = slipAssist ? 0.22 : 0.48;
    if (isWet && !this.sandActive && !this.doorsOpen && !this.eBrakeActive && rawInput > 0.62 && Math.abs(this.speedMs) > 1.8 && Math.abs(this.speedMs) < 22) {
      if (!this.wheelSlipActive && Math.random() < dt * slipTriggerRate) {
        this.wheelSlipActive = true;
        this.showWarning('WHEEL SLIP! Press SAND or ease throttle notch');
        this.audio.playAtpAlarm(false);
      }
    } else if (this.sandActive || rawInput <= 0.35 || !isWet || Math.abs(this.speedMs) < 0.5) {
      this.wheelSlipActive = false;
    }

    const slipGripFactor = this.wheelSlipActive ? (slipAssist ? 0.68 : 0.42) : 1.0;

    // Optional ATP Auto-Protect braking intervention on severe overspeed / red signal approach
    const limitKmhPre = getSpeedLimitAtZ(this.zMeters, trainMaxKmh);
    const speedKmhPre = Math.abs(this.speedMs * 3.6);
    let atpOverrideBrake = 0;
    if (this.currentSave.settings.atpAutoProtect) {
      if (this.signalAspect === 'red' && this.signalDistanceM !== null && this.signalDistanceM < 50 && speedKmhPre > 16) {
        atpOverrideBrake = 0.85;
      } else if (speedKmhPre > limitKmhPre + 6) {
        atpOverrideBrake = 0.55;
      }
    }

    let accelMs2 = 0;
    let targetBrakeBar = 0;
    const dirSign = this.direction === 'FWD' ? 1 : -1;

    if (this.eBrakeActive) {
      // High-power instant Emergency Brake (stops from 90 km/h in ~85m)
      const decel = 3.85 * brakeScale * wetGrip;
      targetBrakeBar = 5.0;
      if (Math.abs(this.speedMs) > 0.05) {
        accelMs2 = -Math.sign(this.speedMs) * decel;
      } else {
        this.speedMs = 0;
      }
      if (!this.announcedEBrake && Math.abs(this.speedMs) > 1.5) {
        this.announcedEBrake = true;
        this.audio.announceEBrake();
      }
    } else if (atpOverrideBrake > 0 && Math.abs(this.speedMs) > 0.2) {
      this.announcedEBrake = false;
      targetBrakeBar = 2.4 + atpOverrideBrake * 1.4;
      accelMs2 = -Math.sign(this.speedMs) * (atpOverrideBrake * 2.25 * brakeScale * wetGrip);
      if (this.errorBannerTimer <= 0) {
        this.showWarning('ATP AUTO-PROTECT: Speed Controlled');
      }
    } else if (this.doorsOpen) {
      this.announcedEBrake = false;
      targetBrakeBar = 1.8;
      this.speedMs = 0;
      if (rawInput > 0.05 && this.errorBannerTimer <= 0) {
        this.showWarning('Close doors before accelerating');
      }
    } else if (rawInput > 0) {
      this.announcedEBrake = false;
      targetBrakeBar = 0;
      if (!this.pantographUp) {
        accelMs2 = 0;
        if (this.errorBannerTimer <= 0) {
          this.showWarning('Pantograph DOWN — Raise PANTO for 1500V DC traction');
        }
      } else {
        accelMs2 = rawInput * 1.24 * accelScale * wetGrip * slipGripFactor * dirSign;
        this.energyUsedKwh += Math.abs(accelMs2 * this.speedMs) * 0.0085 * dt;
      }
    } else if (rawInput < 0) {
      // Progressive electro-pneumatic Hard Service Braking (B1..B4)
      this.announcedEBrake = false;
      const brakeFrac = Math.abs(rawInput);
      targetBrakeBar = 0.8 + brakeFrac * 3.4;
      const decel = (Math.pow(brakeFrac, 1.12) * 2.85 + 0.14) * brakeScale * wetGrip;
      if (Math.abs(this.speedMs) > 0.04) {
        accelMs2 = -Math.sign(this.speedMs) * decel;
        if (this.pantographUp && Math.abs(this.speedMs) > 2.2) {
          this.energyRegenKwh += Math.abs(accelMs2 * this.speedMs) * 0.0052 * dt;
        }
      } else {
        this.speedMs = 0;
      }
    } else if (this.controlMode === 'casual' && Math.abs(this.speedMs) > 0.2) {
      this.announcedEBrake = false;
      accelMs2 = -Math.sign(this.speedMs) * 0.08;
    }

    this.brakeCylinderBar = THREE.MathUtils.damp(this.brakeCylinderBar, targetBrakeBar, 9, dt);

    // Track passenger ride comfort based on smooth acceleration/braking jerk
    const jerk = Math.abs(accelMs2 - this.lastAccelMs2);
    if (jerk > 2.4 && Math.abs(this.speedMs) > 2) {
      this.comfortScore = Math.max(40, this.comfortScore - jerk * 1.15);
    } else {
      this.comfortScore = Math.min(100, this.comfortScore + dt * 0.45);
    }
    this.lastAccelMs2 = accelMs2;

    // Aerodynamic + rolling resistance
    const drag = this.speedMs * Math.abs(this.speedMs) * 0.00045 + Math.sign(this.speedMs) * 0.022;
    if (Math.abs(this.speedMs) > 0.01 || Math.abs(accelMs2) > 0) {
      this.speedMs += (accelMs2 - (Math.abs(this.speedMs) > 0.05 ? drag : 0)) * dt;
    }
    if (Math.abs(this.speedMs) < 0.04 && rawInput <= 0) {
      this.speedMs = 0;
    }
    this.speedMs = THREE.MathUtils.clamp(this.speedMs, -9.5, trainMaxKmh / 3.6 + 1.2);

    // Precision Stop Assist Telemetry (real stopping distance, ETA, and recommended notch)
    const absV = Math.abs(this.speedMs);
    const serviceB4Decel = Math.max(1.2, 2.55 * brakeScale * wetGrip);
    this.stoppingDistanceM = (absV * absV) / (2 * serviceB4Decel);
    const nextIdxTelemetry = this.getNextStationIndex();
    const targetStTelemetry = STATIONS[nextIdxTelemetry] ?? STATIONS[STATIONS.length - 1];
    const distToStopTelemetry = Math.max(0, targetStTelemetry.distanceM - this.zMeters);
    this.etaSeconds = absV > 0.4 ? Math.round(distToStopTelemetry / absV) : 0;

    if (this.doorsOpen || (distToStopTelemetry < 1.2 && absV < 0.6)) {
      this.recommendedNotch = 0;
    } else if (distToStopTelemetry < Math.max(22, this.stoppingDistanceM * 1.18)) {
      const ratio = this.stoppingDistanceM / Math.max(1, distToStopTelemetry);
      this.recommendedNotch = ratio > 1.1 ? -4 : ratio > 0.88 ? -3 : ratio > 0.65 ? -2 : -1;
    } else if (absV * 3.6 > limitKmhPre - 2) {
      this.recommendedNotch = absV * 3.6 > limitKmhPre + 3 ? -2 : 0;
    } else if (distToStopTelemetry > 120 && absV * 3.6 < limitKmhPre - 15) {
      this.recommendedNotch = 4;
    } else {
      this.recommendedNotch = 0;
    }

    const prevZ = this.zMeters;
    const minClampZ = this.isShuntingMode ? DEPOT_START_Z_M - 15 : 0;
    this.zMeters = THREE.MathUtils.clamp(this.zMeters + this.speedMs * dt, minClampZ, TOTAL_LINE_LENGTH_M + 20);
    const stepM = Math.abs(this.zMeters - prevZ);
    this.distanceAccumM += stepM;
    if (this.distanceAccumM >= 250) {
      const deltaKm = this.distanceAccumM / 1000;
      this.distanceAccumM = 0;
      this.callbacks.onDistanceTick(deltaKm, this.weather === 'monsoon');
    }

    // Depot yard turnout clearance milestone
    if (this.isShuntingMode && !this.depotCleared && this.zMeters >= -10) {
      this.depotCleared = true;
      this.sessionTaka += 450;
      this.audio.playTaskCompleteChime();
      this.showWarning('Depot Turnout Cleared (+৳450) — Welcome to MRT Line-6');
      this.audio.announceWelcome(STATIONS[this.endStationIndex] ?? STATIONS[STATIONS.length - 1]);
    }

    // Door animation & passenger boarding cycle (only on scheduled stopping stations)
    const targetDoor = this.doorsOpen ? 1 : 0;
    this.doorProgress = THREE.MathUtils.damp(this.doorProgress, targetDoor, 6.2, dt);
    if (this.doorsOpen) {
      const nearIdx = this.getNearestStationIndex(this.zMeters);
      if (nearIdx >= 0 && Math.abs(this.zMeters - STATIONS[nearIdx].distanceM) < 28) {
        const flowSpeedBoost =
          1 + (this.currentSave.tycoon.afcGateLevel - 1) * 0.12 + (this.currentSave.tycoon.escalatorLevel - 1) * 0.1;
        this.boardingProgress = Math.min(1, this.boardingProgress + (dt / 4.2) * flowSpeedBoost);

        this.cardTapSoundCooldown = Math.max(0, this.cardTapSoundCooldown - dt);
        if (this.boardingProgress < 0.96 && this.cardTapSoundCooldown <= 0) {
          this.audio.playCardTapBeep(Math.random() < 0.72);
          this.cardTapSoundCooldown = Math.max(0.32, 0.78 / flowSpeedBoost) + Math.random() * 0.25;
        }

        if (this.boardingProgress >= 1 && !this.servedStations.has(nearIdx)) {
          this.evaluateAndServeStation(nearIdx);
        }
      }
    } else {
      this.boardingProgress = 0;
    }

    // Track overspeed penalty & live ATP alarm state
    const speedKmh = Math.abs(this.speedMs * 3.6);
    const limitKmh = getSpeedLimitAtZ(this.zMeters, trainMaxKmh);
    const isOver = speedKmh > limitKmh + 2;
    if (isOver) {
      this.overspeedSeconds += dt;
    }

    if (this.eBrakeActive) {
      this.atpAlarm = 'ebrake';
    } else if (this.signalAspect === 'red' && this.signalDistanceM !== null && this.signalDistanceM < 110 && speedKmh > 22) {
      this.atpAlarm = 'red_signal';
    } else if (isOver) {
      this.atpAlarm = 'overspeed';
    } else if (this.wheelSlipActive) {
      this.atpAlarm = 'wheel_slip';
    } else {
      this.atpAlarm = 'none';
    }

    this.atpBeepCooldown = Math.max(0, this.atpBeepCooldown - dt);
    if ((this.atpAlarm === 'overspeed' || this.atpAlarm === 'red_signal') && this.atpBeepCooldown <= 0) {
      this.audio.playAtpAlarm(this.atpAlarm === 'red_signal');
      this.atpBeepCooldown = 1.25;
    }

    // Express Skip-Stop pass-by reward & announcement
    if (this.isExpressMode && speedKmh > 38) {
      const nearIdx = this.getNearestStationIndex(this.zMeters);
      const st = STATIONS[nearIdx];
      if (
        st &&
        nearIdx > this.startStationIndex &&
        nearIdx < this.endStationIndex &&
        !this.stoppingStations.has(nearIdx) &&
        !this.passedSkippedStations.has(nearIdx) &&
        Math.abs(this.zMeters - st.distanceM) < 22
      ) {
        this.passedSkippedStations.add(nearIdx);
        this.sessionTaka += 220;
        const nextStopSt = STATIONS[this.getNextStationIndex()] ?? st;
        this.audio.announceExpressSkip(st, nextStopSt);
        this.showWarning(`Express Non-Stop Bypass: ${st.nameEn} (+৳220)`);
      }
    }

    // Realistic Sequential Bilingual Bangla + English Station Announcements
    const nextIdx = this.getNextStationIndex();
    const nextSt = STATIONS[nextIdx];
    if (nextSt && this.zMeters >= -30) {
      const dist = nextSt.distanceM - this.zMeters;
      const isTerminus = nextIdx === this.endStationIndex;
      if (dist > 450 && dist < 950 && this.announcedNextIdx !== nextIdx && speedKmh > 12) {
        this.announcedNextIdx = nextIdx;
        this.audio.announceStation(nextSt, false, false);
      } else if (dist > 45 && dist < 210 && this.announcedApproachIdx !== nextIdx) {
        this.announcedApproachIdx = nextIdx;
        this.audio.announceStation(nextSt, true, isTerminus);
      }
    }

    // Track live in-drive driver mini-missions/tasks
    if (this.taskToastTimer > 0) {
      this.taskToastTimer -= dt;
      if (this.taskToastTimer <= 0) this.taskToast = null;
    }
    this.updateTaskProgress('smooth_start', Math.min(45, Math.round(speedKmh)));
    if (speedKmh > 10 && speedKmh <= limitKmh + 1) {
      this.safeSpeedTimer += dt;
      this.updateTaskProgress('safe_speed', Math.min(25, Math.floor(this.safeSpeedTimer)));
    }

    const curveFactor = Math.min(1, Math.abs(getTrackSlopeDXDZ(this.zMeters)) * 12);

    // Update procedural audio engine
    this.audio.update(
      speedKmh,
      rawInput,
      this.eBrakeActive,
      this.weather === 'monsoon',
      this.cameraMode === 'cab' || this.cameraMode === 'desk' || this.cameraMode === 'cabin',
      true,
      curveFactor
    );
  }

  private initDriverTasks(): void {
    this.safeSpeedTimer = 0;
    this.taskToast = null;
    this.taskToastTimer = 0;
    this.driverTasks = [
      { id: 'smooth_start', title: 'Reach 45 km/h smoothly', titleBn: '৪৫ কিমি/ঘণ্টা গতি', rewardTaka: 200, progress: 0, target: 45, completed: false },
      { id: 'safe_speed', title: 'Stay under limit for 25s', titleBn: 'নিরাপদ গতি ২৫ সেকেন্ড', rewardTaka: 300, progress: 0, target: 25, completed: false },
      { id: 'horn_alert', title: 'Sound MRT Horn once', titleBn: 'হর্ন বাজান', rewardTaka: 150, progress: 0, target: 1, completed: false },
      { id: 'pa_announce', title: 'Play Passenger PA', titleBn: 'ঘোষণা দিন', rewardTaka: 180, progress: 0, target: 1, completed: false },
      { id: 'passenger_check', title: 'Inspect Passenger Cabin', titleBn: 'যাত্রীদের কামরা দেখুন', rewardTaka: 250, progress: 0, target: 1, completed: false },
      { id: 'precision_stop', title: 'Stop within ±1.5m of PSD', titleBn: 'নিখুঁত স্টপ (±১.৫ মি.)', rewardTaka: 500, progress: 0, target: 1, completed: false },
    ];
  }

  private updateTaskProgress(id: string, value: number): void {
    const task = this.driverTasks.find((t) => t.id === id);
    if (!task || task.completed) return;
    task.progress = Math.max(task.progress, Math.min(task.target, value));
    if (task.progress >= task.target) {
      task.completed = true;
      this.sessionTaka += task.rewardTaka;
      this.taskToast = { title: task.title, rewardTaka: task.rewardTaka };
      this.taskToastTimer = 3.2;
      this.audio.playTaskCompleteChime();
      this.pushHudSnapshot(true);
    }
  }

  private evaluateAndServeStation(stationIndex: number): void {
    const st = STATIONS[stationIndex];
    const signedErr = this.zMeters - st.distanceM;
    const absErr = Math.abs(signedErr);

    let grade: StopEvaluation['grade'] = 'OK';
    let bonusTaka = 120;
    if (absErr <= 0.5) {
      grade = 'PERFECT';
      bonusTaka = 500;
      this.perfectStops++;
    } else if (absErr <= 2.5) {
      grade = 'GOOD';
      bonusTaka = 280;
    } else if (absErr <= 6.0) {
      grade = 'OK';
      bonusTaka = 160;
    } else {
      grade = 'MISSED';
      bonusTaka = 60;
    }

    if (absErr <= 1.5) {
      this.updateTaskProgress('precision_stop', 1);
    }

    const totalStops = Math.max(1, this.endStationIndex - this.startStationIndex);
    const doneStops = stationIndex - this.startStationIndex;
    const expectedSec = (doneStops / totalStops) * this.scheduledArrivalSec;
    const onTimeDeltaSec = Math.round(this.runElapsedSec - expectedSec);

    if (Math.abs(onTimeDeltaSec) <= 20) {
      bonusTaka += 100;
    }

    // Authentic Dhaka MRT Line-6 Smart Card (MRT Pass / Rapid Pass vs Single Journey Ticket) economy
    const tycoon = this.currentSave.tycoon;
    const fareMeta = FARE_POLICY_META[tycoon.farePolicy];
    const isHub = stationIndex === 5 || stationIndex === 8 || stationIndex === 10 || stationIndex === 15;
    const satBoost = 0.78 + (tycoon.stationSatisfaction / 100) * 0.42;
    const demandScale = fareMeta.demandFactor * satBoost * (1 + (tycoon.escalatorLevel - 1) * 0.08);

    const alighting =
      stationIndex >= this.endStationIndex
        ? this.passengersOnboard
        : Math.min(this.passengersOnboard, Math.round((32 + (isHub ? 68 : 22)) * (0.9 + Math.random() * 0.2)));
    const boarding =
      stationIndex >= this.endStationIndex
        ? 0
        : Math.min(240, Math.round((44 + (isHub ? 86 : 32)) * demandScale));

    this.passengersOnboard = Math.max(0, Math.min(720, this.passengersOnboard - alighting + boarding));
    this.totalPassengersCarried += boarding;

    // Rapid Pass / MRT Pass adoption grows as AFC Smart Card Gates are upgraded (66% -> 90%)
    const totalGateTaps = boarding + alighting;
    const rapidPassRatio = Math.min(0.9, 0.66 + (tycoon.afcGateLevel - 1) * 0.06);
    const rapidPassCount = Math.round(totalGateTaps * rapidPassRatio);
    const sjtCount = Math.max(0, totalGateTaps - rapidPassCount);

    // Distance-based fare deduction on exit taps (with realistic 10% Rapid Pass discount)
    const tripStartIdx = Math.max(0, Math.min(this.startStationIndex, stationIndex - 1));
    const avgRapidFare = calculateMrtFareTaka(tripStartIdx, stationIndex, tycoon.farePolicy, true);
    const avgSjtFare = calculateMrtFareTaka(tripStartIdx, stationIndex, tycoon.farePolicy, false);
    const exitedRapid = Math.round(alighting * rapidPassRatio);
    const exitedSjt = Math.max(0, alighting - exitedRapid);
    const fareRevenueTaka = Math.round(exitedRapid * avgRapidFare + exitedSjt * avgSjtFare * 0.35 + boarding * avgRapidFare * 0.12);

    // Tycoon Retail Kiosks & Digital Ad Screens ancillary income per station stop
    const retailIncome = (tycoon.retailShopLevel - 1) * (isHub ? 240 : 140) + (isHub ? 120 : 60);
    const adIncome = (tycoon.adScreenLevel - 1) * (isHub ? 210 : 120) + 45;
    const ancillaryTaka = Math.round((retailIncome + adIncome) * (0.85 + Math.random() * 0.3));

    // Traction electricity & station maintenance operating cost per segment
    const operatingCostTaka = Math.round((isHub ? 190 : 135) + this.passengersOnboard * 0.18);

    const netStopTaka = Math.max(0, bonusTaka + fareRevenueTaka + ancillaryTaka - operatingCostTaka);

    this.sessionFareTaka += fareRevenueTaka;
    this.sessionAncillaryTaka += ancillaryTaka;
    this.sessionOperatingCostTaka += operatingCostTaka;
    this.sessionRapidPassCount += rapidPassCount;
    this.sessionSjtCount += sjtCount;
    this.sessionTaka += netStopTaka;

    this.lastCardTapEvent = {
      stationNameEn: st.nameEn,
      stationNameBn: st.nameBn,
      rapidPassCount,
      sjtCount,
      exitedCount: alighting,
      avgFareTaka: Math.round((avgRapidFare + avgSjtFare) / 2),
      fareRevenueTaka,
      ancillaryTaka,
      operatingCostTaka,
    };

    this.servedStations.add(stationIndex);
    this.stopErrors.push(absErr);
    const evalResult: StopEvaluation = {
      stationNameEn: st.nameEn,
      stationNameBn: st.nameBn,
      errorM: absErr,
      signedErrorM: signedErr,
      grade,
      bonusTaka: netStopTaka,
      onTimeDeltaSec,
    };
    this.lastStopEval = evalResult;
    this.callbacks.onStopEvaluated(evalResult, stationIndex);

    // Check if mission / route end station reached!
    if (stationIndex >= this.endStationIndex) {
      window.setTimeout(() => {
        if (!this.disposed && this.screen === 'playing') {
          this.completeRun();
        }
      }, 950);
    }
  }

  private completeRun(): void {
    this.screen = 'results';
    this.atoEnabled = false;
    this.audio.setHorn(false);
    const avgErr =
      this.stopErrors.length > 0
        ? this.stopErrors.reduce((a, b) => a + b, 0) / this.stopErrors.length
        : 0;
    const totalToServe = Math.max(1, this.endStationIndex - this.startStationIndex);
    const distKm = Math.abs(STATIONS[this.endStationIndex].distanceM - STATIONS[this.startStationIndex].distanceM) / 1000;
    const delta = Math.round(this.runElapsedSec - this.scheduledArrivalSec);

    const missionBonus = this.activeMission ? this.activeMission.rewardTaka : Math.round(distKm * 220);
    const punctualityBonus = delta <= 15 ? 400 : delta <= 45 ? 150 : 0;
    const safetyBonus = this.overspeedSeconds < 2 ? 300 : 0;
    const comfortBonus = this.comfortScore >= 90 ? 250 : this.comfortScore >= 75 ? 100 : 0;
    const totalTaka = this.sessionTaka + missionBonus + punctualityBonus + safetyBonus + comfortBonus;
    const earnedXp = (this.activeMission ? this.activeMission.xpReward : Math.round(distKm * 45)) + this.perfectStops * 45;

    let rating: RunResultSummary['rating'] = 'B';
    if (avgErr <= 1.2 && this.overspeedSeconds < 3 && delta <= 25) rating = 'S';
    else if (avgErr <= 3.0 && this.overspeedSeconds < 8) rating = 'A';
    else if (avgErr > 8) rating = 'C';

    const summary: RunResultSummary = {
      missionTitleEn: this.activeMission ? this.activeMission.titleEn : 'Free Drive MRT Line-6',
      missionTitleBn: this.activeMission ? this.activeMission.titleBn : 'ফ্রি ড্রাইভ',
      isFreeDrive: !this.activeMission,
      stationsServed: this.servedStations.size,
      totalStationsToServe: totalToServe,
      distanceKm: distKm,
      elapsedSec: Math.round(this.runElapsedSec),
      scheduleDeltaSec: delta,
      avgStopErrorM: avgErr,
      perfectStops: this.perfectStops,
      overspeedSeconds: Math.round(this.overspeedSeconds),
      comfortPercent: Math.round(this.comfortScore),
      passengersCarried: this.totalPassengersCarried,
      rapidPassUsed: this.sessionRapidPassCount,
      sjtUsed: this.sessionSjtCount,
      fareRevenueTaka: this.sessionFareTaka,
      ancillaryRevenueTaka: this.sessionAncillaryTaka,
      operatingCostTaka: this.sessionOperatingCostTaka,
      earnedTaka: totalTaka,
      earnedXp,
      rating,
      bonusBreakdown: [
        { label: this.activeMission ? 'Mission Completion' : 'Route Contract Pay', amount: missionBonus },
        { label: 'Smart Card Fare Revenue', amount: this.sessionFareTaka },
        { label: 'Retail & Digital Ad Income', amount: this.sessionAncillaryTaka },
        { label: 'Punctuality & Comfort Bonus', amount: punctualityBonus + comfortBonus },
        { label: 'ATP Safety Bonus', amount: safetyBonus },
        { label: 'Traction & Maintenance Cost', amount: -this.sessionOperatingCostTaka },
      ],
    };

    this.callbacks.onRunFinished(summary, this.activeMission ? this.activeMission.id : null);
    this.pushHudSnapshot(true);
  }

  private getPassengerLoadFactor(): number {
    return THREE.MathUtils.clamp(0.85 + (this.passengersOnboard / 720) * 0.5, 0.85, 1.35);
  }

  private tick = (): void => {
    if (this.disposed || this.contextLost) return;

    const now = performance.now();
    const fpsLimit = this.currentSave.settings.fpsLimit ?? 60;
    if (fpsLimit === 30 && now - this.lastRenderMs < 31.5) {
      this.scheduleNextFrame();
      return;
    }
    this.lastRenderMs = now;

    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.simTimeSec += dt;

    // Rolling FPS sampler for Auto Phone Quality Scaler
    this.fpsSampleTime += Math.max(0.001, rawDt);
    this.fpsSampleFrames++;
    if (this.qualityCooldownSec > 0) this.qualityCooldownSec -= dt;
    if (this.fpsSampleTime >= 2.0) {
      this.fpsEstimate = Math.max(10, Math.min(120, Math.round(this.fpsSampleFrames / this.fpsSampleTime)));
      this.fpsSampleTime = 0;
      this.fpsSampleFrames = 0;
      if (this.currentSave.settings.graphicsQuality === 'auto' && !this.isSoftwareGl && this.qualityCooldownSec <= 0) {
        if (this.fpsEstimate < 28 && this.activeQualityTier === 'ultra') {
          this.applyQualityTier('high');
          this.qualityCooldownSec = 8;
        } else if (this.fpsEstimate < 24 && this.activeQualityTier === 'high') {
          this.applyQualityTier('balanced');
          this.qualityCooldownSec = 8;
        } else if (this.fpsEstimate >= 55 && this.activeQualityTier === 'balanced') {
          this.applyQualityTier('high');
          this.qualityCooldownSec = 10;
        } else if (this.fpsEstimate >= 56 && this.activeQualityTier === 'high') {
          this.applyQualityTier('ultra');
          this.qualityCooldownSec = 12;
        }
      }
    }

    this.stepPhysics(dt);
    this.updateCorridorGeometry(this.zMeters);
    this.updateTraffic(dt);
    this.updateTrainTransform(dt);
    this.updateOncomingAndSignals(dt);
    this.updateStationsAndPassengers(dt);
    this.updateCabAndWipers(dt);
    this.updateSparksAndRain(dt);
    this.updateCamera(dt);

    const useAaBloom = (this.currentSave.settings.antiAliasing ?? true) && this.activeQualityTier !== 'balanced';
    if (this.composer && useAaBloom && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // Push throttled HUD snapshot to React (~15 Hz so React never bottlenecks 60fps loop)
    if (now - this.lastHudPush > 66) {
      this.lastHudPush = now;
      this.pushHudSnapshot(false);
    }

    this.scheduleNextFrame();
  };

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private pushHudSnapshot(force: boolean): void {
    if (!force && this.disposed) return;
    const nextIdx = this.getNextStationIndex();
    const nearIdx = this.getNearestStationIndex(this.zMeters);
    const nextSt = STATIONS[nextIdx] ?? STATIONS[STATIONS.length - 1];
    const distToNext = nextSt.distanceM - this.zMeters;
    const inStationZone = Math.abs(this.zMeters - STATIONS[nearIdx].distanceM) <= 18;
    const stopErrorM = inStationZone ? this.zMeters - STATIONS[nearIdx].distanceM : null;

    const totalMins = this.clockBaseMinutes + this.runElapsedSec / 60;
    const hh = String(Math.floor(totalMins / 60) % 24).padStart(2, '0');
    const mm = String(Math.floor(totalMins % 60)).padStart(2, '0');
    const ss = String(Math.floor((totalMins * 60) % 60)).padStart(2, '0');

    const totalStops = Math.max(1, this.endStationIndex - this.startStationIndex);
    const progressFrac = THREE.MathUtils.clamp(
      (this.zMeters - STATIONS[this.startStationIndex].distanceM) /
        Math.max(1, STATIONS[this.endStationIndex].distanceM - STATIONS[this.startStationIndex].distanceM),
      0,
      1
    );
    const scheduleDeltaSec = Math.round(this.runElapsedSec - progressFrac * this.scheduledArrivalSec);

    const equippedTrain = getLiveryById(this.currentSave.equippedLivery);
    const activeLimitKmh = getSpeedLimitAtZ(this.zMeters, equippedTrain.topSpeedKmh);

    const snap: HudSnapshot = {
      screen: this.screen,
      zMeters: this.zMeters,
      speedKmh: Math.abs(this.speedMs * 3.6),
      speedLimitKmh: activeLimitKmh,
      notch: this.notch,
      casualThrottle: this.casualThrottle,
      direction: this.direction,
      eBrakeActive: this.eBrakeActive,
      atoEnabled: this.atoEnabled,
      doorsOpen: this.doorsOpen,
      doorProgress: this.doorProgress,
      boardingProgress: this.boardingProgress,
      headlightsOn: this.headlightMode > 0,
      headlightMode: this.headlightMode,
      cabinLightsOn: this.cabinLightsOn,
      wipersOn: this.wipersOn,
      cameraMode: this.cameraMode,
      weather: this.weather,
      currentStationIndex: nearIdx,
      nextStationIndex: nextIdx,
      endStationIndex: this.endStationIndex,
      startStationIndex: this.startStationIndex,
      distanceToNextM: distToNext,
      inStationZone,
      stopErrorM,
      readyToDepart: this.servedStations.has(nearIdx) && !this.doorsOpen && totalStops > 0,
      clockText: `${hh}:${mm}:${ss}`,
      scheduleDeltaSec,
      isOverspeeding: Math.abs(this.speedMs * 3.6) > activeLimitKmh + 2,
      sessionTaka: this.sessionTaka,
      sessionFareTaka: this.sessionFareTaka,
      sessionAncillaryTaka: this.sessionAncillaryTaka,
      sessionOperatingCostTaka: this.sessionOperatingCostTaka,
      sessionRapidPassCount: this.sessionRapidPassCount,
      sessionSjtCount: this.sessionSjtCount,
      lastCardTapEvent: this.lastCardTapEvent,
      farePolicy: this.currentSave.tycoon.farePolicy,
      stationSatisfaction: this.currentSave.tycoon.stationSatisfaction,
      fleetCount: this.currentSave.tycoon.fleetCount,
      servedStations: Array.from(this.servedStations),
      lastStopEval: this.lastStopEval,
      passengersWaiting: 42 + ((nextIdx * 17) % 68),
      passengersOnboard: this.passengersOnboard,
      comfortPercent: Math.round(this.comfortScore),
      activeAnnouncement: this.activeAnnouncement,
      hornActive: this.hornActive,
      pantographSpark: this.sparkLight.intensity > 0.5,
      isSoftwareGl: this.isSoftwareGl,
      missionTitleEn: this.activeMission ? this.activeMission.titleEn : 'Free Drive',
      missionTitleBn: this.activeMission ? this.activeMission.titleBn : 'ফ্রি ড্রাইভ',
      isFreeDrive: !this.activeMission,
      errorBanner: this.errorBanner,
      cameraLookOffsetActive: Math.abs(this.lookYaw) > 0.04 || Math.abs(this.lookPitch) > 0.04 || Math.abs(this.orbitZoom - 1) > 0.06,
      cabinWalkZ: this.cabinWalkZ,
      driverTasks: this.driverTasks.map((t) => ({ ...t })),
      taskToast: this.taskToast,
      activeQualityTier: this.activeQualityTier,
      fpsEstimate: this.fpsEstimate,
      atpAlarm: this.atpAlarm,
      signalAspect: this.signalAspect,
      signalDistanceM: this.signalDistanceM,
      wheelSlipActive: this.wheelSlipActive,
      sandActive: this.sandActive,
      sandRemaining: Math.round(this.sandRemaining),
      passengerLoadFactor: Number(this.getPassengerLoadFactor().toFixed(2)),
      isExpressMode: this.isExpressMode,
      isShuntingMode: this.isShuntingMode,
      stoppingStations: Array.from(this.stoppingStations),
      depotCleared: this.depotCleared,
      cabSwitchNotice: this.cabSwitchNotice,
      pantographUp: this.pantographUp,
      energyUsedKwh: Number(this.energyUsedKwh.toFixed(1)),
      energyRegenKwh: Number(this.energyRegenKwh.toFixed(1)),
      stationSide: nextSt.side,
      timeOfDay: this.timeOfDay,
      weatherCondition: this.weatherCondition,
      brakeCylinderBar: Number(this.brakeCylinderBar.toFixed(2)),
      stoppingDistanceM: Math.round(this.stoppingDistanceM),
      recommendedNotch: this.recommendedNotch,
      etaSeconds: this.etaSeconds,
      equippedTrainId: equippedTrain.id,
      hudAccent: equippedTrain.hudAccent,
    };
    this.callbacks.onHudUpdate(snap);
  }

  private getNearestStationIndex(z: number): number {
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < STATIONS.length; i++) {
      const d = Math.abs(z - STATIONS[i].distanceM);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    return best;
  }

  private getNextStationIndex(): number {
    for (let i = this.startStationIndex; i <= this.endStationIndex; i++) {
      if (this.isExpressMode && !this.stoppingStations.has(i)) continue;
      if (!this.servedStations.has(i) && STATIONS[i].distanceM >= this.zMeters - 25) {
        return i;
      }
    }
    return this.endStationIndex;
  }

  private showWarning(msg: string): void {
    this.errorBanner = msg;
    this.errorBannerTimer = 2.4;
  }

  // ---- PUBLIC CONTROLS ----

  public startMission(mission: MissionDef): void {
    this.audio.unlock();
    this.activeMission = mission;
    this.startStationIndex = mission.startStationIndex;
    this.endStationIndex = mission.endStationIndex;
    this.isExpressMode = Boolean(mission.express);
    this.isShuntingMode = Boolean(mission.shunting);
    if (this.isExpressMode && mission.stoppingStations?.length) {
      this.stoppingStations = new Set(mission.stoppingStations);
    } else if (this.isExpressMode) {
      this.stoppingStations = new Set(getExpressStoppingStations(this.startStationIndex, this.endStationIndex));
    } else {
      const all = new Set<number>();
      for (let i = this.startStationIndex; i <= this.endStationIndex; i++) all.add(i);
      this.stoppingStations = all;
    }
    this.clockBaseMinutes = Math.round(mission.timeOfDayHour * 60);
    this.scheduledArrivalSec = mission.targetDurationSec;
    this.applyWeather(mission.weather);
    this.wipersOn = mission.weather === 'monsoon';
    this.headlightsOn = mission.weather === 'night' || mission.weather === 'monsoon' || mission.weather === 'sunset';
    this.resetDriveState();
    this.screen = 'playing';
    this.pushHudSnapshot(true);
  }

  public startFreeDrive(startStationIdx: number, weather: WeatherPreset, pattern: ServicePattern = 'local'): void {
    this.audio.unlock();
    this.activeMission = null;
    this.isExpressMode = pattern === 'express';
    this.isShuntingMode = pattern === 'shunting';
    this.startStationIndex = this.isShuntingMode ? 0 : Math.max(0, Math.min(STATIONS.length - 2, startStationIdx));
    this.endStationIndex = STATIONS.length - 1;
    if (this.isExpressMode) {
      this.stoppingStations = new Set(getExpressStoppingStations(this.startStationIndex, this.endStationIndex));
    } else {
      const all = new Set<number>();
      for (let i = this.startStationIndex; i <= this.endStationIndex; i++) all.add(i);
      this.stoppingStations = all;
    }
    this.clockBaseMinutes = weather === 'night' ? 21 * 60 : weather === 'sunset' ? 17 * 60 + 20 : 8 * 60 + 15;
    this.scheduledArrivalSec = Math.max(120, (this.stoppingStations.size - 1) * 78);
    this.applyWeather(weather);
    this.wipersOn = weather === 'monsoon';
    this.headlightsOn = weather === 'night' || weather === 'monsoon' || weather === 'sunset';
    this.resetDriveState();
    this.screen = 'playing';
    this.pushHudSnapshot(true);
  }

  public startQuickDrive(): void {
    const nextMission = MISSIONS.find((m) => !this.currentSave.completedMissions.includes(m.id)) ?? MISSIONS[0];
    this.startMission(nextMission);
  }

  private resetDriveState(): void {
    this.zMeters = this.isShuntingMode ? DEPOT_START_Z_M : STATIONS[this.startStationIndex].distanceM;
    this.speedMs = 0;
    this.notch = 0;
    this.casualThrottle = 0;
    this.direction = 'FWD';
    this.eBrakeActive = false;
    this.doorsOpen = false;
    this.doorProgress = 0;
    this.boardingProgress = 0;
    this.runElapsedSec = 0;
    this.sessionTaka = 0;
    this.sessionFareTaka = 0;
    this.sessionAncillaryTaka = 0;
    this.sessionOperatingCostTaka = 0;
    this.sessionRapidPassCount = 0;
    this.sessionSjtCount = 0;
    this.lastCardTapEvent = null;
    this.servedStations = this.isShuntingMode ? new Set() : new Set([this.startStationIndex]);
    this.passedSkippedStations = new Set();
    this.depotCleared = !this.isShuntingMode;
    this.stopErrors = [];
    this.perfectStops = 0;
    this.overspeedSeconds = 0;
    this.lastStopEval = null;
    this.announcedApproachIdx = -1;
    this.announcedNextIdx = -1;
    this.announcedWelcome = false;
    this.announcedEBrake = false;
    this.atoEnabled = false;
    this.atoDwellTimer = 0;
    const isPeakHour = this.weather === 'sunset' || this.activeMission?.id === 'mission-4-rush-hour';
    this.passengersOnboard = this.isShuntingMode
      ? 0
      : Math.min(680, (isPeakHour ? 260 : 128) + this.startStationIndex * 22);
    this.totalPassengersCarried = this.passengersOnboard;
    this.comfortScore = 100;
    this.lastAccelMs2 = 0;
    this.wheelSlipActive = false;
    this.sandActive = false;
    this.sandTimer = 0;
    this.sandRemaining = 100;
    this.atpAlarm = 'none';
    this.atpBeepCooldown = 0;
    this.pantographUp = true;
    this.pantographLift = 1;
    this.energyUsedKwh = 0;
    this.energyRegenKwh = 0;
    this.cabSwitchNotice = null;
    this.cabSwitchNoticeTimer = 0;

    // Reset track block signals & arm 1-2 dynamic red-signal holds along longer/wet runs
    for (const sig of this.blockSignals) {
      sig.holdSec = 0;
      sig.holdArmed = false;
      sig.tripped = false;
    }
    const candidateSignals = this.blockSignals.filter(
      (s) => s.z > this.zMeters + 450 && s.z < STATIONS[this.endStationIndex].distanceM - 250
    );
    if (candidateSignals.length > 0 && (this.weather === 'monsoon' || candidateSignals.length >= 2)) {
      const pickA = candidateSignals[Math.floor(Math.random() * candidateSignals.length)];
      pickA.holdArmed = true;
      if (candidateSignals.length >= 5) {
        const pickB = candidateSignals[Math.min(candidateSignals.length - 1, Math.floor(candidateSignals.length * 0.65))];
        if (pickB !== pickA) pickB.holdArmed = true;
      }
    }
    this.signalAspect = 'green';
    this.signalDistanceM = null;

    this.headlightMode = this.weather === 'night' || this.weather === 'monsoon' ? 2 : 1;
    this.headlightsOn = this.headlightMode > 0;
    this.oncomingZ = this.zMeters + 460;
    this.oncomingWhooshPlayed = false;
    this.errorBanner = null;
    this.cameraMode = 'cab';
    this.lastCameraMode = 'cab';
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.orbitZoom = 1.0;
    this.cabinWalkZ = 0;
    this.initDriverTasks();
    this.smoothCamOffset.set(0, 2.98, 8.28);
    this.smoothLookOffset.set(0, 2.26, 72);
    this.updateCorridorGeometry(this.zMeters, true);
    this.updateTrainTransform(0);
    this.updateCamera(0.016);
  }

  public setPaused(paused: boolean): void {
    if (this.screen === 'playing' && paused) {
      this.screen = 'paused';
      this.audio.setHorn(false);
    } else if (this.screen === 'paused' && !paused) {
      this.screen = 'playing';
    }
    this.pushHudSnapshot(true);
  }

  public returnToMenu(): void {
    this.screen = 'menu';
    this.atoEnabled = false;
    this.speedMs = 0;
    this.audio.setHorn(false);
    this.zMeters = STATIONS[0].distanceM;
    this.updateCorridorGeometry(this.zMeters, true);
    this.updateTrainTransform(0);
    this.pushHudSnapshot(true);
  }

  public setNotch(notch: NotchValue): void {
    this.audio.unlock();
    if (this.atoEnabled) this.atoEnabled = false;
    const clamped = Math.max(-4, Math.min(4, Math.round(notch))) as NotchValue;
    if (clamped !== this.notch) {
      this.notch = clamped;
      this.audio.playNotchClick(clamped);
      this.pushHudSnapshot(true);
    }
  }

  public stepNotch(delta: number): void {
    this.setNotch((this.notch + delta) as NotchValue);
  }

  public setCasualThrottle(val: number): void {
    this.audio.unlock();
    if (this.atoEnabled) this.atoEnabled = false;
    this.casualThrottle = THREE.MathUtils.clamp(val, -1, 1);
    this.pushHudSnapshot(true);
  }

  public toggleAto(): void {
    this.audio.unlock();
    this.atoEnabled = !this.atoEnabled;
    this.audio.playNotchClick(this.atoEnabled ? 3 : -1);
    if (this.atoEnabled) {
      this.showWarning('ATO Autopilot Enabled — CBTC Driving');
    }
    this.pushHudSnapshot(true);
  }

  public toggleDirection(): void {
    if (Math.abs(this.speedMs) > 0.5) {
      this.showWarning('Stop train before changing direction');
      return;
    }
    this.direction = this.direction === 'FWD' ? 'REV' : 'FWD';
    this.audio.playNotchClick(0);
    this.pushHudSnapshot(true);
  }

  public setEBrake(active: boolean): void {
    this.audio.unlock();
    if (active && !this.eBrakeActive) {
      this.atoEnabled = false;
      this.audio.playBrakeHiss(0.65);
    }
    this.eBrakeActive = active;
    this.pushHudSnapshot(true);
  }

  public toggleDoors(): void {
    this.audio.unlock();
    if (Math.abs(this.speedMs) > 0.6) {
      this.showWarning('Stop completely before opening doors');
      return;
    }
    const nearIdx = this.getNearestStationIndex(this.zMeters);
    if (!this.doorsOpen && Math.abs(this.zMeters - STATIONS[nearIdx].distanceM) > 22) {
      this.showWarning('Align inside station PSD zone to open doors');
      return;
    }
    const wasOpen = this.doorsOpen;
    this.doorsOpen = !this.doorsOpen;
    this.boardingProgress = this.doorsOpen ? 0.01 : 0;
    this.audio.playDoorChime(this.doorsOpen);
    if (wasOpen && !this.doorsOpen) {
      this.audio.announceDoorClosing();
    }
    this.pushHudSnapshot(true);
  }

  public setDirection(dir: DirectionMode): void {
    if (this.direction === dir) return;
    if (Math.abs(this.speedMs) > 0.5) {
      this.showWarning('Stop train before changing gear direction');
      return;
    }
    this.direction = dir;
    this.audio.playNotchClick(dir === 'FWD' ? 2 : -2);
    this.pushHudSnapshot(true);
  }

  public triggerManualAnnouncement(): void {
    this.audio.unlock();
    const nextIdx = this.getNextStationIndex();
    const st = STATIONS[nextIdx] ?? STATIONS[STATIONS.length - 1];
    this.audio.announceStation(st, this.distanceToNextMCheck(nextIdx) < 260, nextIdx === this.endStationIndex);
    this.updateTaskProgress('pa_announce', 1);
  }

  private distanceToNextMCheck(idx: number): number {
    return Math.abs(STATIONS[idx].distanceM - this.zMeters);
  }

  public setHorn(active: boolean): void {
    this.hornActive = active;
    this.audio.setHorn(active);
    if (active) {
      this.updateTaskProgress('horn_alert', 1);
    }
    this.pushHudSnapshot(true);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.orbitZoom = 1.0;
    if (mode === 'cabin') {
      this.updateTaskProgress('passenger_check', 1);
    }
    this.pushHudSnapshot(true);
  }

  public resetCameraLook(): void {
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.orbitZoom = 1.0;
    this.pushHudSnapshot(true);
  }

  public walkCabin(deltaZ: number): void {
    this.cabinWalkZ = THREE.MathUtils.clamp(this.cabinWalkZ + deltaZ, -7.8, 7.8);
    this.pushHudSnapshot(true);
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['cab', 'desk', 'cabin', 'chase', 'drone', 'platform', 'nose'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.setCameraMode(order[idx]);
  }

  public toggleHeadlights(): void {
    this.headlightMode = ((this.headlightMode + 1) % 3) as HeadlightMode;
    this.headlightsOn = this.headlightMode > 0;
    this.audio.playNotchClick(this.headlightMode);
    this.pushHudSnapshot(true);
  }

  public toggleCabinLights(): void {
    this.cabinLightsOn = !this.cabinLightsOn;
    this.audio.playNotchClick(this.cabinLightsOn ? 2 : -1);
    this.pushHudSnapshot(true);
  }

  public toggleWipers(): void {
    this.wipersOn = !this.wipersOn;
    this.audio.playNotchClick(1);
    this.pushHudSnapshot(true);
  }

  public engageSand(): void {
    this.audio.unlock();
    if (this.sandRemaining <= 1) {
      this.showWarning('Track Sand Hopper Empty');
      return;
    }
    this.sandActive = true;
    this.sandTimer = 3.5;
    this.wheelSlipActive = false;
    this.audio.playSandSound();
    this.showWarning('Track Sand Applied — Traction Restored');
    this.pushHudSnapshot(true);
  }

  public togglePantograph(): void {
    this.audio.unlock();
    this.pantographUp = !this.pantographUp;
    this.audio.playPantographToggle(this.pantographUp);
    this.showWarning(
      this.pantographUp
        ? 'Pantograph RAISED — 1500V DC Traction Active'
        : 'Pantograph LOWERED — Coast / Brake Only'
    );
    this.pushHudSnapshot(true);
  }

  public previewAnnouncementClip(clipKey: string): void {
    this.audio.unlock();
    if (clipKey === 'welcome') {
      this.audio.announceWelcome(STATIONS[this.endStationIndex] ?? STATIONS[STATIONS.length - 1], this.isExpressMode);
      return;
    }
    if (clipKey === 'door_closing' || clipKey === 'door_close') {
      this.audio.announceDoorClosing();
      return;
    }
    if (clipKey === 'ebrake') {
      this.audio.announceEBrake();
      return;
    }
    if (clipKey === 'depot_ready') {
      this.audio.announceDepotReady();
      return;
    }
    if (clipKey.startsWith('next_')) {
      const stId = clipKey.slice('next_'.length);
      const st = STATIONS.find((s) => s.id === stId) ?? STATIONS[0];
      this.audio.announceStation(st, false, false);
      return;
    }
    if (clipKey.startsWith('arr_') || clipKey.startsWith('arriving_')) {
      const stId = clipKey.startsWith('arr_') ? clipKey.slice('arr_'.length) : clipKey.slice('arriving_'.length);
      const st = STATIONS.find((s) => s.id === stId) ?? STATIONS[0];
      this.audio.announceStation(st, true, st.index === STATIONS.length - 1);
      return;
    }
    const nextSt = STATIONS[this.getNextStationIndex()] ?? STATIONS[0];
    this.audio.announceStation(nextSt, false, false);
  }

  public invalidateCustomAudioCache(clipKey?: string): void {
    this.audio.invalidateCustomAudioCache(clipKey);
  }

  public applyGraphicsSettings(): void {
    const s = this.currentSave.settings;
    const shadowRes = s.shadowResolution ?? '1024';
    const useShadows = !this.isSoftwareGl && shadowRes !== 'off' && this.activeQualityTier !== 'balanced';
    this.renderer.shadowMap.enabled = useShadows;
    if (this.sunLight) {
      this.sunLight.castShadow = useShadows;
      if (useShadows && typeof shadowRes === 'number') {
        if (this.sunLight.shadow.mapSize.x !== shadowRes) {
          this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
          if (this.sunLight.shadow.map) {
            this.sunLight.shadow.map.dispose();
            this.sunLight.shadow.map = null;
          }
        }
      }
    }

    const drawDist = s.drawDistance ?? 'far';
    const targetFar = drawDist === 'short' ? 560 : drawDist === 'medium' ? 820 : 1150;
    if (Math.abs(this.camera.far - targetFar) > 5) {
      this.camera.far = targetFar;
      this.camera.updateProjectionMatrix();
    }

    const envMult = s.dynamicReflections === false ? 0.08 : 1.2;
    if (this.bodyMat) this.bodyMat.envMapIntensity = envMult;
    if (this.glassTowerMat) this.glassTowerMat.envMapIntensity = envMult * 1.15;
    if (this.windowEmissiveMat) this.windowEmissiveMat.envMapIntensity = envMult;
    if (this.roadMat) this.roadMat.envMapIntensity = envMult * 0.7;

    if (this.bloomPass) {
      this.bloomPass.enabled = s.antiAliasing !== false;
    }
  }

  public applyWeather(preset: WeatherPreset): void {
    const mappedTime: TimeOfDayPreset =
      preset === 'sunset' ? 'sunset' : preset === 'night' ? 'night' : 'morning';
    const mappedCond: WeatherCondition = preset === 'monsoon' ? 'rain' : 'clear';
    this.applyEnvironment(mappedTime, mappedCond);
  }

  public applyEnvironment(timeOfDay: TimeOfDayPreset, weatherCondition: WeatherCondition): void {
    this.timeOfDay = timeOfDay;
    this.weatherCondition = weatherCondition;

    const compatPreset: WeatherPreset =
      weatherCondition === 'rain'
        ? 'monsoon'
        : timeOfDay === 'sunset'
          ? 'sunset'
          : timeOfDay === 'night'
            ? 'night'
            : 'morning';
    this.weather = compatPreset;

    const skyKey: WeatherPreset =
      weatherCondition === 'rain'
        ? 'monsoon'
        : timeOfDay === 'sunset'
          ? 'sunset'
          : timeOfDay === 'night'
            ? 'night'
            : 'morning';

    const skyTex = this.skyTextures[skyKey];
    if (skyTex) {
      (this.skyDome.material as THREE.MeshBasicMaterial).map = skyTex;
      (this.skyDome.material as THREE.MeshBasicMaterial).needsUpdate = true;
    }
    const skyEnv = this.envTextures[skyKey];
    if (skyEnv) {
      this.scene.environment = skyEnv;
    }

    const isWet = weatherCondition === 'rain';
    const isFog = weatherCondition === 'fog';
    const drawScale =
      this.currentSave.settings.drawDistance === 'short'
        ? 1.38
        : this.currentSave.settings.drawDistance === 'medium'
          ? 1.1
          : 1.0;

    if (timeOfDay === 'morning') {
      this.sunLight.color.setHex(0xfff4da);
      this.sunLight.intensity = isWet ? 1.45 : isFog ? 1.75 : 2.65;
      this.hemiLight.color.setHex(0xd4ecff);
      this.hemiLight.groundColor.setHex(0x4b5c49);
      this.hemiLight.intensity = 0.96;
      this.rimLight.intensity = 0.55;
      this.buildingMat.emissiveIntensity = 0.0;
      this.windowEmissiveMat.emissiveIntensity = 0.14;
      this.renderer.toneMappingExposure = isWet ? 1.04 : 1.12;
      (this.streetLamps.material as THREE.MeshStandardMaterial).emissiveIntensity = isWet ? 0.65 : 0.0;
      this.fog.color.set(isWet ? '#6f818c' : isFog ? '#b8ccd6' : '#a8d1ea');
      this.fog.density = (isFog ? 0.0052 : isWet ? 0.0036 : 0.0017) * drawScale;
    } else if (timeOfDay === 'noon') {
      this.sunLight.color.setHex(0xfffdf5);
      this.sunLight.intensity = isWet ? 1.65 : isFog ? 1.9 : 2.95;
      this.hemiLight.color.setHex(0xe5f4ff);
      this.hemiLight.groundColor.setHex(0x526150);
      this.hemiLight.intensity = 1.08;
      this.rimLight.intensity = 0.62;
      this.buildingMat.emissiveIntensity = 0.0;
      this.windowEmissiveMat.emissiveIntensity = 0.1;
      this.renderer.toneMappingExposure = isWet ? 1.08 : 1.18;
      (this.streetLamps.material as THREE.MeshStandardMaterial).emissiveIntensity = isWet ? 0.55 : 0.0;
      this.fog.color.set(isWet ? '#788b96' : isFog ? '#c4d6e0' : '#bae0f5');
      this.fog.density = (isFog ? 0.005 : isWet ? 0.0034 : 0.0014) * drawScale;
    } else if (timeOfDay === 'sunset') {
      this.sunLight.color.setHex(0xffb16e);
      this.sunLight.intensity = isWet ? 1.35 : 2.35;
      this.hemiLight.color.setHex(0xffb68a);
      this.hemiLight.groundColor.setHex(0x3a2e38);
      this.hemiLight.intensity = 0.78;
      this.rimLight.color.setHex(0x9a77c7);
      this.rimLight.intensity = 0.65;
      this.buildingMat.emissiveIntensity = 0.55;
      this.windowEmissiveMat.emissiveIntensity = 0.62;
      this.renderer.toneMappingExposure = 1.09;
      (this.streetLamps.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.95;
      this.fog.color.set(isFog ? '#c48f78' : '#d6825c');
      this.fog.density = (isFog ? 0.0054 : isWet ? 0.0038 : 0.0022) * drawScale;
    } else {
      // Night
      this.sunLight.color.setHex(0x7ca2d6);
      this.sunLight.intensity = 0.52;
      this.hemiLight.color.setHex(0x28436e);
      this.hemiLight.groundColor.setHex(0x111722);
      this.hemiLight.intensity = 0.48;
      this.rimLight.color.setHex(0x3c6999);
      this.rimLight.intensity = 0.42;
      this.buildingMat.emissiveIntensity = 1.3;
      this.windowEmissiveMat.emissiveIntensity = 1.32;
      this.renderer.toneMappingExposure = 1.24;
      (this.streetLamps.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.85;
      this.fog.color.set(isFog ? '#141e2e' : '#09111e');
      this.fog.density = (isFog ? 0.0058 : isWet ? 0.0042 : 0.0029) * drawScale;
    }

    if (this.glassTowerMat) {
      this.glassTowerMat.emissiveIntensity = timeOfDay === 'night' ? 0.45 : timeOfDay === 'sunset' ? 0.2 : 0.05;
    }
    if (this.commercialMat) {
      this.commercialMat.emissiveIntensity = timeOfDay === 'night' ? 0.85 : timeOfDay === 'sunset' ? 0.42 : 0.12;
    }

    if (this.roadMat) {
      this.roadMat.roughness = isWet ? 0.2 : 0.78;
      this.roadMat.metalness = isWet ? 0.26 : 0.04;
    }
    if (this.platMat) {
      this.platMat.roughness = isWet ? 0.2 : 0.46;
      this.platMat.metalness = isWet ? 0.26 : 0.12;
    }
    if (this.trackMat) {
      this.trackMat.roughness = isWet ? 0.34 : 0.85;
    }
    if (this.bloomPass) {
      this.bloomPass.strength = timeOfDay === 'night' || isWet ? 0.4 : 0.22;
    }

    if (this.skylineNearMat && this.skylineFarMat) {
      const skyTint =
        timeOfDay === 'night'
          ? 0x162235
          : timeOfDay === 'sunset'
            ? 0x7a4842
            : isWet
              ? 0x5c6e78
              : 0xb9cfe0;
      this.skylineNearMat.color.setHex(skyTint);
      this.skylineFarMat.color.setHex(skyTint);
      this.skylineNearMat.emissiveIntensity = timeOfDay === 'night' ? 1.15 : timeOfDay === 'sunset' ? 0.48 : 0.04;
      this.skylineFarMat.emissiveIntensity = timeOfDay === 'night' ? 0.85 : timeOfDay === 'sunset' ? 0.34 : 0.03;
    }

    if (this.sunShaftsGroup && this.sunShaftMat) {
      const showShafts = weatherCondition === 'clear' && timeOfDay !== 'night';
      this.sunShaftsGroup.visible = showShafts;
      if (showShafts) {
        this.sunShaftMat.color.setHex(timeOfDay === 'sunset' ? 0xffb36c : 0xfff0c2);
        this.sunShaftMat.opacity = timeOfDay === 'sunset' ? 0.07 : 0.05;
      }
    }

    this.pushHudSnapshot(true);
  }

  public applyLivery(livery: LiveryDef): void {
    this.bodyMat.color.set(livery.bodyHex);
    this.bodyMat.metalness = livery.metalness;
    this.bodyMat.roughness = livery.roughness;
    this.primaryStripeMat.color.set(livery.primaryStripeHex);
    this.accentStripeMat.color.set(livery.accentStripeHex);
    this.roofMat.color.set(livery.roofHex);
    this.cabFrameMat.color.set(livery.cabFrameHex);
    if (this.ledStripMat) {
      this.ledStripMat.color.set(livery.ledStripHex);
      this.ledStripMat.emissive.set(livery.ledStripHex);
      this.ledStripMat.emissiveIntensity =
        livery.id === 'cyber_maglev' ? 1.65 : livery.id === 'sonar_bangla' ? 1.1 : 0.65;
    }
  }

  public setShowcaseMode(active: boolean, previewTrainId?: LiveryId): void {
    this.showcaseActive = active;
    if (active) {
      if (previewTrainId) {
        this.applyLivery(getLiveryById(previewTrainId));
      }
    } else {
      this.applyLivery(getLiveryById(this.currentSave.equippedLivery));
      this.showcaseZoom = 1.0;
    }
  }

  public previewHorn(style: HornStyleId): void {
    this.audio.unlock();
    this.audio.previewHorn(style);
  }

  public syncSave(save: PlayerSave): void {
    this.currentSave = save;
    this.controlMode = save.settings.controlMode;
    this.audio.setConfig(
      save.settings.muted,
      save.settings.volume,
      save.settings.announcements,
      save.settings.announcementLang ?? 'both',
      save.settings.paVoiceStyle ?? 'studio'
    );
    this.audio.setHornStyle(save.equippedHorn ?? getHornById('standard').id);
    if (!this.showcaseActive) {
      this.applyLivery(getLiveryById(save.equippedLivery));
    }
    if (save.settings.graphicsQuality && save.settings.graphicsQuality !== 'auto') {
      this.applyQualityTier(save.settings.graphicsQuality);
    }
    this.applyGraphicsSettings();
    const nextTod = save.settings.timeOfDay ?? this.timeOfDay;
    const nextCond = save.settings.weatherCondition ?? this.weatherCondition;
    if (nextTod !== this.timeOfDay || nextCond !== this.weatherCondition) {
      this.applyEnvironment(nextTod, nextCond);
    }
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.mountEl.clientWidth || window.innerWidth);
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyQualityTier(this.activeQualityTier);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.lastTime = performance.now();
    this.scheduleNextFrame();
  };

  /** Asynchronously loads bundled high-res PBR image textures + skyboxes and computes Sobel normals & PMREM reflections. */
  private async loadHighResAssets(): Promise<void> {
    const loader = new THREE.TextureLoader();
    const skyFiles: Record<WeatherPreset, string> = {
      morning: './textures/sky_morning.jpg',
      sunset: './textures/sky_sunset.jpg',
      night: './textures/sky_night.jpg',
      monsoon: './textures/sky_monsoon.jpg',
    };

    (Object.keys(skyFiles) as WeatherPreset[]).forEach((preset) => {
      loader.load(skyFiles[preset], (tex) => {
        if (this.disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        tex.anisotropy = this.maxAnisotropy;
        this.skyTextures[preset] = tex;
        this.texturesToDispose.push(tex);
        try {
          const envRt = this.pmremGenerator.fromEquirectangular(tex);
          this.envTextures[preset] = envRt.texture;
          this.texturesToDispose.push(envRt.texture);
          if (this.weather === preset) {
            this.scene.environment = envRt.texture;
          }
        } catch {
          // keep RoomEnvironment fallback
        }
        if (this.weather === preset) {
          const mat = this.skyDome.material as THREE.MeshBasicMaterial;
          mat.map = tex;
          mat.needsUpdate = true;
        }
      });
    });

    const applySet = async (
      url: string,
      opts: Parameters<typeof buildPbrMapsFromImage>[2],
      onReady: (maps: ReturnType<typeof buildPbrMapsFromImage>) => void
    ) => {
      try {
        const img = await loadImageAsync(url);
        if (this.disposed) return;
        const maps = buildPbrMapsFromImage(img, this.maxAnisotropy, opts);
        this.texturesToDispose.push(maps.map, maps.normalMap, maps.roughnessMap);
        if (maps.emissiveMap) this.texturesToDispose.push(maps.emissiveMap);
        onReady(maps);
      } catch {
        // Keep procedural fallback textures if an asset fails to decode
      }
    };

    void applySet('./textures/tex_concrete.jpg', { repeatX: 1, repeatY: 2, normalStrength: 2.6, roughMin: 0.65, roughMax: 0.96 }, (m) => {
      this.concreteMat.map = m.map;
      this.concreteMat.normalMap = m.normalMap;
      this.concreteMat.normalScale.set(0.85, 0.85);
      this.concreteMat.roughnessMap = m.roughnessMap;
      this.concreteMat.needsUpdate = true;
    });

    void applySet('./textures/tex_asphalt.jpg', { repeatX: 1, repeatY: 6, normalStrength: 2.2, roughMin: 0.58, roughMax: 0.94 }, (m) => {
      this.roadMat.map = m.map;
      this.roadMat.normalMap = m.normalMap;
      this.roadMat.normalScale.set(0.75, 0.75);
      this.roadMat.roughnessMap = m.roughnessMap;
      this.roadMat.needsUpdate = true;
    });

    void applySet('./textures/tex_ballast.jpg', { repeatX: 2, repeatY: 2, rotation: Math.PI / 2, normalStrength: 3.1, roughMin: 0.7, roughMax: 0.98 }, (m) => {
      this.trackMat.map = m.map;
      this.trackMat.normalMap = m.normalMap;
      this.trackMat.normalScale.set(1.1, 1.1);
      this.trackMat.roughnessMap = m.roughnessMap;
      this.trackMat.needsUpdate = true;
    });

    void applySet(
      './textures/tex_facade.jpg',
      { repeatX: 1, repeatY: 1, normalStrength: 2.4, roughMin: 0.42, roughMax: 0.9, extractFacadeEmissive: true },
      (m) => {
        this.buildingMat.map = m.map;
        this.buildingMat.normalMap = m.normalMap;
        this.buildingMat.normalScale.set(0.8, 0.8);
        this.buildingMat.roughnessMap = m.roughnessMap;
        if (m.emissiveMap) this.buildingMat.emissiveMap = m.emissiveMap;
        this.buildingMat.needsUpdate = true;
      }
    );

    void applySet('./textures/tex_platform.jpg', { repeatX: 4, repeatY: 18, normalStrength: 1.5, roughMin: 0.25, roughMax: 0.65 }, (m) => {
      this.platMat.map = m.map;
      this.platMat.normalMap = m.normalMap;
      this.platMat.normalScale.set(0.55, 0.55);
      this.platMat.roughnessMap = m.roughnessMap;
      this.platMat.needsUpdate = true;
    });

    void applySet('./textures/tex_steel.jpg', { repeatX: 2, repeatY: 1, normalStrength: 1.6, roughMin: 0.16, roughMax: 0.42 }, (m) => {
      this.bodyMat.map = m.map;
      this.bodyMat.normalMap = m.normalMap;
      this.bodyMat.normalScale.set(0.5, 0.5);
      this.bodyMat.roughnessMap = m.roughnessMap;
      this.bodyMat.needsUpdate = true;
    });

    void applySet('./textures/tex_roof_panel.jpg', { repeatX: 1, repeatY: 3, normalStrength: 2.1, roughMin: 0.35, roughMax: 0.68 }, (m) => {
      this.roofMat.map = m.map;
      this.roofMat.normalMap = m.normalMap;
      this.roofMat.normalScale.set(0.75, 0.75);
      this.roofMat.roughnessMap = m.roughnessMap;
      this.roofMat.needsUpdate = true;
    });

    void applySet('./textures/tex_coach_floor.jpg', { repeatX: 2, repeatY: 8, normalStrength: 1.2, roughMin: 0.35, roughMax: 0.72 }, (m) => {
      this.coachFloorMat.map = m.map;
      this.coachFloorMat.normalMap = m.normalMap;
      this.coachFloorMat.normalScale.set(0.45, 0.45);
      this.coachFloorMat.roughnessMap = m.roughnessMap;
      this.coachFloorMat.needsUpdate = true;
    });

    void applySet('./textures/tex_ground_city.jpg', { repeatX: 14, repeatY: 14, normalStrength: 1.8, roughMin: 0.78, roughMax: 0.98 }, (m) => {
      this.groundMat.color.setHex(0xc8c8c4);
      this.groundMat.map = m.map;
      this.groundMat.normalMap = m.normalMap;
      this.groundMat.normalScale.set(0.65, 0.65);
      this.groundMat.roughnessMap = m.roughnessMap;
      this.groundMat.needsUpdate = true;
    });
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.screen === 'menu' && !this.showcaseActive) return;
    try {
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      // safe fallback
    }
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 1) {
      this.isDraggingCam = true;
      this.pointerDownX = e.clientX;
      this.pointerDownY = e.clientY;
      this.pointerDownTime = performance.now();
      this.pointerDragMoved = false;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.screen === 'menu' && !this.showcaseActive) return;
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (this.activePointers.size === 2) {
      this.pointerDragMoved = true;
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (this.lastPinchDist > 10 && dist > 10) {
        const ratio = this.lastPinchDist / dist;
        if (this.screen === 'menu' && this.showcaseActive) {
          this.showcaseZoom = THREE.MathUtils.clamp(this.showcaseZoom * ratio, 0.65, 1.85);
        } else {
          this.orbitZoom = THREE.MathUtils.clamp(this.orbitZoom * ratio, 0.55, 1.9);
        }
      }
      this.lastPinchDist = dist;
      return;
    }

    if (!this.isDraggingCam) return;
    if (Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY) > 8) {
      this.pointerDragMoved = true;
    }
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    const sens = 0.0062;
    if (this.screen === 'menu' && this.showcaseActive) {
      this.showcaseYaw -= dx * sens * 1.25;
      this.showcasePitch = THREE.MathUtils.clamp(this.showcasePitch + dy * sens, 0.03, 0.85);
      return;
    }
    if (this.cameraMode === 'cab' || this.cameraMode === 'desk') {
      this.lookYaw = THREE.MathUtils.clamp(this.lookYaw - dx * sens, -1.9, 1.9);
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * sens, -0.58, 0.62);
    } else if (this.cameraMode === 'cabin') {
      this.lookYaw -= dx * sens;
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * sens, -0.6, 0.6);
    } else {
      this.lookYaw -= dx * sens * 1.15;
      this.lookPitch = THREE.MathUtils.clamp(this.lookPitch + dy * sens, -0.35, 1.05);
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    try {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    // Raycast interactive 3D cab switches on quick tap in Cab / Desk mode
    if (
      this.screen === 'playing' &&
      !this.pointerDragMoved &&
      (this.cameraMode === 'cab' || this.cameraMode === 'desk') &&
      performance.now() - this.pointerDownTime < 350 &&
      this.cabInteractiveTargets.length > 0
    ) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const ndc = new THREE.Vector2(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        this.cabRaycaster.setFromCamera(ndc, this.camera);
        const hits = this.cabRaycaster.intersectObjects(
          this.cabInteractiveTargets.map((t) => t.mesh),
          true
        );
        if (hits.length > 0) {
          let obj: THREE.Object3D | null = hits[0].object;
          let matched: { mesh: THREE.Object3D; action: string; label: string } | undefined;
          while (obj && !matched) {
            matched = this.cabInteractiveTargets.find((t) => t.mesh === obj);
            obj = obj.parent;
          }
          if (matched) {
            this.audio.playSwitchClick();
            this.cabSwitchNotice = matched.label;
            this.cabSwitchNoticeTimer = 2.0;
            switch (matched.action) {
              case 'ebrake':
                this.setEBrake(!this.eBrakeActive);
                break;
              case 'reverser':
                this.toggleDirection();
                break;
              case 'headlights':
                this.toggleHeadlights();
                break;
              case 'wipers':
                this.toggleWipers();
                break;
              case 'doors':
                this.toggleDoors();
                break;
              case 'sand':
                this.engageSand();
                break;
              case 'throttle':
                this.stepNotch(1);
                break;
              case 'horn':
                this.setHorn(true);
                window.setTimeout(() => this.setHorn(false), 380);
                break;
            }
          }
        }
      }
    }

    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) this.lastPinchDist = 0;
    if (this.activePointers.size === 0) this.isDraggingCam = false;
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.screen === 'menu' && !this.showcaseActive) return;
    e.preventDefault();
    if (this.screen === 'menu' && this.showcaseActive) {
      this.showcaseZoom = THREE.MathUtils.clamp(this.showcaseZoom + e.deltaY * 0.001, 0.65, 1.85);
    } else {
      this.orbitZoom = THREE.MathUtils.clamp(this.orbitZoom + e.deltaY * 0.001, 0.55, 1.9);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('pointercancel', this.handlePointerUp);
    canvas.removeEventListener('wheel', this.handleWheel);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.audio.dispose();
    this.cabCluster?.dispose();
    this.composer?.dispose();
    this.pmremGenerator?.dispose();
    this.texturesToDispose.forEach((t) => t.dispose());
    this.geometriesToDispose.forEach((g) => g.dispose());
    this.materialsToDispose.forEach((m) => m.dispose());
    this.renderer.dispose();
    if (this.mountEl.contains(this.renderer.domElement)) {
      this.mountEl.removeChild(this.renderer.domElement);
    }
  }
}
