// ============================================================================
// High-Energy Christmas EDM Audio Player + Real-Time Bass Spectrum Analyser
// 播放本地同源高燃圣诞电音 (/audio/christmas-bass.mp3)
// 通过 Web Audio AnalyserNode 实时提取重低音能量，驱动圣诞树彩灯、烟花与树顶星星卡点律动
// ============================================================================

const TRACK_URL = '/audio/christmas-bass.mp3'

export class ChristmasBgmEngine {
  private audio: HTMLAudioElement | null = null
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private freqData: Uint8Array<ArrayBuffer> | null = null
  private playing = false
  private fadeTimer: number | null = null
  private lastSampleMs = 0
  private smoothBeat = 0

  private ensureAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined') return null
    if (!this.audio) {
      const el = new Audio(TRACK_URL)
      el.loop = true
      el.preload = 'auto'
      el.crossOrigin = 'anonymous'
      el.volume = 0.72
      this.audio = el
    }
    return this.audio
  }

  private ensureAnalyser(): void {
    if (!this.audio || this.ctx || typeof window === 'undefined') return
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    try {
      const ctx = new AC()
      const src = ctx.createMediaElementSource(this.audio)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      analyser.smoothingTimeConstant = 0.72
      src.connect(analyser)
      analyser.connect(ctx.destination)
      this.ctx = ctx
      this.analyser = analyser
      this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))
    } catch {
      // Fallback: audio still plays cleanly even if Web Audio analyser cannot attach
    }
  }

  public async start(resetToIntro = false): Promise<boolean> {
    const el = this.ensureAudio()
    if (!el) return false

    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer)
      this.fadeTimer = null
    }

    if (resetToIntro) {
      el.currentTime = 0
    }
    el.volume = 0.75

    this.ensureAnalyser()
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume()
      } catch {
        // ignore
      }
    }

    try {
      await el.play()
      this.playing = true
      return true
    } catch {
      this.playing = false
      return false
    }
  }

  public resetIntroClock(): void {
    if (this.audio) {
      this.audio.currentTime = 0
    }
  }

  public stop(): void {
    this.playing = false
    const el = this.audio
    if (!el) return
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer)
      this.fadeTimer = null
    }
    // Smooth 320ms fade-out so stopping when entering the blog feels silky
    const stepVol = Math.max(0.05, el.volume / 8)
    this.fadeTimer = window.setInterval(() => {
      if (el.volume > stepVol) {
        el.volume = Math.max(0, el.volume - stepVol)
      } else {
        el.volume = 0
        el.pause()
        if (this.fadeTimer !== null) {
          window.clearInterval(this.fadeTimer)
          this.fadeTimer = null
        }
      }
    }, 40)
  }

  public dispose(): void {
    this.stop()
    if (this.audio) {
      this.audio.pause()
      this.audio.src = ''
      this.audio = null
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {})
      this.ctx = null
    }
    this.analyser = null
    this.freqData = null
  }

  // Exact playback timestamp of the MP3 so visuals lock frame-for-frame to real song drops
  public getAudioIntroTime(): number | null {
    if (!this.playing || !this.audio || this.audio.paused) return null
    return this.audio.currentTime
  }

  // Real-time sub-bass / kick energy in [0, 1] (throttled & smoothed for 60/120fps zero-jank)
  public getBeatPulse(): number {
    if (!this.playing || !this.analyser || !this.freqData) {
      this.smoothBeat *= 0.85
      return this.smoothBeat
    }
    const now = performance.now()
    if (now - this.lastSampleMs >= 33) {
      this.lastSampleMs = now
      this.analyser.getByteFrequencyData(this.freqData)
      let sum = 0
      const bins = Math.min(8, this.freqData.length)
      for (let i = 0; i < bins; i++) {
        sum += this.freqData[i]
      }
      const norm = sum / (bins * 255)
      const target = Math.max(0, Math.min(1, (norm - 0.22) * 1.55))
      this.smoothBeat += (target - this.smoothBeat) * 0.45
    }
    return this.smoothBeat
  }
}
