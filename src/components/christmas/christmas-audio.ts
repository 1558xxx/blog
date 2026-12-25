// ============================================================================
// Modern Festive Christmas BGM Synthesizer (Web Audio API)
// 风格：现代梦幻轻爵士流行圣诞风（Warm Rhodes 电钢琴 + 钢片琴旋律 + 轻柔雪橇铃 + 立体声混响）
// 零外部 MP3 依赖、永不 404、支持平滑淡入淡出与无缝循环播放
// ============================================================================

const BPM = 104
const STEP_SEC = 60 / BPM / 2 // Eighth-note step (~0.288s)

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

// 8-bar modern cozy Christmas progression (F Major / D Minor lush 7th & 9th voicings)
// Each chord lasts 8 eighth-notes (1 bar)
const CHORDS: { bass: number; notes: number[] }[] = [
  { bass: 53, notes: [65, 69, 72, 76] }, // Fmaj7
  { bass: 52, notes: [64, 67, 71, 74] }, // Em7
  { bass: 50, notes: [62, 65, 69, 72, 76] }, // Dm9
  { bass: 48, notes: [60, 64, 67, 71, 74] }, // Cmaj9
  { bass: 46, notes: [58, 62, 65, 69] }, // Bbmaj7
  { bass: 57, notes: [64, 67, 69, 72] }, // Am7
  { bass: 55, notes: [62, 65, 67, 70, 74] }, // Gm9
  { bass: 48, notes: [60, 64, 67, 70, 74] } // C9 (warm festive turnaround)
]

// 64 eighth-note steps (8 bars) — bright, modern, uplifting winter celesta melody
// null = rest
const MELODY: (number | null)[] = [
  // Bar 1 (Fmaj7)
  81, null, 84, null, 86, null, 84, 81,
  // Bar 2 (Em7)
  79, null, 83, null, 84, null, 79, null,
  // Bar 3 (Dm9)
  77, null, 81, null, 84, null, 81, 79,
  // Bar 4 (Cmaj9)
  76, null, 79, null, 84, null, null, null,
  // Bar 5 (Bbmaj7)
  82, null, 81, null, 79, null, 77, 79,
  // Bar 6 (Am7)
  81, null, 84, null, 88, null, 84, null,
  // Bar 7 (Gm9)
  86, null, 84, 82, 81, null, 79, null,
  // Bar 8 (C9)
  79, null, 81, null, 84, null, 86, null
]

// Gentle sparkling arpeggio counter-notes on select steps
const SPARKLES: (number | null)[] = [
  null, 88, null, null, null, 89, null, null,
  null, 86, null, null, null, 88, null, null,
  null, 88, null, null, null, 86, null, null,
  null, 84, null, 86, null, 88, null, null,
  null, 86, null, null, null, 84, null, null,
  null, 88, null, null, null, 91, null, null,
  null, 89, null, null, null, 86, null, null,
  null, 84, null, 86, null, 88, null, 91
]

