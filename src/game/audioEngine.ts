import { Capacitor } from '@capacitor/core';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { getCustomAudioClip } from './customAudioStore';
import { getHornById } from './mrtData';
import type { AnnouncementItem, AnnouncementLang, HornStyleId, PaVoiceStyle, StationDef } from './types';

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
  private paMidFilter: BiquadFilterNode | null = null;
  private paLowpassFilter: BiquadFilterNode | null = null;
  private paWetGain: GainNode | null = null;
  private activePaSource: AudioBufferSourceNode | null = null;
  private paBufferCache = new Map<string, AudioBuffer>();
  private paInflightCache = new Map<string, Promise<AudioBuffer | null>>();

  // Continuous traction inverter nodes (authentic multi-harmonic GTO/IGBT VVVF hum)
  private vvvfOsc1: OscillatorNode | null = null;
  private vvvfOsc2: OscillatorNode | null = null;
  private vvvfOsc3: OscillatorNode | null = null;
  private vvvfGain: GainNode | null = null;
  private vvvfFilter: BiquadFilterNode | null = null;

  // Curve flange steel resonance & cyclic underbody air compressor
  private flangeGain: GainNode | null = null;
  private flangeFilter: BiquadFilterNode | null = null;
  private compressorOsc: OscillatorNode | null = null;
  private compressorGain: GainNode | null = null;

  // Smooth aerodynamic rail glide & ambient rain
  private rumbleGain: GainNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;

  // Horn nodes & custom horn style
  private hornOsc1: OscillatorNode | null = null;
  private hornOsc2: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;
  private hornFilter: BiquadFilterNode | null = null;
  private hornStyle: HornStyleId = 'standard';
  private hornPreviewTimer: number | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private initialized = false;
  private muted = false;
  private volume = 0.85;
  private announcementsEnabled = true;
  private announcementLang: AnnouncementLang = 'both';
  private paVoiceStyle: PaVoiceStyle = 'studio';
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

  private isMaleOrRoboticVoiceName(name: string): boolean {
    return /(^|\b)(male|man|boy|guy|pradeep|bashkar|david|mark|george|rishi|hemant|madhur|daniel|arthur|brian|oliver|andrew|alex|fred|paul|james|richard|thomas|ryan|peter|steve|john|espeak|pico|mbrola|festival|kal_diphone|bn-bd-x-bad|bn-bd-x-bam|bn-in-x-bnd|bn-in-x-bnm|en-gb-x-gbb|en-gb-x-gbd|en-gb-x-rjs|en-in-x-end|en-in-x-ene|en-us-x-iol|en-us-x-iom|en-us-x-sfg-male)(\b|_|-|$)/.test(
      name.toLowerCase()
    );
  }

  private pickNativeFemaleVoice(langPrefix: 'bn' | 'en'): { lang: string; voice?: number; verifiedFemale: boolean } | null {
    const targetLang = langPrefix === 'bn' ? 'bn-BD' : 'en-GB';
    if (!this.nativeVoices.length) {
      return { lang: targetLang, verifiedFemale: false };
    }
    const femaleHints = [
      'female',
      'woman',
      'girl',
      'bn-bd-x-ban',
      'bn-in-x-bnf',
      'en-gb-x-gba',
      'en-gb-x-gbc',
      'en-gb-x-fis',
      'en-in-x-ena',
      'en-in-x-enc',
      'en-us-x-sfg',
      'en-us-x-tpf',
      'en-us-x-iog',
      'samantha',
      'zira',
      'karen',
      'neerja',
      'nabanita',
      'tanisha',
      'priya',
      'tessa',
      'libby',
      'sonia',
    ];
    let best: { lang: string; name: string; index: number } | null = null;
    let bestScore = -100;
    let bestHasFemaleHint = false;
    for (const v of this.nativeVoices) {
      if (langPrefix === 'bn' && !v.lang.startsWith('bn')) continue;
      if (langPrefix === 'en' && !v.lang.startsWith('en')) continue;
      if (this.isMaleOrRoboticVoiceName(v.name)) continue; // Strictly reject male & robotic voices

      let score = 0;
      const hasFemaleHint = femaleHints.some((h) => v.name.includes(h));
      if (hasFemaleHint) score += 36;
      if (v.name.includes('network') || v.name.includes('neural') || v.name.includes('local')) score += 6;
      if (langPrefix === 'bn' && v.lang === 'bn-bd') score += 18;
      if (langPrefix === 'bn' && v.lang === 'bn-in') score += 10;
      if (langPrefix === 'en' && v.lang === 'en-gb') score += 14;
      if (langPrefix === 'en' && v.lang === 'en-in') score += 12;
      if (langPrefix === 'en' && v.lang === 'en-us') score += 9;
      if (score > bestScore) {
        bestScore = score;
        best = v;
        bestHasFemaleHint = hasFemaleHint;
      }
    }
    if (!best) {
      return { lang: targetLang, verifiedFemale: false };
    }
    return { lang: best.lang, voice: best.index, verifiedFemale: bestHasFemaleHint };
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
      'ava',
      'emma',
      'olivia',
    ];
    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -100;
    for (const v of this.voices) {
      const name = v.name.toLowerCase();
      const lang = v.lang.toLowerCase();
      if (langPrefix === 'bn' && !lang.startsWith('bn')) continue;
      if (langPrefix === 'en' && !lang.startsWith('en')) continue;
      if (this.isMaleOrRoboticVoiceName(name)) continue; // Hard reject male & robotic voices

      let score = 0;
      if (femaleHints.some((h) => name.includes(h))) score += 36;
      if (name.includes('natural') || name.includes('neural') || name.includes('google') || name.includes('online')) {
        score += 14;
      }
      if (langPrefix === 'bn') {
        if (lang === 'bn-bd') score += 18;
        else if (lang === 'bn-in') score += 10;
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
    return bestScore > 0 ? best : null;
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

      // Studio / Warm PA / Terminal Vocal Chain (warm acoustic clarity, zero harsh metallic ring)
      const paInput = ctx.createGain();
      paInput.gain.value = 1.1;
      const paHighpass = ctx.createBiquadFilter();
      paHighpass.type = 'highpass';
      paHighpass.frequency.value = 80;
      const paMidFilter = ctx.createBiquadFilter();
      paMidFilter.type = 'peaking';
      paMidFilter.frequency.value = 2400;
      paMidFilter.Q.value = 1.1;
      paMidFilter.gain.value = 1.5;
      const paLowpass = ctx.createBiquadFilter();
      paLowpass.type = 'lowpass';
      paLowpass.frequency.value = 14500;
      const paComp = ctx.createDynamicsCompressor();
      paComp.threshold.value = -15;
      paComp.ratio.value = 2.4;

      const paWetGain = ctx.createGain();
      paWetGain.gain.value = 0.0;
      const paConvolver = ctx.createConvolver();
      paConvolver.buffer = this.createMetroReverbImpulse(ctx);

      paInput.connect(paHighpass);
      paHighpass.connect(paMidFilter);
      paMidFilter.connect(paLowpass);
      paLowpass.connect(paComp);
      paComp.connect(master);

      // Gentle optional transit cabin acoustic reflection
      paLowpass.connect(paConvolver);
      paConvolver.connect(paWetGain);
      paWetGain.connect(master);

      this.paInputGain = paInput;
      this.paMidFilter = paMidFilter;
      this.paLowpassFilter = paLowpass;
      this.paWetGain = paWetGain;
      this.applyPaVoiceStyle();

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

      // Authentic Japanese-style multi-harmonic VVVF traction hum (smooth & melodic!)
      const vvvfFilter = ctx.createBiquadFilter();
      vvvfFilter.type = 'lowpass';
      vvvfFilter.frequency.value = 1150;
      vvvfFilter.Q.value = 1.1;

      const vvvfGain = ctx.createGain();
      vvvfGain.gain.value = 0.0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.value = 172;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 344;

      const osc3 = ctx.createOscillator();
      osc3.type = 'sine';
      osc3.frequency.value = 516;

      const osc2SubGain = ctx.createGain();
      osc2SubGain.gain.value = 0.22;

      const osc3SubGain = ctx.createGain();
      osc3SubGain.gain.value = 0.14;

      osc1.connect(vvvfFilter);
      osc2.connect(osc2SubGain);
      osc2SubGain.connect(vvvfFilter);
      osc3.connect(osc3SubGain);
      osc3SubGain.connect(vvvfFilter);
      vvvfFilter.connect(vvvfGain);
      vvvfGain.connect(ambientBus);

      osc1.start();
      osc2.start();
      osc3.start();

      this.vvvfOsc1 = osc1;
      this.vvvfOsc2 = osc2;
      this.vvvfOsc3 = osc3;
      this.vvvfFilter = vvvfFilter;
      this.vvvfGain = vvvfGain;

      // Subtle steel curve flange resonance on curved viaduct spans
      const flangeSource = ctx.createBufferSource();
      flangeSource.buffer = noiseBuf;
      flangeSource.loop = true;

      const flangeFilter = ctx.createBiquadFilter();
      flangeFilter.type = 'bandpass';
      flangeFilter.frequency.value = 2150;
      flangeFilter.Q.value = 6.5;

      const flangeGain = ctx.createGain();
      flangeGain.gain.value = 0;

      flangeSource.connect(flangeFilter);
      flangeFilter.connect(flangeGain);
      flangeGain.connect(ambientBus);
      flangeSource.start();
      this.flangeFilter = flangeFilter;
      this.flangeGain = flangeGain;

      // Soft underbody air compressor pulse when parked / charging air reservoirs
      const compOsc = ctx.createOscillator();
      compOsc.type = 'triangle';
      compOsc.frequency.value = 54;
      const compFilter = ctx.createBiquadFilter();
      compFilter.type = 'lowpass';
      compFilter.frequency.value = 140;
      const compGain = ctx.createGain();
      compGain.gain.value = 0;
      compOsc.connect(compFilter);
      compFilter.connect(compGain);
      compGain.connect(ambientBus);
      compOsc.start();
      this.compressorOsc = compOsc;
      this.compressorGain = compGain;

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
      this.hornFilter = hornFilter;

      this.initialized = true;
      void this.preloadSfxBuffers();
    } catch {
      // Audio context unavailable
    }
  }

  private applyPaVoiceStyle(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.paVoiceStyle === 'studio') {
      this.paMidFilter?.gain.setTargetAtTime(1.5, now, 0.05);
      this.paLowpassFilter?.frequency.setTargetAtTime(14500, now, 0.05);
      this.paWetGain?.gain.setTargetAtTime(0.0, now, 0.05);
    } else if (this.paVoiceStyle === 'warm_pa') {
      this.paMidFilter?.gain.setTargetAtTime(2.6, now, 0.05);
      this.paLowpassFilter?.frequency.setTargetAtTime(8600, now, 0.05);
      this.paWetGain?.gain.setTargetAtTime(0.14, now, 0.05);
    } else {
      // Crisp station terminal acoustics
      this.paMidFilter?.gain.setTargetAtTime(3.2, now, 0.05);
      this.paLowpassFilter?.frequency.setTargetAtTime(10200, now, 0.05);
      this.paWetGain?.gain.setTargetAtTime(0.24, now, 0.05);
    }
  }

  public setConfig(
    muted: boolean,
    volume: number,
    announcements: boolean,
    lang: AnnouncementLang = 'both',
    paVoiceStyle: PaVoiceStyle = 'studio'
  ): void {
    this.muted = muted;
    this.volume = Math.max(0, Math.min(1, volume));
    this.announcementsEnabled = announcements;
    this.announcementLang = lang;
    this.paVoiceStyle = paVoiceStyle;
    this.applyPaVoiceStyle();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.04);
    }
    if (muted || !announcements) {
      this.stopCurrentPa();
    }
  }

  public invalidateCustomAudioCache(customKey?: string): void {
    if (!customKey) {
      for (const k of Array.from(this.paBufferCache.keys())) {
        if (k.startsWith('custom:')) this.paBufferCache.delete(k);
      }
      return;
    }
    this.paBufferCache.delete(`custom:${customKey}`);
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
    isPlaying: boolean,
    curveFactor = 0
  ): void {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const absSpeed = Math.abs(speedKmh);

    if (!isPlaying) {
      this.vvvfGain?.gain.setTargetAtTime(0, now, 0.1);
      this.flangeGain?.gain.setTargetAtTime(0, now, 0.12);
      this.compressorGain?.gain.setTargetAtTime(0, now, 0.15);
      this.rumbleGain?.gain.setTargetAtTime(0, now, 0.1);
      this.rainGain?.gain.setTargetAtTime(isRaining && !this.muted ? 0.04 : 0, now, 0.25);
      return;
    }

    const cabDamp = inInterior ? 0.56 : 0.92;

    // 1. Multi-step Japanese MRT-6 VVVF inverter harmonic song (stepped PWM transitions)
    let vvvfFreq = 162;
    let harmonicRatio = 1.498;
    if (absSpeed < 14) {
      vvvfFreq = 162 + absSpeed * 8.5;
      harmonicRatio = 1.498;
    } else if (absSpeed < 28) {
      vvvfFreq = 281 + (absSpeed - 14) * 14.2;
      harmonicRatio = 1.333; // Subtle fourth-interval step transition
    } else if (absSpeed < 44) {
      vvvfFreq = 480 + (absSpeed - 28) * 11.5;
      harmonicRatio = 1.25;
    } else {
      vvvfFreq = 664 + Math.min(260, (absSpeed - 44) * 4.9);
      harmonicRatio = 1.498;
    }

    const effort = Math.max(Math.abs(throttleForce), eBrake ? 0.85 : 0);
    const vvvfTarget = absSpeed > 0.5 ? Math.min(0.062, (0.011 + effort * 0.04) * cabDamp) : 0;
    this.vvvfOsc1?.frequency.setTargetAtTime(vvvfFreq, now, 0.08);
    this.vvvfOsc2?.frequency.setTargetAtTime(vvvfFreq * harmonicRatio, now, 0.08);
    this.vvvfOsc3?.frequency.setTargetAtTime(vvvfFreq * 2.0, now, 0.08);
    this.vvvfFilter?.frequency.setTargetAtTime(Math.min(1650, vvvfFreq * 1.78), now, 0.1);
    this.vvvfGain?.gain.setTargetAtTime(vvvfTarget, now, 0.11);

    // 2. Smooth Continuous Welded Rail rolling air-glide
    const rumbleTarget = absSpeed > 0.5 ? Math.min(0.17, (absSpeed / 90) * 0.15 * cabDamp) : 0;
    if (this.sfxCwrGain) {
      this.sfxCwrGain.gain.setTargetAtTime(rumbleTarget * 1.45, now, 0.16);
      this.rumbleGain?.gain.setTargetAtTime(0, now, 0.16);
    } else {
      this.rumbleFilter?.frequency.setTargetAtTime(88 + absSpeed * 2.2, now, 0.15);
      this.rumbleGain?.gain.setTargetAtTime(rumbleTarget, now, 0.15);
    }

    // 3. Subtle steel curve flange shimmer on tighter viaduct bends
    const flangeTarget =
      absSpeed > 14 && curveFactor > 0.25
        ? Math.min(0.048, (curveFactor - 0.25) * 0.06 * Math.min(1, absSpeed / 65) * cabDamp)
        : 0;
    this.flangeFilter?.frequency.setTargetAtTime(1950 + absSpeed * 9, now, 0.15);
    this.flangeGain?.gain.setTargetAtTime(flangeTarget, now, 0.18);

    // 4. Cyclic air compressor hum when stopped / charging air brakes
    const cyclePhase = (now % 18) < 5.5;
    const compTarget = absSpeed < 3 && cyclePhase ? 0.018 * cabDamp : 0;
    this.compressorOsc?.frequency.setTargetAtTime(52 + Math.sin(now * 8) * 1.5, now, 0.2);
    this.compressorGain?.gain.setTargetAtTime(compTarget, now, 0.35);

    // Elevated Dhaka ambient bed
    if (this.sfxAmbientGain) {
      const ambLevel = isRaining ? 0.02 : inInterior ? 0.035 : 0.085;
      this.sfxAmbientGain.gain.setTargetAtTime(ambLevel, now, 0.25);
    }

    // 5. Gentle cushioned viaduct expansion-joint hum (NO harsh kot-kot)
    if (absSpeed > 32 && !this.paDucking) {
      const interval = Math.max(1.35, 62.0 / Math.max(absSpeed, 32));
      if (now - this.lastSoftSeamTime >= interval) {
        this.lastSoftSeamTime = now;
        this.triggerSoftExpansionHum(Math.min(1, absSpeed / 90) * cabDamp);
      }
    }

    // 6. Pneumatic brake hiss edge
    const brakingHard = (throttleForce < -0.58 || eBrake) && absSpeed > 3;
    if (brakingHard && !this.wasBrakingHard) {
      this.playBrakeHiss(eBrake ? 0.44 : 0.2);
    }
    this.wasBrakingHard = brakingHard;

    // 7. Monsoon rain ambience
    const rainTarget = isRaining ? (inInterior ? 0.09 : 0.18) : 0;
    if (this.sfxRainGain) {
      this.sfxRainGain.gain.setTargetAtTime(rainTarget, now, 0.25);
      this.rainGain?.gain.setTargetAtTime(0, now, 0.25);
    } else {
      this.rainFilter?.frequency.setTargetAtTime(inInterior ? 980 : 1650, now, 0.25);
      this.rainGain?.gain.setTargetAtTime(rainTarget * 0.55, now, 0.25);
    }
  }

  public setHornStyle(style: HornStyleId): void {
    this.hornStyle = style;
  }

  public previewHorn(style: HornStyleId): void {
    const prev = this.hornStyle;
    this.hornStyle = style;
    this.setHorn(true);
    if (this.hornPreviewTimer) window.clearTimeout(this.hornPreviewTimer);
    this.hornPreviewTimer = window.setTimeout(() => {
      this.setHorn(false);
      this.hornStyle = prev;
    }, 480);
  }

  public setHorn(active: boolean): void {
    this.unlock();
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.hornStyle === 'standard' && this.sfxHornGain) {
      this.sfxHornGain.gain.setTargetAtTime(active ? 0.58 : 0, now, active ? 0.025 : 0.09);
      this.hornGain?.gain.setTargetAtTime(0, now, 0.04);
      return;
    }
    if (this.sfxHornGain) {
      this.sfxHornGain.gain.setTargetAtTime(0, now, 0.04);
    }
    if (!this.hornGain) return;
    if (active) {
      const def = getHornById(this.hornStyle);
      if (this.hornOsc1) {
        this.hornOsc1.type = def.waveform;
        this.hornOsc1.frequency.setValueAtTime(def.freq1, now);
      }
      if (this.hornOsc2) {
        this.hornOsc2.type = def.waveform;
        this.hornOsc2.frequency.setValueAtTime(def.freq2, now);
      }
      if (this.hornFilter) {
        this.hornFilter.frequency.setValueAtTime(this.hornStyle === 'cyber_synth' ? 2100 : 1250, now);
      }
    }
    this.hornGain.gain.setTargetAtTime(active ? 0.24 : 0, now, active ? 0.02 : 0.08);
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
    if (!this.ctx || !this.masterGain || this.muted) return;
    const target = this.paInputGain ?? this.masterGain;
    const now = this.ctx.currentTime;
    // Authentic warm metro "Ding-Dong" chime (G5 -> E5) with gentle bell harmonic shimmer
    const notes = [783.99, 659.25];
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const startAt = now + i * 0.23;
      const dur = i === 0 ? 0.45 : 0.72;
      const osc = this.ctx.createOscillator();
      const over = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const overGain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startAt);
      over.type = 'sine';
      over.frequency.setValueAtTime(freq * 2.0, startAt);
      overGain.gain.value = 0.2;

      gain.gain.setValueAtTime(0.001, startAt);
      gain.gain.linearRampToValueAtTime(0.14, startAt + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + dur);

      osc.connect(gain);
      over.connect(overGain);
      overGain.connect(gain);
      gain.connect(target);
      osc.start(startAt);
      over.start(startAt);
      osc.stop(startAt + dur + 0.04);
      over.stop(startAt + dur + 0.04);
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

  public playAtpAlarm(urgent = false): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const tones = urgent ? [2350, 1850, 2350] : [2150, 2150];
    tones.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.linearRampToValueAtTime(urgent ? 0.075 : 0.055, now + idx * 0.14 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.11);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.12);
    });
  }

  public playSandSound(): void {
    this.unlock();
    if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2600;
    filter.Q.value = 1.1;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBusGain);
    src.start(now);
    src.stop(now + 0.48);
  }

  public playSwitchClick(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.035);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.045);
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

  public playPantographToggle(up: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Heavy roof vacuum circuit-breaker clunk + pneumatic air hiss
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(up ? 145 : 190, now);
    osc.frequency.exponentialRampToValueAtTime(up ? 235 : 68, now + 0.14);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);
    this.playBrakeHiss(0.32);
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

  /** Native Android Java TextToSpeech playback (strictly female voices only). */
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
              rate: 0.94,
              pitch: 1.09,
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
        rate: lang === 'bn' ? 0.94 : 0.97,
        pitch: picked?.verifiedFemale ? 1.04 : 1.09,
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
    // Strictly never fall back to a male/default voice
    if (!voice) {
      onDone();
      return;
    }
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang === 'bn' ? voice.lang || 'bn-BD' : voice.lang || 'en-GB';
      utter.voice = voice;
      utter.rate = lang === 'bn' ? 0.94 : 0.97;
      utter.pitch = 1.07;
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

  private getSpokenStationNameBn(station: StationDef): string {
    const map: Record<string, string> = {
      'uttara-north': 'উত্তরা, উত্তর',
      'uttara-center': 'উত্তরা, সেন্টার',
      'uttara-south': 'উত্তরা, দক্ষিণ',
      pallabi: 'পল্লবী',
      'mirpur-11': 'মিরপুর, এগারো',
      'mirpur-10': 'মিরপুর, দশ',
      kazipara: 'কাজী পাড়া',
      shewrapara: 'শেওড়া পাড়া',
      agargaon: 'আগারগাঁও',
      'bijoy-sarani': 'বিজয়, সরণি',
      farmgate: 'ফার্ম গেট',
      'karwan-bazar': 'কারওয়ান, বাজার',
      shahbagh: 'শাহ্‌-বাগ',
      'dhaka-university': 'ঢাকা, বিশ্ববিদ্যালয়',
      'bangladesh-secretariat': 'বাংলাদেশ, সচিবালয়',
      motijheel: 'মতিঝিল',
    };
    return map[station.id] ?? station.nameBn;
  }

  private async fetchCustomClipBuffer(customKey?: string): Promise<AudioBuffer | null> {
    if (!customKey || !this.ctx) return null;
    const cacheKey = `custom:${customKey}`;
    const existing = this.paBufferCache.get(cacheKey);
    if (existing) return existing;
    try {
      const rec = await getCustomAudioClip(customKey);
      if (!rec) return null;
      const ab = await rec.blob.arrayBuffer();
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
    stationId?: string,
    spokenBn?: string,
    customClipKeyOverride?: string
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
      if (kind === 'terminus' && stationId) return `terminus_${stationId}_${lang}.wav`;
      if (stationId && kind === 'next_station') return `next_${stationId}_${lang}.wav`;
      if (stationId && kind === 'arriving') return `arr_${stationId}_${lang}.wav`;
      if (stationId === 'depot-ready') return `depot_ready_${lang}.wav`;
      return undefined;
    };

    const customKey =
      customClipKeyOverride ??
      (kind === 'welcome'
        ? 'welcome'
        : kind === 'door_closing'
          ? 'door_closing'
          : kind === 'ebrake'
            ? 'ebrake'
            : kind === 'terminus' && stationId
              ? `arr_${stationId}`
              : stationId && kind === 'next_station'
                ? `next_${stationId}`
                : stationId && kind === 'arriving'
                  ? `arr_${stationId}`
                  : stationId === 'depot-ready'
                    ? 'depot_ready'
                    : undefined);

    const queue: Array<{ text: string; lang: 'bn' | 'en'; offlineFile?: string }> = [];
    if (this.announcementLang === 'both' || this.announcementLang === 'bn') {
      queue.push({ text: spokenBn ?? textBn, lang: 'bn', offlineFile: fileFor('bn') });
    }
    if (this.announcementLang === 'both' || this.announcementLang === 'en') {
      queue.push({ text: textEn, lang: 'en', offlineFile: fileFor('en') });
    }

    // Priority 0: User custom uploaded MP3/WAV -> 1: Bundled studio WAV -> 2: Server Gemini TTS -> 3: Native Android TTS -> 4: Web Female Speech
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
        }, 340);
      };

      // 0) Custom user-uploaded MP3/WAV from IndexedDB (single custom clip replaces full announcement step cleanly)
      if (idx === 0 && customKey) {
        const customBuf = await this.fetchCustomClipBuffer(customKey);
        if (customBuf && this.ctx && this.paInputGain && seq === this.announcementSeq) {
          try {
            if (this.ctx.state === 'suspended') await this.ctx.resume();
            const src = this.ctx.createBufferSource();
            src.buffer = customBuf;
            src.connect(this.paInputGain);
            src.onended = () => {
              this.activePaSource = null;
              void playStep(queue.length);
            };
            this.activePaSource = src;
            src.start(0);
            return;
          } catch {
            // continue fallback
          }
        }
      }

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

      // 3) Native Android TTS (offline APK fallback for remaining dynamic lines)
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

  public previewAnnouncementClip(
    customKey: string,
    kind: AnnouncementItem['kind'],
    textBn: string,
    textEn: string,
    station?: StationDef
  ): void {
    const spokenBn = station ? textBn.replace(station.nameBn, this.getSpokenStationNameBn(station)) : textBn;
    this.triggerAnnouncement(kind, textBn, textEn, 8500, station?.id, spokenBn, customKey);
  }

  public announceWelcome(destination: StationDef, isExpress = false): void {
    const destSpoken = this.getSpokenStationNameBn(destination);
    this.triggerAnnouncement(
      'welcome',
      isExpress
        ? `আসসালামু আলাইকুম! ঢাকা মেট্রো এক্সপ্রেস সার্ভিসে স্বাগতম। এই ট্রেনটি ${destination.nameBn} পর্যন্ত যাবে, বের হওয়ার সময় আপনার কার্ড পাঞ্চ করবেন।`
        : `আসসালামু আলাইকুম! ঢাকা মেট্রোরেলে আপনাকে স্বাগতম। আমাদের গন্তব্য ${destination.nameBn}, বের হওয়ার সময় আপনার র‍্যাপিড পাস বা এমআরটি পাস পাঞ্চ করবেন।`,
      isExpress
        ? `Welcome to Dhaka Metro Express bound for ${destination.nameEn}.`
        : `Welcome aboard MRT Line-6 for ${destination.nameEn}. Tap pass at exit.`,
      12500,
      undefined,
      isExpress
        ? `আসসালামু আলাইকুম। ঢাকা মেট্রো এক্সপ্রেস সার্ভিসে স্বাগতম। এই ট্রেনটি — ${destSpoken} — পর্যন্ত যাবে। বের হওয়ার সময় আপনার কার্ড পাঞ্চ করবেন।`
        : `আসসালামু আলাইকুম। ঢাকা মেট্রোরেলে আপনাকে স্বাগতম। আমাদের গন্তব্য — ${destSpoken}। বের হওয়ার সময় আপনার র‍্যাপিড পাস বা এম আর টি পাস পাঞ্চ করবেন।`
    );
  }

  public announceDoorClosing(): void {
    this.triggerAnnouncement(
      'door_closing',
      'দরজা বন্ধ হচ্ছে, অনুগ্রহ করে নিরাপদ দূরত্বে দাঁড়ান।',
      'Doors closing. Please stand clear of the doors.',
      8000,
      undefined,
      'দরজা বন্ধ হচ্ছে। অনুগ্রহ করে, নিরাপদ দূরত্বে, হলুদ দাগের ভেতরে দাঁড়ান।'
    );
  }

  public announceStation(station: StationDef, arriving: boolean, isTerminus = false): void {
    const spokenName = this.getSpokenStationNameBn(station);
    const doorSideBn =
      station.side === 'left'
        ? 'দরজা বাম দিকে খুলবে'
        : station.side === 'center'
          ? 'প্ল্যাটফর্মের দরজা সামনে খুলবে'
          : 'দরজা ডান দিকে খুলবে';
    const doorSideEn =
      station.side === 'left'
        ? 'Doors will open on the left.'
        : station.side === 'center'
          ? 'Doors will open at center platform.'
          : 'Doors will open on the right.';

    if (isTerminus && arriving) {
      this.triggerAnnouncement(
        'terminus',
        `আমরা এখন শেষ স্টেশন ${station.nameBn}-এ পৌঁছাচ্ছি। ${doorSideBn}। নামার সময় নিজের জিনিসপত্র সাথে নিন, ঢাকা মেট্রোরেলে ভ্রমণের জন্য ধন্যবাদ!`,
        `Arriving terminal: ${station.nameEn}. ${doorSideEn} Thank you.`,
        13500,
        station.id,
        `আমরা এখন, শেষ স্টেশন — ${spokenName} — পৌঁছাচ্ছি। ${doorSideBn}। নামার সময় নিজের জিনিসপত্র সাথে নিন। ঢাকা মেট্রোরেলে ভ্রমণের জন্য ধন্যবাদ।`
      );
      return;
    }

    if (arriving) {
      this.triggerAnnouncement(
        'arriving',
        `আমরা এখন ${station.nameBn} স্টেশনে পৌঁছাচ্ছি। ${doorSideBn}, নামার সময় একটু দেখে নামবেন।`,
        `Arriving: ${station.nameEn}. ${doorSideEn}`,
        11500,
        station.id,
        `আমরা এখন — ${spokenName} — স্টেশনে পৌঁছাচ্ছি। ${doorSideBn}। নামার সময় একটু দেখে নামবেন।`
      );
    } else {
      this.triggerAnnouncement(
        'next_station',
        `পরবর্তী স্টেশন, ${station.nameBn}। ${doorSideBn}।`,
        `Next station: ${station.nameEn}. ${doorSideEn}`,
        9000,
        station.id,
        `পরবর্তী স্টেশন — ${spokenName}। ${doorSideBn}।`
      );
    }
  }

  public announceExpressSkip(skipped: StationDef, nextStop: StationDef): void {
    const skippedSpoken = this.getSpokenStationNameBn(skipped);
    const nextSpoken = this.getSpokenStationNameBn(nextStop);
    this.triggerAnnouncement(
      'manual',
      `এটি এক্সপ্রেস ট্রেন, আমরা ${skipped.nameBn} স্টেশনটি অতিক্রম করছি। পরবর্তী বিরতি ${nextStop.nameBn}।`,
      `Express bypass: ${skipped.nameEn}. Next stop: ${nextStop.nameEn}.`,
      8500,
      undefined,
      `এটি এক্সপ্রেস ট্রেন। আমরা — ${skippedSpoken} — স্টেশনটি অতিক্রম করছি। পরবর্তী বিরতি — ${nextSpoken}।`
    );
  }

  public announceDepotReady(): void {
    this.triggerAnnouncement(
      'manual',
      'উত্তরা দিয়াবাড়ি ডিপো থেকে মূল লাইনে প্রবেশ করছে। অনুগ্রহ করে ২৫ কিলোমিটার গতিসীমা মেনে চলুন।',
      'Entering mainline from Diabari Depot.',
      8500,
      'depot-ready',
      'উত্তরা, দিয়া-বাড়ি ডিপো থেকে মূল লাইনে প্রবেশ করছে। অনুগ্রহ করে, পঁচিশ কিলোমিটার গতিসীমা মেনে চলুন।'
    );
  }

  public announceEBrake(): void {
    this.triggerAnnouncement(
      'ebrake',
      'জরুরি ব্রেক প্রয়োগ করা হয়েছে, দয়া করে শান্ত থাকুন এবং হাতল ধরে দাঁড়ান।',
      'Emergency brake applied.',
      8500,
      undefined,
      'জরুরি ব্রেক প্রয়োগ করা হয়েছে। দয়া করে শান্ত থাকুন এবং হাতল ধরে দাঁড়ান।'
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
