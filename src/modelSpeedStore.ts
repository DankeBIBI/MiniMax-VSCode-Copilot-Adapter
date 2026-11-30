export interface ModelSpeed {
  model: string;
  peak: number;
  low: number;
  samples: number;
  updatedAt: number;
}

const STORAGE_KEY = 'minimaxAdapter.modelSpeeds';
const MAX_RATE = 1_000;

interface Persisted {
  [model: string]: Omit<ModelSpeed, 'model'>;
}

/** Persists per-model peak/low token-generation rates. */
export class ModelSpeedStore {
  private data = new Map<string, ModelSpeed>();

  constructor(private readonly memento: { get<T>(key: string): T | undefined; update(key: string, value: unknown): Thenable<void> }) {
    const saved = memento.get<Persisted>(STORAGE_KEY);
    if (saved && typeof saved === 'object') {
      for (const [model, entry] of Object.entries(saved)) {
        if (entry && validRate(entry.peak) && validRate(entry.low)) {
          this.data.set(model, {
            model,
            peak: entry.peak,
            low: entry.low,
            samples: validCount(entry.samples),
            updatedAt: validCount(entry.updatedAt) || Date.now(),
          });
        }
      }
    }
  }

  record(model: string, rate: number): void {
    if (!model || !Number.isFinite(rate) || rate <= 0 || rate > MAX_RATE) return;
    const existing = this.data.get(model);
    if (existing) {
      existing.peak = Math.max(existing.peak, rate);
      // 用指数滑动平均更新典型值：一次性异常（如被取消的极短请求）不会永久拉低读数。
      existing.low = existing.low * 0.7 + rate * 0.3;
      existing.samples += 1;
      existing.updatedAt = Date.now();
    } else {
      this.data.set(model, { model, peak: rate, low: rate, samples: 1, updatedAt: Date.now() });
    }
    void this.persist();
  }

  all(): ModelSpeed[] {
    return [...this.data.values()].sort((a, b) => b.peak - a.peak);
  }

  clear(): void {
    this.data.clear();
    void this.persist();
  }

  private persist(): void {
    const obj: Persisted = {};
    for (const [model, entry] of this.data) {
      obj[model] = { peak: entry.peak, low: entry.low, samples: entry.samples, updatedAt: entry.updatedAt };
    }
    void this.memento.update(STORAGE_KEY, obj);
  }
}

function validRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_RATE;
}

function validCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}
