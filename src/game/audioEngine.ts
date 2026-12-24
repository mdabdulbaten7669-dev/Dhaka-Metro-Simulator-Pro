import type { AnnouncementItem, AnnouncementLang, StationDef } from './types';

/**
 * Procedural Web Audio + Studio-Grade Bilingual Female Metro PA Engine
 * for Dhaka MRT Line-6 Pro.
 *
 * Uses server-side synthesized female Bangla (Kore) & English (Zephyr) voices
 * routed through an authentic metro carriage/station PA acoustic chain
 * (bandpass + soft broadcast compressor + subtle spatial reverb tail).
 * Gracefully falls back to the device's best female SpeechSynthesis voice when offline
 * (e.g., standalone Capacitor Android APK builds without the Node server).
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

  // Continuous traction inverter nodes (VVVF 3-stage harmonic whine)
  private vvvfOsc1: OscillatorNode | null = null;
  private vvvfOsc2: OscillatorNode | null = null;
  private vvvfGain: GainNode | null = null;
  private vvvfFilter: BiquadFilterNode | null = null;

  // Continuous rail rumble & ambient rain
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
  private volume = 0.82;
  private announcementsEnabled = true;
  private announcementLang: AnnouncementLang = 'both';
  private serverTtsAvailable = true;

  private lastClatterTime = 0;
  private wasBrakingHard = false;
  private paDucking = false;

  // Bilingual PA voice queue state
  private voices: SpeechSynthesisVoice[] = [];
  private announcementSeq = 0;
  private clearBannerTimer: number | null = null;
  private speakQueueTimer: number | null = null;
  private onAnnouncementCallback: ((item: AnnouncementItem | null) => void) | null = null;

  constructor() {
    this.initVoices();
  }

  public setAnnouncementListener(cb: (item: AnnouncementItem | null) => void): void {
    this.onAnnouncementCallback = cb;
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

  /** Picks the clearest available female voice for offline SpeechSynthesis fallback. */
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
    const scoreVoice = (v: SpeechSynthesisVoice): number => {
      const name = v.name.toLowerCase();
      const lang = v.lang.toLowerCase();
      let score = 0;
      if (femaleHints.some((h) => name.includes(h))) score += 20;
      if (/\b(male|david|mark|george|rishi|pradeep|bashkar|man)\b/.test(name)) score -= 30;
      if (name.includes('natural') || name.includes('neural') || name.includes('google')) score += 6;
      if (langPrefix === 'bn') {
        if (lang === 'bn-bd') score += 15;
        else if (lang === 'bn-in') score += 12;
        else if (lang.startsWith('bn')) score += 8;
        else return -999;
      } else {
        if (lang === 'en-gb') score += 14;
        else if (lang === 'en-in') score += 12;
        else if (lang === 'en-us') score += 10;
        else if (lang.startsWith('en')) score += 6;
        else return -999;
      }
      return score;
    };

    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -100;
    for (const v of this.voices) {
      const s = scoreVoice(v);
      if (s > bestScore) {
        bestScore = s;
        best = v;
      }
    }
    return best;
  }

  /** Creates a short, warm carriage/platform impulse response for authentic metro PA reverb. */
  private createMetroReverbImpulse(ctx: AudioContext): AudioBuffer {
    const duration = 0.3;
    const length = Math.floor(ctx.sampleRate * duration);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 2.8);
        // Subtle early reflections inside a modern glass-and-steel metro coach
        const early = i === Math.floor(ctx.sampleRate * 0.022) || i === Math.floor(ctx.sampleRate * 0.048) ? 0.5 : 0;
        data[i] = ((Math.random() * 2 - 1) * 0.48 + early) * env;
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

      // Ambient bus ducks gracefully whenever female PA announcement plays
      const ambientBus = ctx.createGain();
      ambientBus.gain.value = 1.0;
      ambientBus.connect(master);
      this.ambientBusGain = ambientBus;

      // Metro PA Acoustic Speaker Chain (bandpass + broadcast compressor + soft spatial reverb)
      const paInput = ctx.createGain();
      paInput.gain.value = 1.05;

      const paHighpass = ctx.createBiquadFilter();
      paHighpass.type = 'highpass';
      paHighpass.frequency.value = 210;
      paHighpass.Q.value = 0.7;

      const paLowpass = ctx.createBiquadFilter();
      paLowpass.type = 'lowpass';
      paLowpass.frequency.value = 5400;
      paLowpass.Q.value = 0.7;

      const paPresence = ctx.createBiquadFilter();
      paPresence.type = 'peaking';
      paPresence.frequency.value = 2200;
      paPresence.gain.value = 2.4;
      paPresence.Q.value = 1.2;

      const paComp = ctx.createDynamicsCompressor();
      paComp.threshold.value = -18;
      paComp.knee.value = 14;
      paComp.ratio.value = 3.5;
      paComp.attack.value = 0.008;
      paComp.release.value = 0.14;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.88;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.16;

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

      const bufferSize = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = noiseBuf;

      // VVVF Traction Inverter
      const vvvfFilter = ctx.createBiquadFilter();
      vvvfFilter.type = 'bandpass';
      vvvfFilter.frequency.value = 320;
      vvvfFilter.Q.value = 3.2;

      const vvvfGain = ctx.createGain();
      vvvfGain.gain.value = 0.0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.value = 180;

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.value = 360;

      osc1.connect(vvvfFilter);
      osc2.connect(vvvfFilter);
      vvvfFilter.connect(vvvfGain);
      vvvfGain.connect(ambientBus);

      osc1.start();
      osc2.start();

      this.vvvfOsc1 = osc1;
      this.vvvfOsc2 = osc2;
      this.vvvfFilter = vvvfFilter;
      this.vvvfGain = vvvfGain;

      // Rail rolling rumble
      const rumbleSource = ctx.createBufferSource();
      rumbleSource.buffer = noiseBuf;
      rumbleSource.loop = true;

      const rumbleFilter = ctx.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.value = 120;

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
      rainFilter.frequency.value = 1900;
      rainFilter.Q.value = 0.65;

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
      hornFilter.frequency.value = 1250;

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
      this.ambientBusGain.gain.setTargetAtTime(active ? 0.36 : 1.0, this.ctx.currentTime, active ? 0.12 : 0.35);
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
    inCab: boolean,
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

    const cabDamp = inCab ? 0.62 : 1.0;

    // 1. Authentic VVVF inverter stepped pitch curve
    let vvvfFreq = 180;
    if (absSpeed < 12) {
      vvvfFreq = 175 + absSpeed * 14;
    } else if (absSpeed < 24) {
      vvvfFreq = 340 + (absSpeed - 12) * 24;
    } else if (absSpeed < 40) {
      vvvfFreq = 620 - (absSpeed - 24) * 8 + ((absSpeed - 24) % 4) * 18;
    } else {
      vvvfFreq = 420 + (absSpeed - 40) * 12;
    }

    const effort = Math.max(Math.abs(throttleForce), eBrake ? 1 : 0);
    const vvvfTarget = absSpeed > 0.4 ? Math.min(0.095, (0.015 + effort * 0.068) * cabDamp) : 0;
    this.vvvfOsc1?.frequency.setTargetAtTime(vvvfFreq, now, 0.06);
    this.vvvfOsc2?.frequency.setTargetAtTime(vvvfFreq * 1.5, now, 0.06);
    this.vvvfFilter?.frequency.setTargetAtTime(Math.min(2600, vvvfFreq * 1.8), now, 0.06);
    this.vvvfGain?.gain.setTargetAtTime(vvvfTarget, now, 0.08);

    // 2. Rolling rail rumble
    const rumbleTarget = Math.min(0.15, (absSpeed / 90) * 0.13 * cabDamp);
    this.rumbleFilter?.frequency.setTargetAtTime(90 + absSpeed * 3.0, now, 0.1);
    this.rumbleGain?.gain.setTargetAtTime(rumbleTarget, now, 0.1);

    // 3. Soft rhythmic rail joint clatter
    if (absSpeed > 8 && !this.paDucking) {
      const interval = Math.max(0.28, 16.0 / Math.max(absSpeed, 8));
      if (now - this.lastClatterTime >= interval) {
        this.lastClatterTime = now;
        this.triggerClatter(Math.min(1, absSpeed / 85) * cabDamp);
      }
    }

    // 4. Pneumatic brake hiss edge
    const brakingHard = (throttleForce < -0.55 || eBrake) && absSpeed > 2;
    if (brakingHard && !this.wasBrakingHard) {
      this.playBrakeHiss(eBrake ? 0.55 : 0.24);
    }
    this.wasBrakingHard = brakingHard;

    // 5. Monsoon rain ambience
    const rainTarget = isRaining ? (inCab ? 0.06 : 0.11) : 0;
    this.rainFilter?.frequency.setTargetAtTime(inCab ? 1200 : 2100, now, 0.2);
    this.rainGain?.gain.setTargetAtTime(rainTarget, now, 0.25);
  }

  public setHorn(active: boolean): void {
    this.unlock();
    if (!this.hornGain || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.hornGain.gain.setTargetAtTime(active ? 0.22 : 0, now, active ? 0.025 : 0.08);
    if (active) {
      this.hornOsc1?.frequency.setValueAtTime(311.13, now);
      this.hornOsc2?.frequency.setValueAtTime(392.0, now);
    }
  }

  /** Contactless MRT Pass / Rapid Pass AFC gate confirmation beep */
  public playCardTapBeep(isRapidPass = true): void {
    if (!this.ctx || !this.masterGain || this.muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const notes = isRapidPass ? [1174.66, 1567.98] : [987.77]; // Crisp D6-G6 chime
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.075);
      gain.gain.setValueAtTime(0.001, now + idx * 0.075);
      gain.gain.linearRampToValueAtTime(0.055, now + idx * 0.075 + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.075 + 0.09);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.075);
      osc.stop(now + idx * 0.075 + 0.1);
    });
  }

  public playDoorChime(opening: boolean): void {
    this.unlock();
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
      gain.gain.linearRampToValueAtTime(0.14, now + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.36);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.38);
    });
  }

  /** Authentic soft 4-note Dhaka MRT-style PA attention chime routed through PA reverb */
  public playPaChime(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const target = this.paInputGain ?? this.masterGain;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // Warm rising major C5-E5-G5-C6 chime
    notes.forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.16);
      gain.gain.setValueAtTime(0.001, now + i * 0.16);
      gain.gain.linearRampToValueAtTime(0.12, now + i * 0.16 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.52);
      osc.connect(gain);
      gain.connect(target);
      osc.start(now + i * 0.16);
      osc.stop(now + i * 0.16 + 0.56);
    });
  }

  public playPassByWhoosh(): void {
    if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 1.15);
    filter.Q.value = 1.1;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.25);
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
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220 + pitchOffset * 18, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.045);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playBrakeHiss(intensity = 0.35): void {
    if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.1 * intensity, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55 + intensity * 0.4);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBusGain);
    src.start(now);
    src.stop(now + 1.05);
  }

  public playSparkCrack(): void {
    if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 4200;
    filter.Q.value = 2.0;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ambientBusGain);
    src.start(now);
    src.stop(now + 0.07);
  }

  /** Fetches and caches studio-quality female WAV announcement from /api/announce. */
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
        // Offline or standalone Capacitor APK without server backend
        return null;
      } finally {
        this.paInflightCache.delete(cacheKey);
      }
    })();

    this.paInflightCache.set(cacheKey, promise);
    return promise;
  }

  /** Fallback female SpeechSynthesis playback used strictly when /api/announce is unreachable. */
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
      utter.pitch = 1.08; // Gentle, warmer female register
      utter.volume = Math.min(1, this.volume * 0.95);
      utter.onend = onDone;
      utter.onerror = onDone;
      window.speechSynthesis.speak(utter);
    } catch {
      onDone();
    }
  }

  /**
   * Plays an authentic Dhaka MRT Line-6 female bilingual announcement:
   * 4-note PA chime → Bangla female voice (Kore) → short breath pause → English female voice (Zephyr).
   */
  public triggerAnnouncement(
    kind: AnnouncementItem['kind'],
    textBn: string,
    textEn: string,
    minBannerMs = 9500
  ): void {
    const seq = ++this.announcementSeq;
    const item: AnnouncementItem = {
      id: seq,
      kind,
      textBn,
      textEn,
    };

    // Immediately show live LED PA ticker banner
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

    const queue: Array<{ text: string; lang: 'bn' | 'en' }> = [];
    if (this.announcementLang === 'both' || this.announcementLang === 'bn') {
      queue.push({ text: textBn, lang: 'bn' });
    }
    if (this.announcementLang === 'both' || this.announcementLang === 'en') {
      queue.push({ text: textEn, lang: 'en' });
    }

    // Begin prefetching all segments in parallel right as the chime rings!
    const prefetches = queue.map((q) => this.fetchPaAudioBuffer(q.text, q.lang, kind));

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
      const buffer = await prefetches[idx];

      if (seq !== this.announcementSeq || this.muted || !this.announcementsEnabled) {
        this.setDucking(false);
        return;
      }

      const advanceNext = () => {
        this.activePaSource = null;
        this.speakQueueTimer = window.setTimeout(() => {
          void playStep(idx + 1);
        }, 380);
      };

      if (buffer && this.ctx && this.paInputGain) {
        try {
          if (this.ctx.state === 'suspended') {
            await this.ctx.resume();
          }
          const src = this.ctx.createBufferSource();
          src.buffer = buffer;
          src.connect(this.paInputGain);
          src.onended = advanceNext;
          this.activePaSource = src;
          src.start(0);
          return;
        } catch {
          // Fall through to female SpeechSynthesis
        }
      }

      this.speakFallbackFemale(entry.text, entry.lang, advanceNext);
    };

    // Wait just enough for the warm rising 4-note chime to finish before voice enters
    this.speakQueueTimer = window.setTimeout(() => {
      void playStep(0);
    }, 680);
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
        12000
      );
    } else {
      this.triggerAnnouncement(
        'next_station',
        `পরবর্তী স্টেশন, ${station.nameBn}। দরজা ডান দিকে খুলবে।`,
        `The next station is ${station.nameEn}. Doors will open on the right.`,
        9200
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

  private triggerClatter(strength: number): void {
    if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    [0, 0.09].forEach((offset, idx) => {
      if (!this.ctx || !this.ambientBusGain || !this.noiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = idx === 0 ? 290 : 230;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.042 * strength, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambientBusGain);
      src.start(now + offset);
      src.stop(now + offset + 0.06);
    });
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
