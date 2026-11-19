/**
 * One Euro filter (Casiez et al. 2012): low lag while moving, heavy smoothing
 * while still — what face-landmark jitter needs. Lower minCutoff = smoother at
 * rest; higher beta = less lag on fast turns.
 */
class LowPass {
  private y: number | null = null
  filter(x: number, alpha: number): number {
    this.y = this.y === null ? x : alpha * x + (1 - alpha) * this.y
    return this.y
  }
  get last() { return this.y }
  reset() { this.y = null }
}

const alpha = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff)
  return 1 / (1 + tau / dt)
}

export class OneEuro {
  private x = new LowPass()
  private dx = new LowPass()
  private lastT: number | null = null

  constructor(public minCutoff = 1, public beta = 0.01, public dCutoff = 1) {}

  /** t in seconds. */
  filter(value: number, t: number): number {
    const prev = this.x.last
    const dt = this.lastT === null ? 1 / 30 : Math.max(1e-4, t - this.lastT)
    this.lastT = t
    const deriv = prev === null ? 0 : (value - prev) / dt
    const edx = this.dx.filter(deriv, alpha(this.dCutoff, dt))
    const cutoff = this.minCutoff + this.beta * Math.abs(edx)
    return this.x.filter(value, alpha(cutoff, dt))
  }

  reset() {
    this.x.reset()
    this.dx.reset()
    this.lastT = null
  }
}

/** A bank of filters for a fixed set of named channels. */
export class OneEuroBank<K extends string> {
  private f = new Map<K, OneEuro>()
  constructor(private make: (k: K) => OneEuro) {}
  filter(k: K, v: number, t: number): number {
    let f = this.f.get(k)
    if (!f) this.f.set(k, (f = this.make(k)))
    return f.filter(v, t)
  }
  reset() { for (const f of this.f.values()) f.reset() }
}

/**
 * Constant-velocity extrapolation: value + velocity × lead, to hide part of
 * the camera → phone → G2 latency on head turns. The velocity is EMA-smoothed
 * so tracking jitter is not amplified; it overshoots briefly when a turn stops,
 * so keep the lead below the measured send → shown time.
 */
export class Predictor {
  private last: number | null = null
  private lastT = 0
  private v = 0

  constructor(public smoothing = 0.3) {}

  /** t and leadS in seconds. */
  predict(value: number, t: number, leadS: number): number {
    if (this.last !== null) {
      const dt = t - this.lastT
      if (dt > 1e-4) this.v += this.smoothing * ((value - this.last) / dt - this.v)
    }
    this.last = value
    this.lastT = t
    return value + this.v * leadS
  }

  reset() {
    this.last = null
    this.v = 0
  }
}
