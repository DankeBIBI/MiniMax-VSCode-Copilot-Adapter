interface Sample {
  t: number;
  tokens: number;
}

/** Tracks a sliding-window token generation rate for the status bar. */
export class RateTracker {
  private samples: Sample[] = [];
  private lastRecord = 0;
  private lastRate = 0;
  private lastRateAt = 0;
  private readonly windowMs = 5_000;
  private readonly minSpanMs = 1_000;
  private readonly idleMs = 3_000;
  private readonly holdMs = 120_000;

  record(chars: number): void {
    if (chars <= 0) return;
    const now = Date.now();
    this.samples.push({ t: now, tokens: Math.max(1, Math.round(chars / 4)) });
    this.lastRecord = now;
    this.prune(now);
    this.lastRate = this.computeRate(now);
    this.lastRateAt = now;
  }

  rate(): number {
    const now = Date.now();
    if (now - this.lastRecord <= this.idleMs) {
      const live = this.computeRate(now);
      if (live > 0) {
        this.lastRate = live;
        this.lastRateAt = now;
      }
      return live;
    }
    if (now - this.lastRateAt < this.holdMs) return this.lastRate;
    return 0;
  }

  format(): string {
    const value = this.rate();
    return value > 0 ? `${value.toFixed(1)} t/s` : '';
  }

  private computeRate(now: number): number {
    this.prune(now);
    if (this.samples.length === 0) return 0;
    const total = this.samples.reduce((sum, s) => sum + s.tokens, 0);
    const last = this.samples[this.samples.length - 1].t;
    const spanMs = Math.max(this.minSpanMs, last - this.samples[0].t);
    return total / (spanMs / 1_000);
  }

  private prune(now: number): void {
    const cutoff = now - this.windowMs;
    while (this.samples.length > 0 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
  }
}
