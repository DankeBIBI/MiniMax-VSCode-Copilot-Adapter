export interface UsageSummary {
  totalCount: number;
  totalCost: number;
  averageCost: number;
  successRate: number;
  completedCount: number;
  failedCount: number;
  totalTokensIn: number;
  totalTokensOut: number;
  totalTokens: number;
  totalMonthlyCredits: number;
  periodStart: string;
}

export interface WindowLimit {
  used: number;
  cap: number;
  exceeded: boolean;
  resetAt: number;
}

export interface CreditsInfo {
  monthlyCredits: number;
  purchasedCredits: number;
  freeCredits: number;
  fiveHour: WindowLimit;
  weekly: WindowLimit;
  monthly: WindowLimit;
}

/** 趋势时间范围：当日 / 近 7 天 / 近 30 天 */
export type OverviewPeriod = '1d' | '7d' | '30d';

export interface TrendModelSlice {
  model: string;
  token: number;
}

export interface TrendPoint {
  label: string;
  total: number;
  models: TrendModelSlice[];
}

export interface UsageOverview {
  /** 语言模型 token 总量 */
  languageTokens: number;
  /** 缓存命中率（百分比，0-100） */
  cacheHitPercent: number;
  videoCount: number;
  speechCharCount: number;
  trend: TrendPoint[];
  trendTotal: number;
  trendAverage: number;
}

export interface UsageData {
  summary: UsageSummary;
  credits: CreditsInfo;
  /** 三个时间范围的趋势，缺失表示该范围拉取失败 */
  overview?: Partial<Record<OverviewPeriod, UsageOverview>>;
  fetchedAt: number;
}

const OPEN_BASE = 'https://api.minimaxi.com';

interface RemainsRaw {
  model_remains?: Array<{
    model_name?: string;
    current_interval_total_count?: number;
    current_interval_usage_count?: number;
    current_interval_remaining_percent?: number;
    current_interval_status?: number;
    current_weekly_total_count?: number;
    current_weekly_usage_count?: number;
    current_weekly_remaining_percent?: number;
    current_weekly_status?: number;
    current_interval_used_percent?: string;
    current_weekly_used_percent?: string;
    remains_time?: number;
    weekly_remains_time?: number;
    start_time?: number;
    end_time?: number;
    weekly_end_time?: number;
  }>;
}

interface OverviewRaw {
  language_model_token?: number;
  cache_hit_percent?: string;
  video_count?: number;
  speech_char_count?: number;
  trend?: Array<{
    time_label?: string;
    total_token?: number;
    models?: Array<{ model?: string; token?: number }>;
  }>;
  trend_total_token?: number;
  trend_average_token?: number;
  base_resp?: { status_code?: number; status_msg?: string };
}

/** 开放平台配额接口（Bearer API Key 鉴权）。 */
async function getOpenJson<T>(path: string, apiKey: string): Promise<T> {
  const response = await fetch(`${OPEN_BASE}${path}`, {
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`MiniMax API ${response.status}: ${text.slice(0, 200)}`);
  }
  return await response.json() as T;
}

/**
 * 拉取用量。配额走开放平台接口（只需 API Key）；
 * 趋势图表由登录时抓取的原始 JSON 提供，无需 Cookie。
 */
