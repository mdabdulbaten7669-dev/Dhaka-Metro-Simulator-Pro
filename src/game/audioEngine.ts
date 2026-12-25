import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import type { AnnouncementItem, AnnouncementLang, StationDef } from './types';

/**
 * Smooth CWR (Continuous Welded Rail) Web Audio + Native Android / Web Bilingual Female PA Engine.
 * - Eliminates harsh "kot-kot" joint knocking so the MRT Line-6 train glides realistically.
 * - Uses native Android Java TextToSpeech via @capacitor-community/text-to-speech inside APK builds
 *   so Bangla + English announcements actually speak offline on Android phones.
 * - Uses server-side female Bangla (Kore) & English (Zephyr) voices routed through a metro PA
 *   reverb/compressor chain on web builds, with seamless female SpeechSynthesis fallback.
 */
export class MetroAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientBusGain: GainNode | null = null;

  // Metro PA Acoustic Speaker Chain
  private paInputGain: GainNode | null = null;
  private activePaSource: AudioBufferSourceNode | null = null;
  private paBufferCache = new Map<string, AudioBuffer>();
  private paInflightCache = new Map<string, Promise<AudioBuffer | null>>();

  // Continuous traction inverter nodes (smooth sinusoidal VVVF hum)
  private vvvfOsc1: OscillatorNode | null = null;
  private vvvfOsc2: OscillatorNode | null = null;
  private vvvfGain: GainNode | null = null;
  private vvvfFilter: BiquadFilterNode | null = null;

  // Smooth aerodynamic rail glide & ambient rain
  private rumbleGain: GainNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;

  // Horn nodes
  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private initialized = false;
  private muted = false;
  private volume = 0.85;
  private announcementsEnabled = true;
  private announcementLang: AnnouncementLang = 'both';
  private serverTtsAvailable = true;
  private readonly isNativeAndroid = Capacitor.isNativePlatform();

  private lastSoftSeamTime = 0;
  private wasBrakingHard = false;
  private paDucking = false;

  // Voice caches (Web + Native)
  private voices: SpeechSynthesisVoice[] = [];
  private nativeVoices: Array<{ lang: string; name: string; index: number }> = [];
  private nativeVoicesLoaded = false;

  private announcementSeq = 0;
  private clearBannerTimer: number | null = null;
  private speakQueueTimer: number | null = null;
  private onAnnouncementCallback: ((item: AnnouncementItem | null) => void) | null = null;

  // Bundled offline studio assets (public/audio/pa & public/audio/sfx)
  private offlinePaFiles = new Set<string>();
  private offlineManifestLoaded = false;
  private sfxBuffers = new Map<string, AudioBuffer>();
  private sfxLoaded = false;
  private sfxCwrGain: GainNode | null = null;
  private sfxRainGain: GainNode | null = null;
  private sfxAmbientGain: GainNode | null = null;
  private sfxHornGain: GainNode | null = null;
  private sfxLoopsStarted = false;

  constructor() {
    this.initVoices();
    void this.loadOfflinePaManifest();
    if (this.isNativeAndroid) {
      this.serverTtsAvailable = false; // Standalone APK uses bundled studio WAVs + native Android TTS fallback
      void this.initNativeVoices();
    }
  }

  private async loadOfflinePaManifest(): Promise<void> {
    if (this.offlineManifestLoaded) return;
    this.offlineManifestLoaded = true;
    try {
      const res = await fetch('./audio/pa/manifest.json');
      if (!res.ok) return;
      const list = (await res.json()) as string[];
      if (Array.isArray(list)) {
        list.forEach((f) => this.offlinePaFiles.add(f));
      }
    } catch {
      // Ignore if manifest missing
    }
  }

  private async preloadSfxBuffers(): Promise<void> {
    if (this.sfxLoaded || !this.ctx || !this.ambientBusGain || !this.masterGain) return;
    this.sfxLoaded = true;
    const files = [
      'cwr_glide.wav',
      'monsoon_rain.wav',
      'dhaka_ambient.wav',
      'pa_chime.wav',
      'door_open_chime.wav',
      'door_close_chime.wav',
      'brake_hiss.wav',
      'mrt_horn.wav',
    ];
    await Promise.all(
      files.map(async (f) => {
        if (!this.ctx) return;
        try {
          const res = await fetch(`./audio/sfx/${f}`);
          if (!res.ok) return;
          const ab = await res.arrayBuffer();
          const buf = await this.ctx.decodeAudioData(ab.slice(0));
          this.sfxBuffers.set(f, buf);
        } catch {
          // Keep procedural fallback if decode fails
        }
      })
    );
    this.startStereoSfxLoops();
  }

  private startStereoSfxLoops(): void {
    if (this.sfxLoopsStarted || !this.ctx || !this.ambientBusGain || !this.masterGain) return;
    this.sfxLoopsStarted = true;
    const attachLoop = (key: string, dest: AudioNode): GainNode | null => {
      const buf = this.sfxBuffers.get(key);
      if (!buf || !this.ctx) return null;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(dest);
      src.start();
      return g;
    };
    this.sfxCwrGain = attachLoop('cwr_glide.wav', this.ambientBusGain);
    this.sfxRainGain = attachLoop('monsoon_rain.wav', this.ambientBusGain);
    this.sfxAmbientGain = attachLoop('dhaka_ambient.wav', this.ambientBusGain);
    this.sfxHornGain = attachLoop('mrt_horn.wav', this.masterGain);
  }

  private playOneShotSfx(key: string, gainLevel: number, toPaBus = false): boolean {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return false;
    const buf = this.sfxBuffers.get(key);
    if (!buf) return false;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = gainLevel;
      src.connect(g);
      g.connect(toPaBus && this.paInputGain ? this.paInputGain : this.masterGain);
      src.start();
      return true;
    } catch {
      return false;
    }
  }

  public setAnnouncementListener(cb: (item: AnnouncementItem | null) => void): void {
    this.onAnnouncementCallback = cb;
  }

  private async initNativeVoices(): Promise<void> {
    if (this.nativeVoicesLoaded) return;
    try {
      const res = await TextToSpeech.getSupportedVoices();
      this.nativeVoices = (res.voices || []).map((v, index) => ({
        lang: (v.lang || '').toLowerCase(),
        name: (v.name || '').toLowerCase(),
        index,
      }));
      this.nativeVoicesLoaded = true;
    } catch {
      this.nativeVoicesLoaded = false;
    }
  }

  private pickNativeFemaleVoice(langPrefix: 'bn' | 'en'): { lang: string; voice?: number } | null {
    const targetLang = langPrefix === 'bn' ? 'bn-BD' : 'en-GB';
    if (!this.nativeVoices.length) {
      return { lang: targetLang };
    }
    const femaleHints = ['female', 'woman', 'bn-bd-x-ban', 'en-gb-x-gba', 'en-gb-x-gbc', 'en-in-x-ena', 'en-in-x-enc', 'en-us-x-sfg', 'en-us-x-iog', 'samantha', 'zira', 'karen', 'neerja', 'nabanita', 'tanisha', 'priya'];
    let best: { lang: string; name: string; index: number } | null = null;
    let bestScore = -100;
    for (const v of this.nativeVoices) {
      if (langPrefix === 'bn' && !v.lang.startsWith('bn')) continue;
      if (langPrefix === 'en' && !v.lang.startsWith('en')) continue;
      let score = 0;
      if (femaleHints.some((h) => v.name.includes(h))) score += 18;
      if (/\b(male|pradeep|bashkar|david|george|rishi)\b/.test(v.name)) score -= 25;
      if (langPrefix === 'bn' && v.lang === 'bn-bd') score += 12;
      if (langPrefix === 'bn' && v.lang === 'bn-in') score += 8;
      if (langPrefix === 'en' && v.lang === 'en-gb') score += 12;
      if (langPrefix === 'en' && v.lang === 'en-in') score += 10;
      if (langPrefix === 'en' && v.lang === 'en-us') score += 8;
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    if (!best) {
      return langPrefix === 'bn' ? { lang: 'bn-BD' } : { lang: 'en-GB' };
    }
    return { lang: best.lang, voice: best.index };
  }

  private initVoices(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const refresh = () => {
      try {
        this.voices = window.speechSynthesis.getVoices();
      } catch {
        this.voices = [];
      }
    };
    refresh();
    try {
      window.speechSynthesis.addEventListener('voiceschanged', refresh);
    } catch {
      window.speechSynthesis.onvoiceschanged = refresh;
    }
  }

  private pickFemaleVoice(langPrefix: 'bn' | 'en'): SpeechSynthesisVoice | null {
    if (!this.voices.length) return null;
    const femaleHints = [
      'female',
      'woman',
      'zira',
      'samantha',
      'victoria',
      'karen',
      'moira',
      'tessa',
      'veena',
      'susan',
      'hazel',
      'libby',
      'sonia',
      'aria',
      'jenny',
      'natasha',
      'nabanita',
      'tanisha',
      'priya',
      'heera',
      'kalpana',
      'neerja',
    ];
    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -100;
    for (const v of this.voices) {
      const name = v.name.toLowerCase();
      const lang = v.lang.toLowerCase();
      if (langPrefix === 'bn' && !lang.startsWith('bn')) continue;
      if (langPrefix === 'en' && !lang.startsWith('en')) continue;
      let score = 0;
      if (femaleHints.some((h) => name.includes(h))) score += 20;
      if (/\b(male|david|mark|george|rishi|pradeep|bashkar|man)\b/.test(name)) score -= 30;
      if (name.includes('natural') || name.includes('neural') || name.includes('google')) score += 6;
      if (langPrefix === 'bn') {
        if (lang === 'bn-bd') score += 15;
        else if (lang === 'bn-in') score += 12;
      } else {
        if (lang === 'en-gb') score += 14;
        else if (lang === 'en-in') score += 12;
        else if (lang === 'en-us') score += 10;
      }
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  private createMetroReverbImpulse(ctx: AudioContext): AudioBuffer {
    const duration = 0.28;
    const length = Math.floor(ctx.sampleRate * duration);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 3.0);
        const early =
          i === Math.floor(ctx.sampleRate * 0.022) || i === Math.floor(ctx.sampleRate * 0.046) ? 0.45 : 0;
        data[i] = ((Math.random() * 2 - 1) * 0.42 + early) * env;
      }
    }
    return impulse;
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      master.connect(ctx.destination);
      this.masterGain = master;

      const ambientBus = ctx.createGain();
      ambientBus.gain.value = 1.0;
      ambientBus.connect(master);
      this.ambientBusGain = ambientBus;

      // Metro PA speaker chain
      const paInput = ctx.createGain();
      paInput.gain.value = 1.05;
      const paHighpass = ctx.createBiquadFilter();
      paHighpass.type = 'highpass';
      paHighpass.frequency.value = 210;
      const paLowpass = ctx.createBiquadFilter();
      paLowpass.type = 'lowpass';
      paLowpass.frequency.value = 5400;
      const paPresence = ctx.createBiquadFilter();
      paPresence.type = 'peaking';
      paPresence.frequency.value = 2200;
      paPresence.gain.value = 2.2;
      const paComp = ctx.createDynamicsCompressor();
      paComp.threshold.value = -18;
      paComp.ratio.value = 3.5;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.88;
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.14;
      const convolver = ctx.createConvolver();
      convolver.buffer = this.createMetroReverbImpulse(ctx);

      paInput.connect(paHighpass);
      paHighpass.connect(paLowpass);
      paLowpass.connect(paPresence);
      paPresence.connect(paComp);
      paComp.connect(dryGain);
      dryGain.connect(master);
      paComp.connect(convolver);
      convolver.connect(wetGain);
      wetGain.connect(master);
      this.paInputGain = paInput;

      // Smooth pink-ish noise buffer (avoids harsh crackling)
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99 * b0 + white * 0.08;
        b1 = 0.92 * b1 + white * 0.18;
        output[i] = (b0 + b1) * 0.65;
      }
      this.noiseBuffer = noiseBuf;

      // Pure, silky VVVF sinusoidal traction hum (NO harsh buzzing/clicking!)
      const vvvfFilter = ctx.createBiquadFilter();
      vvvfFilter.type = 'lowpass';
      vvvfFilter.frequency.value = 950;
      vvvfFilter.Q.value = 0.9;

      const vvvfGain = ctx.createGain();
      vvvfGain.gain.value = 0.0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.value = 180;

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.value = 360;

      const osc2SubGain = ctx.createGain();
      osc2SubGain.gain.value = 0.28;

      osc1.connect(vvvfFilter);
      osc2.connect(osc2SubGain);
      osc2SubGain.connect(vvvfFilter);
      vvvfFilter.connect(vvvfGain);
      vvvfGain.connect(ambientBus);

      osc1.start();
      osc2.start();

      this.vvvfOsc1 = osc1;
      this.vvvfOsc2 = osc2;
      this.vvvfFilter = vvvfFilter;
      this.vvvfGain = vvvfGain;

      // Smooth Continuous Welded Rail wind/rolling glide (filtered pink noise)
      const rumbleSource = ctx.createBufferSource();
      rumbleSource.buffer = noiseBuf;
      rumbleSource.loop = true;

      const rumbleFilter = ctx.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.value = 115;

      const rumbleGain = ctx.createGain();
      rumbleGain.gain.value = 0;

      rumbleSource.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);
      rumbleGain.connect(ambientBus);
      rumbleSource.start();

      this.rumbleFilter = rumbleFilter;
      this.rumbleGain = rumbleGain;

      // Monsoon rain ambience
      const rainSource = ctx.createBufferSource();
      rainSource.buffer = noiseBuf;
      rainSource.loop = true;

      const rainFilter = ctx.createBiquadFilter();
      rainFilter.type = 'bandpass';
      rainFilter.frequency.value = 1450;
      rainFilter.Q.value = 0.5;

      const rainGain = ctx.createGain();
      rainGain.gain.value = 0;

      rainSource.connect(rainFilter);
      rainFilter.connect(rainGain);
      rainGain.connect(ambientBus);
      rainSource.start();

      this.rainFilter = rainFilter;
      this.rainGain = rainGain;

      // Two-tone MRT Horn
      const hornGain = ctx.createGain();
      hornGain.gain.value = 0;

      const hornFilter = ctx.createBiquadFilter();
      hornFilter.type = 'lowpass';
      hornFilter.frequency.value = 1100;

      const hornOsc1 = ctx.createOscillator();
      hornOsc1.type = 'sawtooth';
      hornOsc1.frequency.value = 311.13; // Eb4

      const hornOsc2 = ctx.createOscillator();
      hornOsc2.type = 'sawtooth';
      hornOsc2.frequency.value = 392.0; // G4

      hornOsc1.connect(hornFilter);
      hornOsc2.connect(hornFilter);
      hornFilter.connect(hornGain);
      hornGain.connect(master);

      hornOsc1.start();
      hornOsc2.start();

      this.hornOsc1 = hornOsc1;
      this.hornOsc2 = hornOsc2;
      this.hornGain = hornGain;

      this.initialized = true;
      void this.preloadSfxBuffers();
    } catch {
      // Audio context unavailable
    }
  }

  public setConfig(
    muted: boolean,
    volume: number,
    announcements: boolean,
    lang: AnnouncementLang = 'both'
  ): void {
    this.muted = muted;
    this.volume = Math.max(0, Math.min(1, volume));
    this.announcementsEnabled = announcements;
    this.announcementLang = lang;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
    if (muted || !announcements) {
      this.stopCurrentPa();
    }
  }

  private setDucking(active: boolean): void {
    this.paDucking = active;
    if (this.ambientBusGain && this.ctx) {
      this.ambientBusGain.gain.setTargetAtTime(active ? 0.28 : 1.0, this.ctx.currentTime, active ? 0.12 : 0.35);
    }
  }

  private stopCurrentPa(): void {
    if (this.speakQueueTimer) {
      window.clearTimeout(this.speakQueueTimer);
      this.speakQueueTimer = null;
    }
    if (this.activePaSource) {
      try {
        this.activePaSource.onended = null;
        this.activePaSource.stop();
        this.activePaSource.disconnect();
      } catch {
        // already stopped
      }
      this.activePaSource = null;
    }
    if (this.isNativeAndroid) {
      void TextToSpeech.stop().catch(() => {});
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.setDucking(false);
  }

  public update(
    speedKmh: number,
    throttleForce: number,
    eBrake: boolean,
    isRaining: boolean,
    inInterior: boolean,
    isPlaying: boolean
  ): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const absSpeed = Math.abs(speedKmh);

    if (!isPlaying) {
      this.vvvfGain?.gain.setTargetAtTime(0, now, 0.1);
      this.rumbleGain?.gain.setTargetAtTime(0, now, 0.1);
      this.rainGain?.gain.setTargetAtTime(isRaining && !this.muted ? 0.04 : 0, now, 0.25);
      return;
    }

    const cabDamp = inInterior ? 0.56 : 0.92;

    // 1. Silky Japanese-style VVVF inverter harmonic glide (ZERO harsh buzz!)
    let vvvfFreq = 165;
    if (absSpeed < 16) {
      vvvfFreq = 165 + absSpeed * 9.5;
    } else if (absSpeed < 34) {
      vvvfFreq = 315 + (absSpeed - 16) * 14;
    } else {
      vvvfFreq = 565 + Math.min(280, (absSpeed - 34) * 5.2);
    }

    const effort = Math.max(Math.abs(throttleForce), eBrake ? 0.8 : 0);
    const vvvfTarget = absSpeed > 0.6 ? Math.min(0.055, (0.01 + effort * 0.036) * cabDamp) : 0;
    this.vvvfOsc1?.frequency.setTargetAtTime(vvvfFreq, now, 0.09);
    this.vvvfOsc2?.frequency.setTargetAtTime(vvvfFreq * 1.498, now, 0.09);
    this.vvvfFilter?.frequency.setTargetAtTime(Math.min(1400, vvvfFreq * 1.65), now, 0.1);
    this.vvvfGain?.gain.setTargetAtTime(vvvfTarget, now, 0.12);

    // 2. Smooth Continuous Welded Rail rolling air-glide (real stereo WAV if loaded, fallback pink noise)
    const rumbleTarget = absSpeed > 0.5 ? Math.min(0.16, (absSpeed / 90) * 0.14 * cabDamp) : 0;
    if (this.sfxCwrGain) {
      this.sfxCwrGain.gain.setTargetAtTime(rumbleTarget * 1.45, now, 0.16);
      this.rumbleGain?.gain.setTargetAtTime(0, now, 0.16);
    } else {
      this.rumbleFilter?.frequency.setTargetAtTime(85 + absSpeed * 2.1, now, 0.15);
      this.rumbleGain?.gain.setTargetAtTime(rumbleTarget, now, 0.15);
    }

    // Subtle elevated Dhaka ambient bed when cruising slowly or parked at stations
    if (this.sfxAmbientGain) {
      const ambLevel = isRaining ? 0.02 : inInterior ? 0.035 : 0.085;
      this.sfxAmbientGain.gain.setTargetAtTime(ambLevel, now, 0.25);
    }

    // 3. Occasional very soft low cushioned expansion-joint pulse (NO kot-kot knocking!)
    if (absSpeed > 32 && !this.paDucking) {
      const interval = Math.max(1.35, 62.0 / Math.max(absSpeed, 32));
      if (now - this.lastSoftSeamTime >= interval) {
        this.lastSoftSeamTime = now;
        this.triggerSoftExpansionHum(Math.min(1, absSpeed / 90) * cabDamp);
      }
    }

    // 4. Pneumatic brake hiss edge
    const brakingHard = (throttleForce < -0.58 || eBrake) && absSpeed > 3;
    if (brakingHard && !this.wasBrakingHard) {
      this.playBrakeHiss(eBrake ? 0.42 : 0.18);
    }
    this.wasBrakingHard = brakingHard;

    // 5. Monsoon rain ambience (real stereo WAV if loaded)
    const rainTarget = isRaining ? (inInterior ? 0.09 : 0.18) : 0;
    if (this.sfxRainGain) {
      this.sfxRainGain.gain.setTargetAtTime(rainTarget, now, 0.25);
      this.rainGain?.gain.setTargetAtTime(0, now, 0.25);
    } else {
      this.rainFilter?.frequency.setTargetAtTime(inInterior ? 980 : 1650, now, 0.25);
      this.rainGain?.gain.setTargetAtTime(rainTarget * 0.55, now, 0.25);
    }
  }

  public setHorn(active: boolean): void {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.sfxHornGain) {
      this.sfxHornGain.gain.setTargetAtTime(active ? 0.58 : 0, now, active ? 0.025 : 0.09);
      this.hornGain?.gain.setTargetAtTime(0, now, 0.04);
      return;
    }
    if (!this.hornGain) return;
    this.hornGain.gain.setTargetAtTime(active ? 0.22 : 0, now, active ? 0.025 : 0.08);
    if (active) {
      this.hornOsc1?.frequency.setValueAtTime(311.13, now);
      this.hornOsc2?.frequency.setValueAtTime(392.0, now);
    }
  }

  public playCardTapBeep(isRapidPass = true): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = isRapidPass ? [1174.66, 1567.98] : [987.77];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);
      gain.gain.setValueAtTime(0.001, now + idx * 0.075);
      gain.gain.linearRampToValueAtTime(0.045, now + idx * 0.075 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.075 + 0.09);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.1);
    });
  }

  public playTaskCompleteChime(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [587.33, 880, 1174.66].forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.linearRampToValueAtTime(0.09, now + idx * 0.09 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.35);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.38);
    });
  }

  public playDoorChime(opening: boolean): void {
    this.unlock();
    if (this.playOneShotSfx(opening ? 'door_open_chime.wav' : 'door_close_chime.wav', 0.45, false)) {
      return;
    }
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = opening ? [523.25, 659.25, 783.99] : [783.99, 659.25, 523.25, 523.25];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      gain.gain.setValueAtTime(0.001, now + i * 0.16);
      gain.gain.linearRampToValueAtTime(0.13, now + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.36);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.38);
    });
  }

  public playPaChime(): void {
    this.unlock();
    if (this.playOneShotSfx('pa_chime.wav', 0.48, true)) {
      return;
    }
    if (!this.ctx || !this.masterGain || this.muted) return;
    const target = this.paInputGain ?? this.masterGain;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.15);
      gain.gain.setValueAtTime(0.001, now + i * 0.15);
      gain.gain.linearRampToValueAtTime(0.11, now + i * 0.15 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.15 + 0.52);
      osc.connect(gain);
      gain.connect(target);
      osc.start(now + i * 0.15);
      osc.stop(now + i * 0.15 + 0.56);
    });
  }

  public playPassByWhoosh(): void {
    if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(170, now + 1.15);
    filter.Q.value = 0.85;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.28);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBusGain);
    src.start(now);
    src.stop(now + 1.25);
  }

  public playNotchClick(pitchOffset = 0): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210 + pitchOffset * 16, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.04);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playBrakeHiss(intensity = 0.28): void {
    if (this.playOneShotSfx('brake_hiss.wav', Math.min(0.65, intensity * 1.15), false)) {
      return;
    }
    if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1600;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.08 * intensity, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45 + intensity * 0.35);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBusGain);
    src.start(now);
    src.stop(now + 0.9);
  }

  public playSparkCrack(): void {
    // Keep very subtle so it never sounds like harsh popping
    if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 3200;
    filter.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.018, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBusGain);
    src.start(now);
    src.stop(now + 0.05);
  }

  private async fetchPaAudioBuffer(
    text: string,
    lang: 'bn' | 'en',
    kind: AnnouncementItem['kind']
  ): Promise<AudioBuffer | null> {
    if (!this.serverTtsAvailable || !this.ctx) return null;
    const cacheKey = `${lang}:${kind}:${text}`;
    const existing = this.paBufferCache.get(cacheKey);
    if (existing) return existing;

    const inflight = this.paInflightCache.get(cacheKey);
    if (inflight) return inflight;

    const promise = (async () => {
      try {
        const res = await fetch('/api/announce', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, lang, kind }),
        });
        if (!res.ok) {
          if (res.status === 404 || res.status === 503) {
            this.serverTtsAvailable = false;
          }
          return null;
        }
        const arrayBuf = await res.arrayBuffer();
        if (!this.ctx || arrayBuf.byteLength < 64) return null;
        const decoded = await this.ctx.decodeAudioData(arrayBuf.slice(0));
        this.paBufferCache.set(cacheKey, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.paInflightCache.delete(cacheKey);
      }
    })();

    this.paInflightCache.set(cacheKey, promise);
    return promise;
  }

  /** Native Android Java TextToSpeech playback (works offline inside standalone APK!). */
  private async speakNativeAndroid(text: string, lang: 'bn' | 'en'): Promise<boolean> {
    try {
      await this.initNativeVoices();
      const picked = this.pickNativeFemaleVoice(lang);
      const targetLang = picked?.lang ?? (lang === 'bn' ? 'bn-BD' : 'en-GB');
      // If Bangla pack isn't installed on phone & we're in 'both' mode, check support safely
      if (lang === 'bn' && this.announcementLang === 'both') {
        try {
          const check = await TextToSpeech.isLanguageSupported({ lang: targetLang });
          if (!check.supported) {
            const alt = await TextToSpeech.isLanguageSupported({ lang: 'bn-IN' });
            if (!alt.supported) return false;
            await TextToSpeech.speak({
              text,
              lang: 'bn-IN',
              rate: 0.92,
              pitch: 1.08,
              volume: Math.max(0.2, Math.min(1, this.volume)),
            });
            return true;
          }
        } catch {
          // Proceed to try speaking directly
        }
      }
      await TextToSpeech.speak({
        text,
        lang: targetLang,
        voice: picked?.voice,
        rate: lang === 'bn' ? 0.92 : 0.94,
        pitch: 1.08,
        volume: Math.max(0.2, Math.min(1, this.volume)),
      });
      return true;
    } catch {
      return false;
    }
  }

  private speakFallbackFemale(text: string, lang: 'bn' | 'en', onDone: () => void): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onDone();
      return;
    }
    const voice = this.pickFemaleVoice(lang);
    if (lang === 'bn' && !voice && this.announcementLang === 'both') {
      onDone();
      return;
    }
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang === 'bn' ? voice?.lang || 'bn-BD' : voice?.lang || 'en-GB';
      if (voice) utter.voice = voice;
      utter.rate = lang === 'bn' ? 0.92 : 0.95;
      utter.pitch = 1.08;
      utter.volume = Math.min(1, this.volume * 0.95);
      utter.onend = onDone;
      utter.onerror = onDone;
      window.speechSynthesis.speak(utter);
    } catch {
      onDone();
    }
  }

  private async fetchOfflinePaBuffer(fileKey?: string): Promise<AudioBuffer | null> {
    if (!fileKey || !this.ctx) return null;
    if (this.offlineManifestLoaded && !this.offlinePaFiles.has(fileKey)) return null;
    const cacheKey = `offline:${fileKey}`;
    const existing = this.paBufferCache.get(cacheKey);
    if (existing) return existing;
    try {
      const res = await fetch(`./audio/pa/${fileKey}`);
      if (!res.ok) return null;
      const ab = await res.arrayBuffer();
      if (ab.byteLength < 1024) return null;
      const decoded = await this.ctx.decodeAudioData(ab.slice(0));
      this.paBufferCache.set(cacheKey, decoded);
      return decoded;
    } catch {
      return null;
    }
  }

  public triggerAnnouncement(
    kind: AnnouncementItem['kind'],
    textBn: string,
    textEn: string,
    minBannerMs = 9500,
    stationId?: string
  ): void {
    const seq = ++this.announcementSeq;
    const item: AnnouncementItem = {
      id: seq,
      kind,
      textBn,
      textEn,
    };

    this.onAnnouncementCallback?.(item);
    if (this.clearBannerTimer) window.clearTimeout(this.clearBannerTimer);
    this.clearBannerTimer = window.setTimeout(() => {
      if (this.announcementSeq === seq) {
        this.onAnnouncementCallback?.(null);
      }
    }, minBannerMs);

    if (!this.announcementsEnabled || this.muted) return;

    this.unlock();
    this.stopCurrentPa();
    this.setDucking(true);
    this.playPaChime();

    const fileFor = (lang: 'bn' | 'en'): string | undefined => {
      if (kind === 'welcome') return `welcome_${lang}.wav`;
      if (kind === 'door_closing') return `door_closing_${lang}.wav`;
      if (kind === 'ebrake') return `ebrake_${lang}.wav`;
      if (stationId && kind === 'next_station') return `next_${stationId}_${lang}.wav`;
      if (stationId && kind === 'arriving') return `arr_${stationId}_${lang}.wav`;
      return undefined;
    };

    const queue: Array<{ text: string; lang: 'bn' | 'en'; offlineFile?: string }> = [];
    if (this.announcementLang === 'both' || this.announcementLang === 'bn') {
      queue.push({ text: textBn, lang: 'bn', offlineFile: fileFor('bn') });
    }
    if (this.announcementLang === 'both' || this.announcementLang === 'en') {
      queue.push({ text: textEn, lang: 'en', offlineFile: fileFor('en') });
    }

    // Play bundled offline studio WAV first (works 100% offline in Android APK!), then server TTS / native TTS fallback
    const playStep = async (idx: number) => {
      if (seq !== this.announcementSeq || this.muted || !this.announcementsEnabled) {
        this.setDucking(false);
        return;
      }
      if (idx >= queue.length) {
        this.setDucking(false);
        if (this.clearBannerTimer) window.clearTimeout(this.clearBannerTimer);
        this.clearBannerTimer = window.setTimeout(() => {
          if (this.announcementSeq === seq) {
            this.onAnnouncementCallback?.(null);
          }
        }, 1200);
        return;
      }

      const entry = queue[idx];
      const advanceNext = () => {
        this.activePaSource = null;
        this.speakQueueTimer = window.setTimeout(() => {
          void playStep(idx + 1);
        }, 360);
      };

      // 1) Bundled studio female WAV (public/audio/pa/*.wav) — works offline on Android APK & Web!
      const offlineBuf = await this.fetchOfflinePaBuffer(entry.offlineFile);
      if (offlineBuf && this.ctx && this.paInputGain && seq === this.announcementSeq) {
        try {
          if (this.ctx.state === 'suspended') await this.ctx.resume();
          const src = this.ctx.createBufferSource();
          src.buffer = offlineBuf;
          src.connect(this.paInputGain);
          src.onended = advanceNext;
          this.activePaSource = src;
          src.start(0);
          return;
        } catch {
          // continue fallback
        }
      }

      // 2) Server Gemini TTS (Web only)
      const serverBuf = await this.fetchPaAudioBuffer(entry.text, entry.lang, kind);
      if (serverBuf && this.ctx && this.paInputGain && seq === this.announcementSeq) {
        try {
          if (this.ctx.state === 'suspended') await this.ctx.resume();
          const src = this.ctx.createBufferSource();
          src.buffer = serverBuf;
          src.connect(this.paInputGain);
          src.onended = advanceNext;
          this.activePaSource = src;
          src.start(0);
          return;
        } catch {
          // continue fallback
        }
      }

      // 3) Native Android TTS (offline APK fallback for remaining stations)
      if (this.isNativeAndroid && seq === this.announcementSeq) {
        const ok = await this.speakNativeAndroid(entry.text, entry.lang);
        if (ok) {
          advanceNext();
          return;
        }
      }

      // 4) Browser Web SpeechSynthesis female fallback
      this.speakFallbackFemale(entry.text, entry.lang, advanceNext);
    };

    this.speakQueueTimer = window.setTimeout(() => {
      void playStep(0);
    }, 640);
  }

  public announceWelcome(destination: StationDef): void {
    this.triggerAnnouncement(
      'welcome',
      `আসসালামু আলাইকুম। ঢাকা মেট্রোরেল এমআরটি লাইন-৬ এ আপনাকে স্বাগতম। এই ট্রেনটি ${destination.nameBn} অভিমুখে যাত্রা করবে। যাত্রা শেষে বের হওয়ার সময় অনুগ্রহ করে আপনার এমআরটি পাস অথবা র‍্যাপিড পাস পাঞ্চ করুন।`,
      `Good day, and welcome aboard Dhaka Metro Rail, MRT Line-6. This train is bound for ${destination.nameEn}. Please remember to tap your MRT Pass or Rapid Pass at the exit gates.`,
      12500
    );
  }

  public announceDoorClosing(): void {
    this.triggerAnnouncement(
      'door_closing',
      'দরজা বন্ধ হচ্ছে। অনুগ্রহ করে দরজা থেকে নিরাপদ দূরত্ব বজায় রাখুন এবং হলুদ দাগের ভেতরে দাঁড়ান।',
      'Doors closing. Please stand clear of the doors and stay behind the yellow line.',
      8500
    );
  }

  public announceStation(station: StationDef, arriving: boolean, isTerminus = false): void {
    if (isTerminus && arriving) {
      this.triggerAnnouncement(
        'terminus',
        `আমরা এখন সর্বশেষ স্টেশন ${station.nameBn} এ পৌঁছাচ্ছি। নামার সময় অনুগ্রহ করে আপনার সাথে থাকা জিনিসপত্র দেখে নিন এবং গেট পার হতে আপনার কার্ড ট্যাপ করুন। ঢাকা মেট্রোরেলে ভ্রমণের জন্য ধন্যবাদ।`,
        `We are now arriving at the terminal station, ${station.nameEn}. Please take all your belongings with you, and tap your smart card at the fare gates. Thank you for traveling with Dhaka Metro Rail.`,
        14000
      );
      return;
    }

    if (arriving) {
      this.triggerAnnouncement(
        'arriving',
        `আমরা এখন ${station.nameBn} স্টেশনে পৌঁছাচ্ছি। দরজা ডান দিকে খুলবে। নামার সময় ট্রেন ও প্ল্যাটফর্মের মধ্যকার ফাঁকা স্থান সম্পর্কে সতর্ক থাকুন।`,
        `Now arriving at ${station.nameEn} station. Doors will open on the right. Please mind the gap between the train and the platform.`,
        12000,
        station.id
      );
    } else {
      this.triggerAnnouncement(
        'next_station',
        `পরবর্তী স্টেশন, ${station.nameBn}। দরজা ডান দিকে খুলবে।`,
        `The next station is ${station.nameEn}. Doors will open on the right.`,
        9200,
        station.id
      );
    }
  }

  public announceEBrake(): void {
    this.triggerAnnouncement(
      'ebrake',
      'জরুরি ব্রেক প্রয়োগ করা হয়েছে। অনুগ্রহ করে শান্ত থাকুন এবং হাতল শক্ত করে ধরে রাখুন।',
      'Attention passengers. The emergency brake has been applied. Please remain calm and hold onto the handrails.',
      8500
    );
  }

  /** Very gentle low cushioned expansion-joint hum (replaces harsh kot-kot knocking). */
  private triggerSoftExpansionHum(strength: number): void {
    if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 110;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.015 * strength, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBusGain);
    src.start(now);
    src.stop(now + 0.1);
  }

  public dispose(): void {
    if (this.clearBannerTimer) window.clearTimeout(this.clearBannerTimer);
    this.stopCurrentPa();
    try {
      this.ctx?.close();
    } catch {
      // ignore
    }
    this.initialized = false;
    this.ctx = null;
  }
}
