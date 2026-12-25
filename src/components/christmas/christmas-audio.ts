// ============================================================================
// Modern Festive Christmas Medley Synthesizer & Beat-Sync Clock (120 BPM)
// 120 BPM => 1 beat = 0.5s, 1 eighth-note = 0.25s, 1 bar (4 beats) = 2.0s
// 经典圣诞旋律现代流行编曲：《Jingle Bells》+《We Wish You a Merry Christmas》+《Deck the Halls》
// 编曲配置：明亮圣诞钟琴 + 饱满弦乐合成铺底 + 金属雪橇铃 + 现代弹跳贝斯与轻鼓点 + 立体声混响
// ============================================================================

export const INTRO_BPM = 120
const EIGHTH = 60 / INTRO_BPM / 2 // 0.25s exact

function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12)
}

interface BarChord {
  bass: number
  notes: number[]
}

// 16-bar (128 eighth-notes = 32s) seamless festive Christmas medley in G Major
// Bars 0-3 (0s-8s):   Jingle Bells Chorus ("Jingle bells, jingle bells, jingle all the way...")
// Bars 4-7 (8s-16s):  We Wish You a Merry Christmas ("We wish you a Merry Christmas... Happy New Year!")
// Bars 8-11 (16s-24s): Deck the Halls ("Deck the halls with boughs of holly, fa la la la la...")
// Bars 12-15 (24s-32s): Grand Jingle Bells Climax ("Oh what fun it is to ride... Hey!")
const MEDLEY_CHORDS: BarChord[] = [
  // Bars 0-3: Jingle Bells (G - G - C - D7)
  { bass: 43, notes: [67, 71, 74, 78] }, // Gmaj7
  { bass: 43, notes: [67, 71, 74, 79] }, // G
  { bass: 48, notes: [67, 72, 76, 79] }, // Cmaj7
  { bass: 50, notes: [66, 69, 72, 74] }, // D7
  // Bars 4-7: We Wish You a Merry Christmas (G - C - A7/D - G)
  { bass: 43, notes: [67, 71, 74, 79] }, // G
  { bass: 48, notes: [67, 72, 76, 79] }, // C
  { bass: 50, notes: [66, 69, 72, 76] }, // D9
  { bass: 43, notes: [67, 71, 74, 79] }, // G
  // Bars 8-11: Deck the Halls (G - D - Em/C - G/D)
  { bass: 43, notes: [67, 71, 74, 78] }, // Gmaj7
  { bass: 50, notes: [66, 69, 74, 78] }, // Dmaj7
  { bass: 48, notes: [67, 72, 76, 79] }, // C
  { bass: 50, notes: [66, 69, 72, 74] }, // D7
  // Bars 12-15: Grand Jingle Bells Finale (G - C - Am7/D7 - G)
  { bass: 43, notes: [67, 71, 74, 79] }, // G
  { bass: 48, notes: [67, 72, 76, 79] }, // C
  { bass: 45, notes: [67, 69, 72, 76] }, // Am7 -> D7 feel
  { bass: 43, notes: [67, 71, 74, 79] } // G
]

// 128 eighth-note steps of unmistakable, sparkling Christmas melodies (in G Major, high bright register)
// G5=79, A5=81, B5=83, C6=84, D6=86, E6=88, F#6=90, G6=91
const MEDLEY_MELODY: (number | null)[] = [
  // ---- Bars 0-3: Jingle Bells Chorus ----
  // Bar 0: Jin-gle bells, jin-gle bells
  83, null, 83, null, 83, null, null, null,
  // Bar 1: Jin-gle all the way!
  83, null, 83, null, 83, null, null, null,
  // Bar 2: Jin-gle all the way (B D G A B)
  83, null, 86, null, 79, null, 81, null,
  // Bar 3: B--- (sparkle turnaround)
  83, null, null, null, 86, null, 84, null,

  // ---- Bars 4-7: We Wish You a Merry Christmas ----
  // Bar 4: We wish you a Mer-ry Christ-mas
  74, null, 79, null, 79, 81, 79, 78,
  // Bar 5: We wish you a Mer-ry Christ-mas
  76, null, 76, null, 76, null, 81, null,
  // Bar 6: We wish you a Mer-ry Christ-mas
  81, 83, 81, 79, 78, null, 74, null,
  // Bar 7: And a Hap-py New Year!
  74, null, 83, null, 81, null, 79, null,

  // ---- Bars 8-11: Deck the Halls ----
  // Bar 8: Deck the halls with boughs of hol-ly
  86, null, null, 84, 83, null, 81, null,
  // Bar 9: Fa la la la la, la la la la!
  79, null, 81, null, 83, null, 79, null,
  // Bar 10: 'Tis the sea-son to be jol-ly
  81, 83, 84, 81, 83, null, null, 81,
  // Bar 11: Fa la la la la, la la la la!
  79, null, 78, null, 79, null, null, null,

  // ---- Bars 12-15: Grand Jingle Bells Climax ----
  // Bar 12: Oh what fun it is to ride
  84, null, 84, null, 84, null, 84, null,
  // Bar 13: In a one-horse o-pen sleigh
  84, null, 83, null, 83, null, 83, 83,
  // Bar 14: Jin-gle bells, jin-gle all the way!
  86, null, 86, null, 84, null, 81, null,
  // Bar 15: Hey!! (big festive bell chord)
  79, null, null, null, 91, null, null, null
]