export async function fetchUsage(
  apiKey: string,
  overviewPayload?: Partial<Record<OverviewPeriod, string>>,
): Promise<UsageData> {
  const remainsRaw = await getOpenJson<RemainsRaw>('/v1/api/openplatform/coding_plan/remains', apiKey);

  const overview: Partial<Record<OverviewPeriod, UsageOverview>> = {};
  for (const period of ['1d', '7d', '30d'] as const) {
    const raw = overviewPayload?.[period];
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as OverviewRaw;
      if (parsed.base_resp?.status_code === 0 || parsed.language_model_token !== undefined) {
        overview[period] = toOverview(parsed);
      }
    } catch {
      // 忽略损坏的缓存数据
    }
  }

  const general = remainsRaw.model_remains?.find((m) => m.model_name === 'general') ?? remainsRaw.model_remains?.[0];
  // 开放接口给的是「剩余百分比」，换算成「已用百分比」。
  const fiveHourUsed = toUsedPercent(general?.current_interval_remaining_percent, general?.current_interval_used_percent);
  const weeklyUsed = toUsedPercent(general?.current_weekly_remaining_percent, general?.current_weekly_used_percent);

  const totalTokens = overview['30d']?.languageTokens ?? 0;
  const summary: UsageSummary = {
    totalCount: general?.current_interval_usage_count ?? 0,
    totalCost: 0,
    averageCost: 0,
    successRate: 100,
    completedCount: 0,
    failedCount: 0,
    totalTokensIn: 0,
    totalTokensOut: 0,
    totalTokens,
    totalMonthlyCredits: 0,
    periodStart: new Date().toISOString(),
  };

  return {
    summary,
    credits: {
      monthlyCredits: 0,
      purchasedCredits: 0,
      freeCredits: 0,
      fiveHour: {
        used: fiveHourUsed,
        // status=3 表示不限额，官网显示「无限制」。
        cap: general?.current_interval_status === 3 ? 0 : 100,
        exceeded: general?.current_interval_status === 3,
        resetAt: general?.end_time ?? 0,
      },
      weekly: {
        used: weeklyUsed,
        cap: general?.current_weekly_status === 3 ? 0 : 100,
        exceeded: general?.current_weekly_status === 3,
        resetAt: general?.weekly_end_time ?? 0,
      },
      monthly: { used: 0, cap: 0, exceeded: false, resetAt: 0 },
    },
    overview: Object.keys(overview).length > 0 ? overview : undefined,
    fetchedAt: Date.now(),
  };
}

/** 优先用 remaining_percent 换算，回退到 used_percent 字符串。 */
function toUsedPercent(remainingPercent: unknown, usedPercent?: string): number {
  if (typeof remainingPercent === 'number' && Number.isFinite(remainingPercent)) {
    return Math.max(0, Math.min(100, 100 - remainingPercent));
  }
  return Number.parseFloat(String(usedPercent ?? '0')) || 0;
}

function toOverview(raw: OverviewRaw): UsageOverview {
  const trend: TrendPoint[] = (raw.trend ?? [])
    .filter((point) => typeof point.time_label === 'string')
    .map((point) => ({
      label: point.time_label ?? '',
      total: point.total_token ?? 0,
      models: (point.models ?? [])
        .filter((slice) => typeof slice.model === 'string' && slice.model.length > 0)
        .map((slice) => ({ model: slice.model as string, token: slice.token ?? 0 })),
    }));

  return {
    languageTokens: raw.language_model_token ?? 0,
    cacheHitPercent: Number.parseFloat(String(raw.cache_hit_percent ?? '0')) || 0,
    videoCount: raw.video_count ?? 0,
    speechCharCount: raw.speech_char_count ?? 0,
    trend,
    trendTotal: raw.trend_total_token ?? 0,
    trendAverage: raw.trend_average_token ?? 0,
  };
}

export function resetCountdown(resetAt: number): string {
  if (!resetAt) return '—';
  const ms = resetAt - Date.now();
  if (ms <= 0) return 'now';
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function formatAmount(value: number): string {
  if (Number.isInteger(value)) return String(value);
  if (value >= 1_000) return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (value >= 10) return value.toFixed(1);
  return value.toFixed(2);
}

export function statusText(data: UsageData): string {
  const pct = (used: number, cap: number): number => cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  const five = pct(data.credits.fiveHour.used, data.credits.fiveHour.cap);
  const week = pct(data.credits.weekly.used, data.credits.weekly.cap);
  return `MiniMax ${five}%·${week}%`;
}