export class ChristmasBgmEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private dryBus: GainNode | null = null
  private wetBus: GainNode | null = null
  private noiseBuf: AudioBuffer | null = null
  private timer: number | null = null
  private step = 0
  private nextNoteTime = 0
  private playing = false

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null

    if (!this.ctx) {
      const ctx = new AC()
      this.ctx = ctx

      const master = ctx.createGain()
      master.gain.value = 0.0001
      master.connect(ctx.destination)
      this.masterGain = master

      const dry = ctx.createGain()
      dry.gain.value = 0.85
      dry.connect(master)
      this.dryBus = dry

      // Lush dreamy stereo-like echo/reverb bus (two filtered feedback delays)
      const wet = ctx.createGain()
      wet.gain.value = 0.36
      const delayA = ctx.createDelay(1.0)
      delayA.delayTime.value = STEP_SEC * 1.5
      const delayB = ctx.createDelay(1.0)
      delayB.delayTime.value = STEP_SEC * 2.25
      const fbA = ctx.createGain()
      fbA.gain.value = 0.34
      const fbB = ctx.createGain()
      fbB.gain.value = 0.28
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 3400

      wet.connect(lp)
      lp.connect(delayA)
      lp.connect(delayB)
      delayA.connect(fbA)
      fbA.connect(delayB)
      delayB.connect(fbB)
      fbB.connect(delayA)
      delayA.connect(master)
      delayB.connect(master)
      this.wetBus = wet

      // Pre-generate short white noise buffer for crisp winter sleigh bells
      const len = Math.floor(ctx.sampleRate * 0.14)
      const buf = ctx.createBuffer(1, len, ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1
      }
      this.noiseBuf = buf
    }
    return this.ctx
  }

  public async start(): Promise<boolean> {
    const ctx = this.ensureContext()
    if (!ctx || !this.masterGain) return false

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume()
      } catch {
        return false
      }
    }
    if (ctx.state !== 'running') return false

    const now = ctx.currentTime
    this.masterGain.gain.cancelScheduledValues(now)
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now)
    this.masterGain.gain.linearRampToValueAtTime(0.32, now + 1.0)

    if (!this.playing) {
      this.playing = true
      this.nextNoteTime = now + 0.06
      this.timer = window.setInterval(() => this.scheduler(), 60)
    }
    return true
  }

  public stop(): void {
    this.playing = false
    if (this.timer !== null) {
      window.clearInterval(this.timer)
      this.timer = null
    }
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime
      this.masterGain.gain.cancelScheduledValues(now)
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now)
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.3)
    }
  }

  public dispose(): void {
    this.stop()
    if (this.ctx) {
      this.ctx.close().catch(() => {})
      this.ctx = null
    }
  }

  public isRunning(): boolean {
    return this.playing && this.ctx?.state === 'running'
  }

  private scheduler(): void {
    if (!this.ctx || !this.playing) return
    const lookahead = 0.16
    while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
      this.scheduleStep(this.step, this.nextNoteTime)
      this.nextNoteTime += STEP_SEC
      this.step = (this.step + 1) % 64
    }
  }

  private scheduleStep(step: number, time: number): void {
    const bar = Math.floor(step / 8)
    const beatInBar = step % 8
    const chord = CHORDS[bar]

    // 1. Warm Rhodes Pad + Sub-Bass on downbeat of each bar (and gentle re-articulation on beat 4)
    if (beatInBar === 0) {
      this.playWarmChord(chord.notes, time, STEP_SEC * 7.8, 0.085)
      this.playBass(chord.bass, time, STEP_SEC * 7.6, 0.14)
    } else if (beatInBar === 4) {
      this.playWarmChord(chord.notes.slice(1), time, STEP_SEC * 3.8, 0.045)
    }

    // 2. Modern Sparkling Celesta Melody
    const mel = MELODY[step]
    if (mel !== null) {
      this.playCelesta(mel, time, STEP_SEC * 2.2, 0.16)
    }

    // 3. High Shimmering Wind-Chime Sparkles
    const sp = SPARKLES[step]
    if (sp !== null) {
      this.playCelesta(sp, time, STEP_SEC * 1.4, 0.055)
    }

    // 4. Gentle Modern Sleigh Bells (light groove on beats 2, 3, 6, 7)
    if (beatInBar === 2 || beatInBar === 6) {
      this.playSleighBell(time, 0.065)
    } else if (beatInBar === 3 || beatInBar === 7) {
      this.playSleighBell(time, 0.028)
    }

    // 5. Soft Lo-Fi Cozy Kick on beat 0 & 4
    if (beatInBar === 0 || beatInBar === 4) {
      this.playSoftKick(time, beatInBar === 0 ? 0.13 : 0.08)
    }
  }

  private playWarmChord(notes: number[], time: number, dur: number, vol: number): void {
    if (!this.ctx || !this.dryBus || !this.wetBus) return
    const ctx = this.ctx
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(1450, time)
    filter.frequency.exponentialRampToValueAtTime(680, time + dur)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(vol, time + 0.08)
    env.gain.exponentialRampToValueAtTime(vol * 0.55, time + dur * 0.65)
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur)

    filter.connect(env)
    env.connect(this.dryBus)
    env.connect(this.wetBus)

    for (const n of notes) {
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(midiToFreq(n), time)
      osc.connect(filter)
      osc.start(time)
      osc.stop(time + dur + 0.05)
    }
  }

  private playBass(midi: number, time: number, dur: number, vol: number): void {
    if (!this.ctx || !this.dryBus) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(midiToFreq(midi), time)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(vol, time + 0.05)
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur)

    osc.connect(env)
    env.connect(this.dryBus)
    osc.start(time)
    osc.stop(time + dur + 0.05)
  }

  private playCelesta(midi: number, time: number, dur: number, vol: number): void {
    if (!this.ctx || !this.dryBus || !this.wetBus) return
    const ctx = this.ctx
    const freq = midiToFreq(midi)

    // Fundamental sine + crystalline 2nd harmonic chime
    const osc1 = ctx.createOscillator()
    osc1.type = 'sine'
    osc1.frequency.setValueAtTime(freq, time)

    const osc2 = ctx.createOscillator()
    osc2.type = 'sine'
    osc2.frequency.setValueAtTime(freq * 2, time)

    const g1 = ctx.createGain()
    g1.gain.setValueAtTime(0.0001, time)
    g1.gain.linearRampToValueAtTime(vol, time + 0.012)
    g1.gain.exponentialRampToValueAtTime(0.0001, time + dur)

    const g2 = ctx.createGain()
    g2.gain.setValueAtTime(0.0001, time)
    g2.gain.linearRampToValueAtTime(vol * 0.28, time + 0.008)
    g2.gain.exponentialRampToValueAtTime(0.0001, time + dur * 0.45)

    osc1.connect(g1)
    osc2.connect(g2)
    g1.connect(this.dryBus)
    g1.connect(this.wetBus)
    g2.connect(this.wetBus)

    osc1.start(time)
    osc2.start(time)
    osc1.stop(time + dur + 0.05)
    osc2.stop(time + dur * 0.5 + 0.05)
  }

  private playSleighBell(time: number, vol: number): void {
    if (!this.ctx || !this.noiseBuf || !this.wetBus || !this.dryBus) return
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf

    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(6800, time)
    bp.Q.value = 3.2

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(vol, time + 0.01)
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.11)

    src.connect(bp)
    bp.connect(env)
    env.connect(this.dryBus)
    env.connect(this.wetBus)
    src.start(time)
    src.stop(time + 0.13)
  }

  private playSoftKick(time: number, vol: number): void {
    if (!this.ctx || !this.dryBus) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(115, time)
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.12)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(vol, time + 0.008)
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.18)

    osc.connect(env)
    env.connect(this.dryBus)
    osc.start(time)
    osc.stop(time + 0.2)
  }
}
