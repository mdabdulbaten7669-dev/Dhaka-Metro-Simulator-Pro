/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { HudOverlay } from './components/HudOverlay';
import { MenuOverlay } from './components/MenuOverlay';
import { DhakaMetroEngine } from './game/engine';
import {
  DAILY_CHALLENGES,
  DEFAULT_SAVE,
  FARE_POLICY_META,
  FLEET_TRAIN_PRICES,
  getFleetPassivePerMin,
  getHornById,
  getLiveryById,
  loadPlayerSave,
  MAX_FLEET_SIZE,
  persistPlayerSave,
  TYCOON_UPGRADE_PRICES,
  UPGRADE_PRICES,
} from './game/mrtData';
import type {
  CameraMode,
  DirectionMode,
  FarePolicy,
  HornStyleId,
  HudSnapshot,
  LiveryId,
  MissionDef,
  NotchValue,
  PlayerSave,
  RunResultSummary,
  ServicePattern,
  StopEvaluation,
  TimeOfDayPreset,
  WeatherCondition,
  WeatherPreset,
} from './game/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DhakaMetroEngine | null>(null);
  const saveRef = useRef<PlayerSave>(loadPlayerSave());
  const lastMissionRef = useRef<
    | { type: 'mission'; mission: MissionDef }
    | { type: 'free'; startIdx: number; weather: WeatherPreset; pattern: ServicePattern }
    | null
  >(null);
  const toastTimerRef = useRef<number | null>(null);

  const [save, setSave] = useState<PlayerSave>(() => saveRef.current);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [hudHidden, setHudHidden] = useState(false);
  const [stopToast, setStopToast] = useState<StopEvaluation | null>(null);
  const [runResult, setRunResult] = useState<RunResultSummary | null>(null);

  const commitSave = useCallback((updater: (prev: PlayerSave) => PlayerSave) => {
    const next = updater(saveRef.current);
    saveRef.current = next;
    setSave(next);
    persistPlayerSave(next);
    engineRef.current?.syncSave(next);
  }, []);

  // Auto-adapt UI scale, cockpit control scale, and HUD opacity seamlessly to any screen / phone
  useEffect(() => {
    const updateUiScale = () => {
      const root = document.documentElement.style;
      root.setProperty('--control-scale', String(save.settings.controlScale ?? 1.05));
      root.setProperty('--hud-opacity', String(save.settings.hudOpacity ?? 0.92));

      const pref = save.settings.uiScale ?? 'auto';
      if (typeof pref === 'number') {
        root.setProperty('--ui-scale', String(pref));
        return;
      }
      const vw = window.visualViewport?.width ?? window.innerWidth;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const autoScale = Math.min(1.06, Math.max(0.74, Math.min(vw / 940, vh / 440)));
      root.setProperty('--ui-scale', autoScale.toFixed(3));
    };

    updateUiScale();
    window.addEventListener('resize', updateUiScale);
    window.addEventListener('orientationchange', updateUiScale);
    window.visualViewport?.addEventListener('resize', updateUiScale);
    return () => {
      window.removeEventListener('resize', updateUiScale);
      window.removeEventListener('orientationchange', updateUiScale);
      window.visualViewport?.removeEventListener('resize', updateUiScale);
    };
  }, [save.settings.uiScale, save.settings.controlScale, save.settings.hudOpacity]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new DhakaMetroEngine(el, saveRef.current, {
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
      onStopEvaluated: (evalResult) => {
        setStopToast(evalResult);
        if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => setStopToast(null), 3600);

        commitSave((prev) => ({
          ...prev,
          totalStationsStopped: prev.totalStationsStopped + 1,
          precisionStopsCount:
            evalResult.grade === 'PERFECT' ? prev.precisionStopsCount + 1 : prev.precisionStopsCount,
          onTimeStopsCount:
            Math.abs(evalResult.onTimeDeltaSec) <= 20 ? prev.onTimeStopsCount + 1 : prev.onTimeStopsCount,
        }));
      },
      onDistanceTick: (deltaKm, inRain) => {
        commitSave((prev) => ({
          ...prev,
          totalKm: prev.totalKm + deltaKm,
          rainKm: inRain ? prev.rainKm + deltaKm : prev.rainKm,
        }));
      },
      onRunFinished: (summary, missionId) => {
        setRunResult(summary);
        commitSave((prev) => {
          const satShift =
            FARE_POLICY_META[prev.tycoon.farePolicy].satisfactionDelta +
            (summary.comfortPercent >= 88 ? 2 : -1) +
            (prev.tycoon.escalatorLevel > 2 ? 1 : 0);
          const nextSat = Math.max(30, Math.min(100, prev.tycoon.stationSatisfaction + satShift));
          return {
            ...prev,
            walletTaka: prev.walletTaka + summary.earnedTaka,
            xp: prev.xp + summary.earnedXp,
            completedMissions:
              missionId && !prev.completedMissions.includes(missionId)
                ? [...prev.completedMissions, missionId]
                : prev.completedMissions,
            bestStops: Math.max(prev.bestStops, summary.perfectStops),
            tycoon: {
              ...prev.tycoon,
              rapidPassRiders: prev.tycoon.rapidPassRiders + summary.rapidPassUsed,
              sjtRiders: prev.tycoon.sjtRiders + summary.sjtUsed,
              totalFareRevenue: prev.tycoon.totalFareRevenue + summary.fareRevenueTaka,
              totalAncillaryRevenue: prev.tycoon.totalAncillaryRevenue + summary.ancillaryRevenueTaka,
              totalOperatingCost: prev.tycoon.totalOperatingCost + summary.operatingCostTaka,
              stationSatisfaction: nextSat,
            },
          };
        });
      },
    });

    engineRef.current = engine;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const eng = engineRef.current;
      if (!eng) return;

      if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        eng.stepNotch(1);
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        eng.stepNotch(-1);
      } else if (e.code === 'KeyE') {
        eng.setEBrake(true);
      } else if (e.code === 'KeyH') {
        eng.setHorn(true);
      } else if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        eng.toggleDoors();
      } else if (e.code === 'KeyC' && !e.repeat) {
        eng.cycleCamera();
      } else if (e.code === 'KeyL' && !e.repeat) {
        eng.toggleHeadlights();
      } else if (e.code === 'KeyI' && !e.repeat) {
        eng.toggleCabinLights();
      } else if (e.code === 'KeyG' && !e.repeat) {
        eng.toggleAto();
      } else if (e.code === 'KeyA' && !e.repeat) {
        eng.triggerManualAnnouncement();
      } else if (e.code === 'KeyU' && !e.repeat) {
        setHudHidden((h) => !h);
      } else if (e.code === 'KeyF' && !e.repeat) {
        eng.engageSand();
      } else if (e.code === 'KeyR' && !e.repeat) {
        eng.toggleWipers();
      } else if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
        setHud((curr) => {
          if (curr?.screen === 'playing') eng.setPaused(true);
          else if (curr?.screen === 'paused') eng.setPaused(false);
          return curr;
        });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const eng = engineRef.current;
      if (!eng) return;
      if (e.code === 'KeyE') eng.setEBrake(false);
      if (e.code === 'KeyH') eng.setHorn(false);
    };

    const onBlur = () => {
      engineRef.current?.setEBrake(false);
      engineRef.current?.setHorn(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      engine.dispose();
      engineRef.current = null;
    };
  }, [commitSave]);

  const handleStartQuickDrive = () => {
    setRunResult(null);
    setStopToast(null);
    engineRef.current?.startQuickDrive();
    lastMissionRef.current = null;
  };

  const handleStartMission = (mission: MissionDef) => {
    setRunResult(null);
    setStopToast(null);
    lastMissionRef.current = { type: 'mission', mission };
    engineRef.current?.startMission(mission);
  };

  const handleStartFreeDrive = (
    startIdx: number,
    weather: WeatherPreset,
    pattern: ServicePattern = 'local'
  ) => {
    setRunResult(null);
    setStopToast(null);
    lastMissionRef.current = { type: 'free', startIdx, weather, pattern };
    engineRef.current?.startFreeDrive(startIdx, weather, pattern);
  };

  const handleRetryRun = () => {
    setRunResult(null);
    setStopToast(null);
    const last = lastMissionRef.current;
    if (last?.type === 'mission') {
      engineRef.current?.startMission(last.mission);
    } else if (last?.type === 'free') {
      engineRef.current?.startFreeDrive(last.startIdx, last.weather, last.pattern);
    } else {
      engineRef.current?.startQuickDrive();
    }
  };

  const handleBuyUpgrade = (key: 'braking' | 'acceleration' | 'headlights') => {
    commitSave((prev) => {
      const lvl = prev.upgrades[key];
      if (lvl >= 5) return prev;
      const cost = UPGRADE_PRICES[lvl];
      if (prev.walletTaka < cost) return prev;
      return {
        ...prev,
        walletTaka: prev.walletTaka - cost,
        upgrades: { ...prev.upgrades, [key]: lvl + 1 },
      };
    });
  };

  const handleSelectOrBuyLivery = (id: LiveryId) => {
    const train = getLiveryById(id);
    commitSave((prev) => {
      if (prev.ownedLiveries.includes(id)) {
        return { ...prev, equippedLivery: id };
      }
      if (prev.walletTaka < train.price) return prev;
      return {
        ...prev,
        walletTaka: prev.walletTaka - train.price,
        ownedLiveries: [...prev.ownedLiveries, id],
        equippedLivery: id,
      };
    });
  };

  const handleSelectOrBuyHorn = (id: HornStyleId) => {
    const horn = getHornById(id);
    commitSave((prev) => {
      if (prev.ownedHorns.includes(id)) {
        return { ...prev, equippedHorn: id };
      }
      if (prev.walletTaka < horn.price) return prev;
      return {
        ...prev,
        walletTaka: prev.walletTaka - horn.price,
        ownedHorns: [...prev.ownedHorns, id],
        equippedHorn: id,
      };
    });
  };

  const handlePreviewHorn = (id: HornStyleId) => {
    engineRef.current?.previewHorn(id);
  };

  const handleClaimChallenge = (challengeId: string) => {
    const ch = DAILY_CHALLENGES.find((c) => c.id === challengeId);
    if (!ch) return;
    commitSave((prev) => {
      if (prev.claimedChallenges.includes(challengeId)) return prev;
      return {
        ...prev,
        walletTaka: prev.walletTaka + ch.rewardTaka,
        claimedChallenges: [...prev.claimedChallenges, challengeId],
      };
    });
  };

  const handleUpdateSettings = (patch: Partial<PlayerSave['settings']>) => {
    commitSave((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const handleBuyFleetTrain = () => {
    commitSave((prev) => {
      if (prev.tycoon.fleetCount >= MAX_FLEET_SIZE) return prev;
      const cost = FLEET_TRAIN_PRICES[prev.tycoon.fleetCount];
      if (prev.walletTaka < cost) return prev;
      return {
        ...prev,
        walletTaka: prev.walletTaka - cost,
        tycoon: {
          ...prev.tycoon,
          fleetCount: prev.tycoon.fleetCount + 1,
          lastDispatchTickMs: Date.now(),
        },
      };
    });
  };

  const handleUpgradeTycoon = (
    key: 'afcGateLevel' | 'escalatorLevel' | 'retailShopLevel' | 'adScreenLevel'
  ) => {
    commitSave((prev) => {
      const lvl = prev.tycoon[key];
      if (lvl >= 5) return prev;
      const cost = TYCOON_UPGRADE_PRICES[lvl];
      if (prev.walletTaka < cost) return prev;
      const satBoost = key === 'escalatorLevel' || key === 'afcGateLevel' ? 3 : 1;
      return {
        ...prev,
        walletTaka: prev.walletTaka - cost,
        tycoon: {
          ...prev.tycoon,
          [key]: lvl + 1,
          stationSatisfaction: Math.min(100, prev.tycoon.stationSatisfaction + satBoost),
        },
      };
    });
  };

  const handleSetFarePolicy = (policy: FarePolicy) => {
    commitSave((prev) => ({
      ...prev,
      tycoon: {
        ...prev.tycoon,
        farePolicy: policy,
      },
    }));
  };

  const handleClaimDispatchIncome = () => {
    commitSave((prev) => {
      const payout = prev.tycoon.unclaimedDispatchTaka;
      if (payout <= 0) return prev;
      return {
        ...prev,
        walletTaka: prev.walletTaka + payout,
        tycoon: {
          ...prev.tycoon,
          totalFareRevenue: prev.tycoon.totalFareRevenue + payout,
          unclaimedDispatchTaka: 0,
          lastDispatchTickMs: Date.now(),
        },
      };
    });
  };

  // Gentle live passive revenue tick for AI-dispatched MRT fleet trains
  useEffect(() => {
    const id = window.setInterval(() => {
      const curr = saveRef.current;
      if (curr.tycoon.fleetCount <= 1) return;
      const perMin = getFleetPassivePerMin(curr.tycoon);
      const tickGain = Math.max(10, Math.round(perMin / 6)); // Every 10 seconds
      commitSave((prev) => ({
        ...prev,
        tycoon: {
          ...prev.tycoon,
          unclaimedDispatchTaka: prev.tycoon.unclaimedDispatchTaka + tickGain,
          lastDispatchTickMs: Date.now(),
        },
      }));
    }, 10000);
    return () => window.clearInterval(id);
  }, [commitSave]);

  const handleResetSave = () => {
    commitSave(() => structuredClone(DEFAULT_SAVE));
  };

  const isMenu = !hud || hud.screen === 'menu';

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#05110E]">
      {/* Isolated WebGL canvas mount container (never re-rendered by HUD state changes) */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {isMenu ? (
        <MenuOverlay
          save={save}
          activeWeather={hud?.weather ?? save.settings.defaultWeather}
          onStartQuickDrive={handleStartQuickDrive}
          onStartMission={handleStartMission}
          onStartFreeDrive={handleStartFreeDrive}
          onPreviewWeather={(w) => engineRef.current?.applyWeather(w)}
          onApplyEnvironment={(tod: TimeOfDayPreset, cond: WeatherCondition) =>
            engineRef.current?.applyEnvironment(tod, cond)
          }
          onPreviewClip={(key: string) => engineRef.current?.previewAnnouncementClip(key)}
          onInvalidateCustomAudio={(key?: string) => engineRef.current?.invalidateCustomAudioCache(key)}
          onBuyUpgrade={handleBuyUpgrade}
          onSelectOrBuyLivery={handleSelectOrBuyLivery}
          onSelectOrBuyHorn={handleSelectOrBuyHorn}
          onPreviewHorn={handlePreviewHorn}
          onSetShowcase={(active, previewTrainId) => engineRef.current?.setShowcaseMode(active, previewTrainId)}
          onBuyFleetTrain={handleBuyFleetTrain}
          onUpgradeTycoon={handleUpgradeTycoon}
          onSetFarePolicy={handleSetFarePolicy}
          onClaimDispatchIncome={handleClaimDispatchIncome}
          onClaimChallenge={handleClaimChallenge}
          onUpdateSettings={handleUpdateSettings}
          onResetSave={handleResetSave}
        />
      ) : (
        <HudOverlay
          hud={hud}
          save={save}
          walletTaka={save.walletTaka}
          controlMode={save.settings.controlMode}
          muted={save.settings.muted}
          hudHidden={hudHidden}
          stopToast={stopToast}
          runResult={runResult}
          onSetNotch={(n: NotchValue) => engineRef.current?.setNotch(n)}
          onStepNotch={(d: number) => engineRef.current?.stepNotch(d)}
          onCasualThrottle={(v: number) => engineRef.current?.setCasualThrottle(v)}
          onToggleDirection={() => engineRef.current?.toggleDirection()}
          onSetDirection={(d: DirectionMode) => engineRef.current?.setDirection(d)}
          onToggleAto={() => engineRef.current?.toggleAto()}
          onSetEBrake={(a: boolean) => engineRef.current?.setEBrake(a)}
          onToggleDoors={() => engineRef.current?.toggleDoors()}
          onTogglePantograph={() => engineRef.current?.togglePantograph()}
          onEngageSand={() => engineRef.current?.engageSand()}
          onTriggerPa={() => engineRef.current?.triggerManualAnnouncement()}
          onSetHorn={(a: boolean) => engineRef.current?.setHorn(a)}
          onSetCamera={(m: CameraMode) => engineRef.current?.setCameraMode(m)}
          onResetCamera={() => engineRef.current?.resetCameraLook()}
          onWalkCabin={(dz: number) => engineRef.current?.walkCabin(dz)}
          onToggleHeadlights={() => engineRef.current?.toggleHeadlights()}
          onToggleCabinLights={() => engineRef.current?.toggleCabinLights()}
          onToggleWipers={() => engineRef.current?.toggleWipers()}
          onToggleHudHidden={() => setHudHidden((h) => !h)}
          onSelectWeather={(w: WeatherPreset) => engineRef.current?.applyWeather(w)}
          onApplyEnvironment={(tod: TimeOfDayPreset, cond: WeatherCondition) =>
            engineRef.current?.applyEnvironment(tod, cond)
          }
          onUpdateSettings={handleUpdateSettings}
          onPreviewClip={(key: string) => engineRef.current?.previewAnnouncementClip(key)}
          onInvalidateCustomAudio={(key?: string) => engineRef.current?.invalidateCustomAudioCache(key)}
          onResetSave={handleResetSave}
          onToggleMute={() => handleUpdateSettings({ muted: !save.settings.muted })}
          onPauseToggle={() => engineRef.current?.setPaused(hud.screen === 'playing')}
          onReturnMenu={() => {
            setHudHidden(false);
            setRunResult(null);
            setStopToast(null);
            engineRef.current?.returnToMenu();
          }}
          onRetryRun={handleRetryRun}
        />
      )}
    </div>
  );
}