export class ChristmasBgmEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private dryBus: GainNode | null = null
  private wetBus: GainNode | null = null
  private noiseBuf: AudioBuffer | null = null
  private timer: number | null = null

  private playing = false
  private step = 0
  private nextNoteTime = 0
  private introAnchorTime = 0 // AudioContext time when intro started (for exact A/V sync)
  private lastBeatTime = 0

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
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

      // Sparkling holiday hall reverb/delay bus
      const wet = ctx.createGain()
      wet.gain.value = 0.34
      const delayA = ctx.createDelay(1.0)
      delayA.delayTime.value = EIGHTH * 1.5
      const delayB = ctx.createDelay(1.0)
      delayB.delayTime.value = EIGHTH * 2.0
      const fbA = ctx.createGain()
      fbA.gain.value = 0.28
      const fbB = ctx.createGain()
      fbB.gain.value = 0.24
      const lp = ctx.createBiquadFilter()
      lp.type = 'lowpass'
      lp.frequency.value = 4800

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

      // Crisp white noise buffer for sleigh bells & shimmer
      const len = Math.floor(ctx.sampleRate * 0.16)
      const buf = ctx.createBuffer(1, len, ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1
      }
      this.noiseBuf = buf
    }
    return this.ctx
  }

  public async start(resetToIntro = false): Promise<boolean> {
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
    this.masterGain.gain.linearRampToValueAtTime(0.36, now + 0.5)

    if (resetToIntro || !this.playing) {
      if (resetToIntro) {
        this.step = 0
        this.introAnchorTime = now + 0.05
      }
      if (!this.playing) {
        this.playing = true
        this.nextNoteTime = now + 0.05
        if (!this.introAnchorTime) this.introAnchorTime = this.nextNoteTime
        this.timer = window.setInterval(() => this.scheduler(), 40)
      }
    }
    return true
  }

  public resetIntroClock(): void {
    if (this.ctx && this.playing) {
      this.step = 0
      this.nextNoteTime = this.ctx.currentTime + 0.05
      this.introAnchorTime = this.nextNoteTime
    }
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
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.25)
    }
  }

  public dispose(): void {
    this.stop()
    if (this.ctx) {
      this.ctx.close().catch(() => {})
      this.ctx = null
    }
  }

  // Returns exact audio-synced elapsed time (in seconds) if audio is running, else null
  public getAudioIntroTime(): number | null {
    if (!this.playing || !this.ctx || this.ctx.state !== 'running') return null
    return Math.max(0, this.ctx.currentTime - this.introAnchorTime)
  }

  // Returns a smooth 0..1 pulse that spikes sharply on every musical beat (for ornament/star glow sync)
  public getBeatPulse(): number {
    if (!this.playing || !this.ctx || this.ctx.state !== 'running') return 0
    const dt = this.ctx.currentTime - this.lastBeatTime
    if (dt < 0 || dt > 0.5) return 0
    return Math.pow(1 - dt / 0.5, 2.2)
  }

  // Celebratory magical glissando chime (synced to comet launch, supernova, grand reveal)
  public triggerChimeGliss(time?: number): void {
    if (!this.ctx || !this.playing) return
    const t0 = time ?? this.ctx.currentTime
    const notes = [74, 79, 83, 86, 91, 95, 98] // Sparkling G major harp sweep
    notes.forEach((n, idx) => {
      this.playChristmasBell(n, t0 + idx * 0.06, 0.7, 0.09)
    })
  }

  private scheduler(): void {
    if (!this.ctx || !this.playing) return
    const lookahead = 0.14
    while (this.nextNoteTime < this.ctx.currentTime + lookahead) {
      this.scheduleStep(this.step, this.nextNoteTime)
      this.nextNoteTime += EIGHTH
      this.step = (this.step + 1) % 128
    }
  }

  private scheduleStep(step: number, time: number): void {
    const bar = Math.floor(step / 8)
    const sub = step % 8 // 0..7 eighth notes in bar
    const chord = MEDLEY_CHORDS[bar]

    // Track beat timestamps for real-time visual pulsing
    if (sub % 2 === 0) {
      this.lastBeatTime = time
    }

    // Special intro cinematic glissandos synced to visual milestones:
    // Step 4 (1.0s): Comet launch shimmer
    // Step 22 (5.5s): Pre-supernova harp sweep
    // Step 44 (11.0s): Pre-grand-tree sweep into 12.0s reveal
    if (step === 4 || step === 22 || step === 44) {
      this.triggerChimeGliss(time)
    }

    // 1. Warm Festive Strings / Synth Pad on bar downbeat + upbeat bounce on beat 3
    if (sub === 0) {
      this.playWarmPad(chord.notes, time, EIGHTH * 7.8, 0.068)
    }

    // 2. Bouncy Modern Holiday Pop Bass (syncopated festive groove)
    if (sub === 0 || sub === 3 || sub === 4 || sub === 6) {
      const bassNote = sub === 6 ? chord.bass + 7 : chord.bass // fifth bounce on beat 4
      this.playPopBass(bassNote, time, EIGHTH * 1.4, sub === 0 ? 0.18 : 0.12)
    }

    // 3. Crisp Bright Christmas Glockenspiel / Bell Melody
    const mel = MEDLEY_MELODY[step]
    if (mel !== null) {
      this.playChristmasBell(mel, time, EIGHTH * 2.4, 0.21)
      // Add sparkling harmony a third below on strong beats for richness
      if (sub === 0 || sub === 4) {
        this.playChristmasBell(mel - 4, time, EIGHTH * 1.8, 0.075)
      }
    }

    // 4. Authentic Sleigh Bells shaking on EVERY beat (with brighter accent on beats 2 & 4)
    if (sub === 2 || sub === 6) {
      this.playSleighBells(time, 0.11, true)
    } else if (sub % 2 === 0) {
      this.playSleighBells(time, 0.055, false)
    } else if (sub === 3 || sub === 7) {
      this.playSleighBells(time, 0.032, false)
    }

    // 5. Modern Festive Pop Kick (beats 1 & 3) + Soft Snare/Clap (beats 2 & 4)
    if (sub === 0 || sub === 4) {
      this.playKick(time, sub === 0 ? 0.16 : 0.12)
    }
    if (sub === 2 || sub === 6) {
      this.playSoftSnap(time, 0.055)
    }
  }

  private playWarmPad(notes: number[], time: number, dur: number, vol: number): void {
    if (!this.ctx || !this.dryBus || !this.wetBus) return
    const ctx = this.ctx
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(1900, time)
    filter.frequency.exponentialRampToValueAtTime(1100, time + dur)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(vol, time + 0.12)
    env.gain.exponentialRampToValueAtTime(vol * 0.65, time + dur * 0.7)
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur)

    filter.connect(env)
    env.connect(this.dryBus)
    env.connect(this.wetBus)

    for (const n of notes) {
      const f = midiToFreq(n)
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(f, time)
      osc.connect(filter)
      osc.start(time)
      osc.stop(time + dur + 0.05)

      // Subtle detuned sawtooth layer for lush cinematic warmth
      const osc2 = ctx.createOscillator()
      osc2.type = 'sawtooth'
      osc2.frequency.setValueAtTime(f * 1.003, time)
      const g2 = ctx.createGain()
      g2.gain.value = 0.16
      osc2.connect(g2)
      g2.connect(filter)
      osc2.start(time)
      osc2.stop(time + dur + 0.05)
    }
  }

  private playPopBass(midi: number, time: number, dur: number, vol: number): void {
    if (!this.ctx || !this.dryBus) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(midiToFreq(midi), time)

    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(420, time)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(vol, time + 0.015)
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur)

    osc.connect(lp)
    lp.connect(env)
    env.connect(this.dryBus)
    osc.start(time)
    osc.stop(time + dur + 0.04)
  }

  // Sparkling Christmas glockenspiel / tubular bell tone (fundamental + crystalline overtones)
  private playChristmasBell(midi: number, time: number, dur: number, vol: number): void {
    if (!this.ctx || !this.dryBus || !this.wetBus) return
    const ctx = this.ctx
    const f = midiToFreq(midi)

    const osc1 = ctx.createOscillator()
    osc1.type = 'sine'
    osc1.frequency.setValueAtTime(f, time)

    const osc2 = ctx.createOscillator()
    osc2.type = 'sine'
    osc2.frequency.setValueAtTime(f * 2, time)

    const osc3 = ctx.createOscillator()
    osc3.type = 'sine'
    osc3.frequency.setValueAtTime(f * 3.01, time) // subtle bell metallic shimmer

    const g1 = ctx.createGain()
    g1.gain.setValueAtTime(0.0001, time)
    g1.gain.linearRampToValueAtTime(vol, time + 0.008)
    g1.gain.exponentialRampToValueAtTime(0.0001, time + dur)

    const g2 = ctx.createGain()
    g2.gain.setValueAtTime(0.0001, time)
    g2.gain.linearRampToValueAtTime(vol * 0.36, time + 0.006)
    g2.gain.exponentialRampToValueAtTime(0.0001, time + dur * 0.5)

    const g3 = ctx.createGain()
    g3.gain.setValueAtTime(0.0001, time)
    g3.gain.linearRampToValueAtTime(vol * 0.14, time + 0.004)
    g3.gain.exponentialRampToValueAtTime(0.0001, time + dur * 0.22)

    osc1.connect(g1)
    osc2.connect(g2)
    osc3.connect(g3)
    g1.connect(this.dryBus)
    g1.connect(this.wetBus)
    g2.connect(this.wetBus)
    g3.connect(this.wetBus)

    osc1.start(time)
    osc2.start(time)
    osc3.start(time)
    osc1.stop(time + dur + 0.05)
    osc2.stop(time + dur * 0.55 + 0.05)
    osc3.stop(time + dur * 0.25 + 0.05)
  }

  // Authentic bright sleigh bells: filtered noise jingle + tiny metallic bell pings
  private playSleighBells(time: number, vol: number, accent: boolean): void {
    if (!this.ctx || !this.noiseBuf || !this.dryBus || !this.wetBus) return
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf

    const hp = ctx.createBiquadFilter()
    hp.type = 'bandpass'
    hp.frequency.setValueAtTime(accent ? 7600 : 6800, time)
    hp.Q.value = 2.4

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(vol, time + 0.012)
    env.gain.exponentialRampToValueAtTime(0.0001, time + (accent ? 0.14 : 0.09))

    src.connect(hp)
    hp.connect(env)
    env.connect(this.dryBus)
    env.connect(this.wetBus)
    src.start(time)
    src.stop(time + 0.16)

    // Metallic jingle overtones on accent beats
    if (accent) {
      for (const freq of [5280, 6640, 7920]) {
        const bell = ctx.createOscillator()
        bell.type = 'sine'
        bell.frequency.setValueAtTime(freq, time)
        const bg = ctx.createGain()
        bg.gain.setValueAtTime(0.0001, time)
        bg.gain.linearRampToValueAtTime(vol * 0.16, time + 0.005)
        bg.gain.exponentialRampToValueAtTime(0.0001, time + 0.09)
        bell.connect(bg)
        bg.connect(this.wetBus)
        bell.start(time)
        bell.stop(time + 0.11)
      }
    }
  }

  private playKick(time: number, vol: number): void {
    if (!this.ctx || !this.dryBus) return
    const ctx = this.ctx
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(135, time)
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.1)

    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(vol, time + 0.006)
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.16)

    osc.connect(env)
    env.connect(this.dryBus)
    osc.start(time)
    osc.stop(time + 0.18)
  }

  private playSoftSnap(time: number, vol: number): void {
    if (!this.ctx || !this.noiseBuf || !this.dryBus) return
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(2400, time)
    bp.Q.value = 1.6
    const env = ctx.createGain()
    env.gain.setValueAtTime(0.0001, time)
    env.gain.linearRampToValueAtTime(vol, time + 0.004)
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.06)
    src.connect(bp)
    bp.connect(env)
    env.connect(this.dryBus)
    src.start(time)
    src.stop(time + 0.08)
  }
}
