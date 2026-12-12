import type { DialogueSfx } from '../types/vn';
import { diagnoseAudioFailure, getAudioPlaybackCandidates } from './imageUrl';

class VNSoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private activeSfxNodes: AudioNode[] = [];
  private activeSfxMaster: GainNode | null = null;
  private activeCustomAudio: HTMLAudioElement | null = null;
  private customAudioSession = 0;
  private activeVoiceAudio: HTMLAudioElement | null = null;
  private voiceAudioSession = 0;
  private voiceActive = false;
  private voiceActiveListeners = new Set<(active: boolean) => void>();
  private activeVoiceStateCallback: ((playing: boolean) => void) | null = null;

  public setEnabled(val: boolean) {
    this.enabled = val;
    if (!val) {
      this.stopDialogueSfx();
      this.stopVoiceOver();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isVoiceActive(): boolean {
    return this.voiceActive;
  }

  public subscribeVoiceActive(listener: (active: boolean) => void): () => void {
    this.voiceActiveListeners.add(listener);
    listener(this.voiceActive);
    return () => {
      this.voiceActiveListeners.delete(listener);
    };
  }

  private setVoiceActive(active: boolean) {
    if (this.voiceActive === active) return;
    this.voiceActive = active;
    this.voiceActiveListeners.forEach((listener) => {
      try {
        listener(active);
      } catch {
        // Ignore listener errors
      }
    });
  }

  private getContext(force = false): AudioContext | null {
    if ((!this.enabled && !force) || typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number, pink = false): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    if (!pink) {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buffer;
    }

    // Paul Kellet's pink noise approximation for warmer crowd/rain/thunder textures
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.12;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  private stopCustomAudio() {
    this.customAudioSession += 1;
    const prev = this.activeCustomAudio;
    this.activeCustomAudio = null;
    if (prev) {
      try {
        prev.pause();
        prev.removeAttribute('src');
        prev.load();
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  public stopVoiceOver() {
    this.voiceAudioSession += 1;
    const prev = this.activeVoiceAudio;
    this.activeVoiceAudio = null;
    const cb = this.activeVoiceStateCallback;
    this.activeVoiceStateCallback = null;
    if (prev) {
      try {
        prev.pause();
        prev.removeAttribute('src');
        prev.load();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.setVoiceActive(false);
    if (cb) {
      try {
        cb(false);
      } catch {
        // Ignore callback error
      }
    }
  }

  public setActiveVoiceVolume(volumePercent: number) {
    if (this.activeVoiceAudio) {
      const safeVolume = Math.max(0, Math.min(1, Number(volumePercent) / 100));
      this.activeVoiceAudio.volume = safeVolume;
    }
  }

  /**
   * Plays a per-dialogue Voice Over audio file on an independent voice channel,
   * reporting audio duration (for auto-sync typewriter pacing) and active speaking state (for lock mode & BGM auto-ducking).
   */
  public playVoiceOver(
    rawUrl: string | undefined | null,
    options?: {
      forcePlay?: boolean;
      volumePercent?: number;
      onDuration?: (durationSec: number) => void;
      onStateChange?: (playing: boolean) => void;
      onNaturalEnd?: () => void;
    },
  ): Promise<{ ok: boolean; durationSec?: number; error?: string }> {
    const trimmed = (rawUrl ?? '').trim();
    const forcePlay = Boolean(options?.forcePlay);
    const volumePercent = options?.volumePercent ?? 90;

    if (!trimmed || typeof window === 'undefined') {
      this.stopVoiceOver();
      options?.onStateChange?.(false);
      return Promise.resolve({ ok: false, error: 'Tautan audio Voice Over kosong.' });
    }
    if (!this.enabled && !forcePlay) {
      this.stopVoiceOver();
      options?.onStateChange?.(false);
      return Promise.resolve({ ok: false });
    }

    const safeVolume = Math.max(0, Math.min(1, Number(volumePercent) / 100));
    if (safeVolume <= 0 && !forcePlay) {
      this.stopVoiceOver();
      options?.onStateChange?.(false);
      return Promise.resolve({ ok: true });
    }

    const candidates = getAudioPlaybackCandidates(trimmed);
    if (candidates.length === 0) {
      this.stopVoiceOver();
      options?.onStateChange?.(false);
      return Promise.resolve({
        ok: false,
        error:
          'Tautan Voice Over tidak valid. Unggah MP3 ke folder Voice Google Drive atau gunakan URL https://.',
      });
    }

    this.stopVoiceOver();
    const sessionId = ++this.voiceAudioSession;
    this.activeVoiceStateCallback = options?.onStateChange ?? null;

    return new Promise((resolve) => {
      const audio = new Audio();
      audio.loop = false;
      audio.volume = safeVolume;
      audio.preload = 'auto';
      this.activeVoiceAudio = audio;

      let candidateIdx = 0;
      let settled = false;
      let reportedDuration = false;

      const emitDurationIfReady = () => {
        if (this.voiceAudioSession !== sessionId) return;
        const dur = audio.duration;
        if (!reportedDuration && Number.isFinite(dur) && dur > 0) {
          reportedDuration = true;
          options?.onDuration?.(dur);
        }
      };

      const finish = (result: { ok: boolean; durationSec?: number; error?: string }) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const tryCandidate = (idx: number) => {
        if (this.voiceAudioSession !== sessionId) {
          finish({ ok: false });
          return;
        }
        candidateIdx = idx;
        reportedDuration = false;
        audio.src = candidates[idx];
        audio.load();
        void audio.play().catch((err: unknown) => {
          if (this.voiceAudioSession !== sessionId) {
            finish({ ok: false });
            return;
          }
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            this.activeVoiceAudio = null;
            this.activeVoiceStateCallback = null;
            this.setVoiceActive(false);
            options?.onStateChange?.(false);
            finish({
              ok: false,
              error: 'Browser memblokir pemutaran otomatis. Klik tombol Tes sekali lagi.',
            });
          }
        });
      };

      audio.addEventListener('loadedmetadata', emitDurationIfReady);
      audio.addEventListener('durationchange', emitDurationIfReady);

      audio.addEventListener('playing', () => {
        if (this.voiceAudioSession !== sessionId) return;
        emitDurationIfReady();
        this.setVoiceActive(true);
        options?.onStateChange?.(true);
        const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : undefined;
        finish({ ok: true, durationSec: dur });
      });

      audio.addEventListener('ended', () => {
        if (this.voiceAudioSession === sessionId) {
          this.activeVoiceAudio = null;
          this.activeVoiceStateCallback = null;
          this.setVoiceActive(false);
          options?.onStateChange?.(false);
          options?.onNaturalEnd?.();
        }
      });

      audio.addEventListener('error', () => {
        if (this.voiceAudioSession !== sessionId) {
          finish({ ok: false });
          return;
        }
        if (candidateIdx + 1 < candidates.length) {
          tryCandidate(candidateIdx + 1);
        } else {
          this.activeVoiceAudio = null;
          this.activeVoiceStateCallback = null;
          this.setVoiceActive(false);
          options?.onStateChange?.(false);
          void diagnoseAudioFailure(trimmed).then((msg) => {
            finish({ ok: false, error: msg });
          });
        }
      });

      tryCandidate(0);
    });
  }

  public stopDialogueSfx() {
    this.stopCustomAudio();

    const master = this.activeSfxMaster;
    const ctx = this.ctx;
    this.activeSfxMaster = null;

    if (master && ctx) {
      try {
        const now = ctx.currentTime;
        master.gain.cancelScheduledValues(now);
        master.gain.setValueAtTime(Math.max(0.0001, master.gain.value), now);
        master.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      } catch {
        // Ignore fade cleanup error
      }
    }

    const nodes = this.activeSfxNodes;
    this.activeSfxNodes = [];
    window.setTimeout(() => {
      for (const node of nodes) {
        try {
          if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
            (node as AudioScheduledSourceNode).stop();
          }
          node.disconnect();
        } catch {
          // Already stopped
        }
      }
      try {
        master?.disconnect();
      } catch {
        // Ignore
      }
    }, 100);
  }

  /**
   * Plays a user-provided custom SFX audio file (GitHub raw, /sfx/, Google Drive, or https://).
   * Returns a promise resolving to playback status so Studio preview buttons can surface errors.
   */
  public playCustomSfx(
    rawUrl: string | undefined | null,
    forcePlay = false,
    volumePercent = 75,
  ): Promise<{ ok: boolean; error?: string }> {
    const trimmed = (rawUrl ?? '').trim();
    if (!trimmed || typeof window === 'undefined') {
      return Promise.resolve({ ok: false, error: 'Tautan audio SFX kosong.' });
    }
    if (!this.enabled && !forcePlay) {
      return Promise.resolve({ ok: false });
    }

    const safeVolume = Math.max(0, Math.min(1, Number(volumePercent) / 100));
    if (safeVolume <= 0 && !forcePlay) {
      this.stopDialogueSfx();
      return Promise.resolve({ ok: true });
    }

    const candidates = getAudioPlaybackCandidates(trimmed);
    if (candidates.length === 0) {
      return Promise.resolve({
        ok: false,
        error:
          'Tautan SFX tidak valid. Gunakan path /sfx/..., link file GitHub, Google Drive publik, atau URL https://.',
      });
    }

    this.stopDialogueSfx();
    const sessionId = ++this.customAudioSession;

    return new Promise((resolve) => {
      const audio = new Audio();
      audio.loop = false;
      audio.volume = safeVolume;
      audio.preload = 'auto';
      this.activeCustomAudio = audio;

      let candidateIdx = 0;
      let settled = false;
      const finish = (result: { ok: boolean; error?: string }) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };

      const tryCandidate = (idx: number) => {
        if (this.customAudioSession !== sessionId) {
          finish({ ok: false });
          return;
        }
        candidateIdx = idx;
        audio.src = candidates[idx];
        audio.load();
        void audio.play().catch((err: unknown) => {
          if (this.customAudioSession !== sessionId) {
            finish({ ok: false });
            return;
          }
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            finish({
              ok: false,
              error: 'Browser memblokir pemutaran otomatis. Klik tombol Tes sekali lagi.',
            });
          }
        });
      };

      audio.addEventListener('playing', () => {
        if (this.customAudioSession !== sessionId) return;
        finish({ ok: true });
      });

      audio.addEventListener('ended', () => {
        if (this.customAudioSession === sessionId) {
          this.activeCustomAudio = null;
        }
      });

      audio.addEventListener('error', () => {
        if (this.customAudioSession !== sessionId) {
          finish({ ok: false });
          return;
        }
        if (candidateIdx + 1 < candidates.length) {
          tryCandidate(candidateIdx + 1);
        } else {
          this.activeCustomAudio = null;
          void diagnoseAudioFailure(trimmed).then((msg) => {
            finish({ ok: false, error: msg });
          });
        }
      });

      tryCandidate(0);
    });
  }

  public playTick() {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520 + Math.random() * 80, now);
      gain.gain.setValueAtTime(0.018, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.028);
    } catch {
      // Ignore audio errors
    }
  }

  public playNext() {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.07);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } catch {
      // Ignore
    }
  }

  public playChoice() {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [523.25, 659.25].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const start = now + idx * 0.055;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.05, start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.18);
      });
    } catch {
      // Ignore
    }
  }

  public playEnding() {
    const ctx = this.getContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      [392.0, 493.88, 587.33, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const start = now + idx * 0.09;
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.04, start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.48);
      });
    } catch {
      // Ignore
    }
  }

  /**
   * Plays a procedural opening dialogue sound effect (zero external files, zero server load).
   */
  public playDialogueSfx(
    sfx: DialogueSfx | undefined,
    forcePlay = false,
    volumePercent = 75,
  ) {
    if (!sfx || sfx === 'none') return;
    const clampedPct = Math.max(0, Math.min(100, Number(volumePercent)));
    if (clampedPct <= 0) {
      this.stopDialogueSfx();
      return;
    }
    const ctx = this.getContext(forcePlay);
    if (!ctx) return;

    this.stopDialogueSfx();

    const master = ctx.createGain();
    const gainValue = Math.max(0.0001, Math.min(1.15, (clampedPct / 100) * 1.13));
    master.gain.setValueAtTime(gainValue, ctx.currentTime);
    master.connect(ctx.destination);
    this.activeSfxMaster = master;

    const tracked: AudioNode[] = [];
    const track = <T extends AudioNode>(node: T): T => {
      tracked.push(node);
      return node;
    };

    const now = ctx.currentTime + 0.01;

    try {
      switch (sfx) {
        case 'heels': {
          // 4 crisp high-heel clicks on marble floor with subtle hall tail
          const steps = [0, 0.34, 0.68, 1.02];
          const clickNoise = this.createNoiseBuffer(ctx, 0.045, false);

          steps.forEach((offset, idx) => {
            const t = now + offset;
            const vol = idx === 3 ? 0.62 : 0.78 - idx * 0.04;

            // Sharp heel tap transient
            const src = track(ctx.createBufferSource());
            src.buffer = clickNoise;
            const bp = track(ctx.createBiquadFilter());
            bp.type = 'bandpass';
            bp.frequency.setValueAtTime(2800 + (idx % 2) * 350, t);
            bp.Q.setValueAtTime(3.2, t);

            const g = track(ctx.createGain());
            g.gain.setValueAtTime(0.28 * vol, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);

            src.connect(bp);
            bp.connect(g);
            g.connect(master);
            src.start(t);
            src.stop(t + 0.045);

            // Hard heel body resonance + subtle marble echo
            [0, 0.055].forEach((echoOffset, echoIdx) => {
              const osc = track(ctx.createOscillator());
              const og = track(ctx.createGain());
              osc.type = 'triangle';
              const startT = t + echoOffset;
              osc.frequency.setValueAtTime(echoIdx === 0 ? 740 + (idx % 2) * 55 : 590, startT);
              osc.frequency.exponentialRampToValueAtTime(240, startT + 0.045);
              og.gain.setValueAtTime((echoIdx === 0 ? 0.14 : 0.04) * vol, startT);
              og.gain.exponentialRampToValueAtTime(0.0001, startT + 0.055);
              osc.connect(og);
              og.connect(master);
              osc.start(startT);
              osc.stop(startT + 0.06);
            });
          });
          break;
        }

        case 'crowd': {
          // Warm bustling cafe / street crowd murmur with subtle organic cadence & distant clink
          const duration = 2.6;
          const pinkBuf = this.createNoiseBuffer(ctx, duration, true);

          [
            { freq: 480, q: 1.4, lfoHz: 2.3, gain: 0.34 },
            { freq: 920, q: 1.8, lfoHz: 3.7, gain: 0.24 },
            { freq: 1550, q: 2.2, lfoHz: 4.9, gain: 0.12 },
          ].forEach((layer) => {
            const src = track(ctx.createBufferSource());
            src.buffer = pinkBuf;

            const bp = track(ctx.createBiquadFilter());
            bp.type = 'bandpass';
            bp.frequency.setValueAtTime(layer.freq, now);
            bp.Q.setValueAtTime(layer.q, now);

            const lfo = track(ctx.createOscillator());
            const lfoGain = track(ctx.createGain());
            lfo.frequency.setValueAtTime(layer.lfoHz, now);
            lfoGain.gain.setValueAtTime(layer.freq * 0.22, now);
            lfo.connect(lfoGain);
            lfoGain.connect(bp.frequency);

            const env = track(ctx.createGain());
            env.gain.setValueAtTime(0.0001, now);
            env.gain.linearRampToValueAtTime(layer.gain, now + 0.32);
            env.gain.setValueAtTime(layer.gain * 0.9, now + duration - 0.75);
            env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

            src.connect(bp);
            bp.connect(env);
            env.connect(master);
            src.start(now);
            src.stop(now + duration);
            lfo.start(now);
            lfo.stop(now + duration);
          });

          // Subtle background cutlery/cup clink inside crowd ambience
          const clinkOsc = track(ctx.createOscillator());
          const clinkGain = track(ctx.createGain());
          clinkOsc.type = 'sine';
          clinkOsc.frequency.setValueAtTime(2860, now + 0.85);
          clinkGain.gain.setValueAtTime(0.025, now + 0.85);
          clinkGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);
          clinkOsc.connect(clinkGain);
          clinkGain.connect(master);
          clinkOsc.start(now + 0.85);
          clinkOsc.stop(now + 1.08);
          break;
        }

        case 'door_chime': {
          // Bright dual-tone cafe/shop door bell
          [
            { freq: 1318.5, delay: 0, dur: 0.65, vol: 0.14 },
            { freq: 2637.0, delay: 0, dur: 0.35, vol: 0.05 },
            { freq: 1046.5, delay: 0.22, dur: 0.85, vol: 0.14 },
            { freq: 2093.0, delay: 0.22, dur: 0.45, vol: 0.045 },
          ].forEach((tone) => {
            const osc = track(ctx.createOscillator());
            const g = track(ctx.createGain());
            osc.type = 'sine';
            const t = now + tone.delay;
            osc.frequency.setValueAtTime(tone.freq, t);
            g.gain.setValueAtTime(tone.vol, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + tone.dur);
            osc.connect(g);
            g.connect(master);
            osc.start(t);
            osc.stop(t + tone.dur + 0.02);
          });
          break;
        }

        case 'door_knock': {
          // 3 realistic wooden door knocks
          const knockNoise = this.createNoiseBuffer(ctx, 0.06, false);
          [0, 0.23, 0.46].forEach((offset, idx) => {
            const t = now + offset;
            const osc = track(ctx.createOscillator());
            const og = track(ctx.createGain());
            osc.type = 'sine';
            osc.frequency.setValueAtTime(195 - idx * 8, t);
            osc.frequency.exponentialRampToValueAtTime(78, t + 0.075);
            og.gain.setValueAtTime(0.32, t);
            og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
            osc.connect(og);
            og.connect(master);
            osc.start(t);
            osc.stop(t + 0.1);

            const n = track(ctx.createBufferSource());
            n.buffer = knockNoise;
            const bp = track(ctx.createBiquadFilter());
            bp.type = 'bandpass';
            bp.frequency.setValueAtTime(620, t);
            bp.Q.setValueAtTime(2.5, t);
            const ng = track(ctx.createGain());
            ng.gain.setValueAtTime(0.18, t);
            ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
            n.connect(bp);
            bp.connect(ng);
            ng.connect(master);
            n.start(t);
            n.stop(t + 0.06);
          });
          break;
        }

        case 'footsteps': {
          // 4 soft pavement footsteps
          const scuffBuf = this.createNoiseBuffer(ctx, 0.09, true);
          [0, 0.38, 0.76, 1.14].forEach((offset, idx) => {
            const t = now + offset;
            const osc = track(ctx.createOscillator());
            const og = track(ctx.createGain());
            osc.type = 'sine';
            osc.frequency.setValueAtTime(125 + (idx % 2) * 14, t);
            osc.frequency.exponentialRampToValueAtTime(48, t + 0.09);
            og.gain.setValueAtTime(0.24, t);
            og.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
            osc.connect(og);
            og.connect(master);
            osc.start(t);
            osc.stop(t + 0.12);

            const src = track(ctx.createBufferSource());
            src.buffer = scuffBuf;
            const lp = track(ctx.createBiquadFilter());
            lp.type = 'bandpass';
            lp.frequency.setValueAtTime(950, t);
            const ng = track(ctx.createGain());
            ng.gain.setValueAtTime(0.16, t);
            ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
            src.connect(lp);
            lp.connect(ng);
            ng.connect(master);
            src.start(t);
            src.stop(t + 0.09);
          });
          break;
        }

        case 'glass_clink': {
          // Delicate crystal glass clink
          [
            { freq: 2637, vol: 0.14, dur: 0.52 },
            { freq: 3951, vol: 0.09, dur: 0.42 },
            { freq: 5274, vol: 0.04, dur: 0.25 },
          ].forEach((p) => {
            const osc = track(ctx.createOscillator());
            const g = track(ctx.createGain());
            osc.type = 'sine';
            osc.frequency.setValueAtTime(p.freq, now);
            g.gain.setValueAtTime(p.vol, now);
            g.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);
            osc.connect(g);
            g.connect(master);
            osc.start(now);
            osc.stop(now + p.dur + 0.02);
          });
          break;
        }

        case 'paper_flip': {
          // Crisp paper / audit folder page turn
          const buf = this.createNoiseBuffer(ctx, 0.34, false);
          const src = track(ctx.createBufferSource());
          src.buffer = buf;

          const bp = track(ctx.createBiquadFilter());
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(1400, now);
          bp.frequency.exponentialRampToValueAtTime(3400, now + 0.18);
          bp.frequency.exponentialRampToValueAtTime(1700, now + 0.32);
          bp.Q.setValueAtTime(1.6, now);

          const g = track(ctx.createGain());
          g.gain.setValueAtTime(0.0001, now);
          g.gain.linearRampToValueAtTime(0.24, now + 0.07);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.33);

          src.connect(bp);
          bp.connect(g);
          g.connect(master);
          src.start(now);
          src.stop(now + 0.34);
          break;
        }

        case 'phone_buzz': {
          // Crisp smartphone double vibration + subtle notification ping
          [0, 0.26].forEach((offset) => {
            const t = now + offset;
            const osc = track(ctx.createOscillator());
            const lp = track(ctx.createBiquadFilter());
            const g = track(ctx.createGain());
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(148, t);
            lp.type = 'lowpass';
            lp.frequency.setValueAtTime(340, t);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.16, t + 0.02);
            g.gain.setValueAtTime(0.15, t + 0.14);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
            osc.connect(lp);
            lp.connect(g);
            g.connect(master);
            osc.start(t);
            osc.stop(t + 0.19);
          });

          const ping = track(ctx.createOscillator());
          const pg = track(ctx.createGain());
          ping.type = 'sine';
          ping.frequency.setValueAtTime(880, now + 0.5);
          ping.frequency.setValueAtTime(1174.66, now + 0.59);
          pg.gain.setValueAtTime(0.08, now + 0.5);
          pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
          ping.connect(pg);
          pg.connect(master);
          ping.start(now + 0.5);
          ping.stop(now + 0.88);
          break;
        }

        case 'heartbeat': {
          // Two deep realistic lub-dub beats
          [
            { offset: 0, freq: 66, vol: 0.36 },
            { offset: 0.18, freq: 52, vol: 0.24 },
            { offset: 0.86, freq: 64, vol: 0.32 },
            { offset: 1.04, freq: 50, vol: 0.21 },
          ].forEach((beat) => {
            const t = now + beat.offset;
            const osc = track(ctx.createOscillator());
            const g = track(ctx.createGain());
            osc.type = 'sine';
            osc.frequency.setValueAtTime(beat.freq, t);
            osc.frequency.exponentialRampToValueAtTime(32, t + 0.15);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(beat.vol, t + 0.025);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
            osc.connect(g);
            g.connect(master);
            osc.start(t);
            osc.stop(t + 0.2);
          });
          break;
        }

        case 'rain_thunder': {
          // Distant thunder rumble + gentle rain shower bed
          const dur = 2.5;
          const pinkBuf = this.createNoiseBuffer(ctx, dur, true);

          // Low thunder rumble
          const thunderSrc = track(ctx.createBufferSource());
          thunderSrc.buffer = pinkBuf;
          const thunderLp = track(ctx.createBiquadFilter());
          thunderLp.type = 'lowpass';
          thunderLp.frequency.setValueAtTime(150, now);
          thunderLp.frequency.exponentialRampToValueAtTime(55, now + 1.9);
          const tg = track(ctx.createGain());
          tg.gain.setValueAtTime(0.0001, now);
          tg.gain.linearRampToValueAtTime(0.55, now + 0.18);
          tg.gain.exponentialRampToValueAtTime(0.0001, now + 2.1);
          thunderSrc.connect(thunderLp);
          thunderLp.connect(tg);
          tg.connect(master);
          thunderSrc.start(now);
          thunderSrc.stop(now + 2.2);

          // Soft rain hiss
          const rainSrc = track(ctx.createBufferSource());
          rainSrc.buffer = pinkBuf;
          const rainHp = track(ctx.createBiquadFilter());
          rainHp.type = 'highpass';
          rainHp.frequency.setValueAtTime(1800, now);
          const rg = track(ctx.createGain());
          rg.gain.setValueAtTime(0.0001, now);
          rg.gain.linearRampToValueAtTime(0.12, now + 0.35);
          rg.gain.setValueAtTime(0.1, now + dur - 0.7);
          rg.gain.exponentialRampToValueAtTime(0.0001, now + dur);
          rainSrc.connect(rainHp);
          rainHp.connect(rg);
          rg.connect(master);
          rainSrc.start(now);
          rainSrc.stop(now + dur);
          break;
        }

        case 'dramatic_hit': {
          // Cinematic low impact boom + airy metallic tail
          const sub = track(ctx.createOscillator());
          const sg = track(ctx.createGain());
          sub.type = 'sine';
          sub.frequency.setValueAtTime(125, now);
          sub.frequency.exponentialRampToValueAtTime(34, now + 0.75);
          sg.gain.setValueAtTime(0.42, now);
          sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
          sub.connect(sg);
          sg.connect(master);
          sub.start(now);
          sub.stop(now + 0.95);

          const impactBuf = this.createNoiseBuffer(ctx, 0.45, true);
          const impactSrc = track(ctx.createBufferSource());
          impactSrc.buffer = impactBuf;
          const lp = track(ctx.createBiquadFilter());
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(700, now);
          lp.frequency.exponentialRampToValueAtTime(160, now + 0.4);
          const ig = track(ctx.createGain());
          ig.gain.setValueAtTime(0.28, now);
          ig.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
          impactSrc.connect(lp);
          lp.connect(ig);
          ig.connect(master);
          impactSrc.start(now);
          impactSrc.stop(now + 0.45);
          break;
        }

        case 'sparkle_chime': {
          // Dreamy ascending harp/celesta sparkle
          [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((freq, idx) => {
            const t = now + idx * 0.065;
            const osc = track(ctx.createOscillator());
            const g = track(ctx.createGain());
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, t);
            g.gain.setValueAtTime(0.085, t);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
            osc.connect(g);
            g.connect(master);
            osc.start(t);
            osc.stop(t + 0.58);
          });
          break;
        }
      }
    } catch {
      // Ignore Web Audio synthesis errors on restricted browsers
    }

    this.activeSfxNodes = tracked;
  }
}

export const vnSound = new VNSoundEngine();
