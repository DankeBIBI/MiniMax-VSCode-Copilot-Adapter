import * as vscode from 'vscode';
import { fetchUsage, formatAmount, type UsageData } from './usage';
import { UsagePanel } from './usagePanel';
import type { RateTracker } from './rate';
import type { ModelSpeedStore } from './modelSpeedStore';
import { strings } from './i18n';

/** Status-bar item showing live usage; hover shows a compact summary. */
export class UsageStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private timer: ReturnType<typeof setInterval> | undefined;
  private rateTimer: ReturnType<typeof setInterval> | undefined;
  private data: UsageData | undefined;
  private error: string | undefined;
  private disposed = false;
  private refreshing = false;
  /** 上次写入的提示内容，用于跳过无变化的重复赋值。 */
  private tooltipValue = '';

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly getApiKey: () => Promise<string | undefined>,
    private readonly getOverview: () => Promise<Record<string, string> | undefined>,
    private readonly rateTracker: RateTracker,
    private readonly modelSpeedStore: ModelSpeedStore,
  ) {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 1000);
    this.item.name = 'MiniMax Usage';
    this.item.command = 'minimaxAdapter.showUsage';
    this.item.text = 'MiniMax $(sync~spin)';
    this.item.show();

    this.timer = setInterval(() => void this.refresh(), 5 * 60 * 1000);
    this.rateTimer = setInterval(() => this.updateText(), 1_000);
    void this.refresh();
  }

  /** 配额走 API Key；趋势图表用登录时抓取的原始数据，无需 Cookie。 */
  async refresh(): Promise<void> {
    if (this.disposed || this.refreshing) return;
    this.refreshing = true;
    try {
      const apiKey = await this.getApiKey();
      if (this.disposed) return;
      if (!apiKey) {
        this.item.text = 'MiniMax $(key)';
        this.item.tooltip = strings().noKey;
        this.data = undefined;
        this.error = undefined;
        return;
      }
      const overview = await this.getOverview();
      if (this.disposed) return;
      try {
        this.data = await fetchUsage(apiKey, overview);
        this.error = undefined;
        this.updateText();
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error);
        this.data = undefined;
        this.item.text = 'MiniMax $(warning)';
        this.item.tooltip = `${strings().unavailable}: ${this.error}`;
      }
    } finally {
      this.refreshing = false;
    }
  }

  private updateText(): void {
    if (this.disposed) return;
    const rate = this.rateTracker.format();
    if (!this.data) {
      // 保留 refresh() 设置的状态文字，避免每秒覆盖成无信息的警告图标。
      const rateSuffix = rate ? ` $(arrow-up)${rate}` : '';
      if (this.item.text.includes('$(key)') || this.item.text.includes('$(beaker)')) {
        this.item.text = `${this.item.text.replace(/ \$\(arrow-up\).*$/, '')}${rateSuffix}`;
      }
      return;
    }
    const pct = (used: number, cap: number): number => cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
    const five = pct(this.data.credits.fiveHour.used, this.data.credits.fiveHour.cap);
    const week = pct(this.data.credits.weekly.used, this.data.credits.weekly.cap);
    const month = pct(this.data.credits.monthly.used, this.data.credits.monthly.cap);
    this.item.text = `MiniMax ${five}%·${week}%·${month}%${rate ? ` $(arrow-up)${rate}` : ''}`;
    // 提示内容不变就别重新赋值：每秒重设 tooltip 会让悬浮卡片反复重绘（闪烁）。
    const tooltip = this.buildTooltip();
    if (tooltip.value !== this.tooltipValue) {
      this.tooltipValue = tooltip.value;
      this.item.tooltip = tooltip;
    }
  }

  private buildTooltip(): vscode.MarkdownString {
    const t = strings();
    const md = new vscode.MarkdownString();
    if (!this.data) {
      md.appendMarkdown(`**${t.title}**\n\n${this.error ? `${t.unavailable}: ${this.error}` : t.noData}`);
      return md;
    }

    const s = this.data.summary;
    const c = this.data.credits;
    const pct = (used: number, cap: number): number => cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;

    // 悬停提示里不放实时速度：内容每秒变化会让悬浮卡片反复重绘（闪烁）。
    // 实时速度只在状态栏文字里显示。
    md.appendMarkdown(`**${t.title}**\n\n`);
    md.appendMarkdown(`${t.session} — ${t.resets} ${countdown(c.fiveHour.resetAt)}\n\n`);
    md.appendMarkdown(`**${pct(c.fiveHour.used, c.fiveHour.cap).toFixed(1)}%** · ${formatAmount(c.fiveHour.used)}/${formatAmount(c.fiveHour.cap)} ${t.used}\n\n`);
    md.appendMarkdown(`${t.weekly} — ${t.resets} ${countdown(c.weekly.resetAt)}\n\n`);
    md.appendMarkdown(`**${pct(c.weekly.used, c.weekly.cap).toFixed(1)}%** · ${formatAmount(c.weekly.used)}/${formatAmount(c.weekly.cap)} ${t.used}\n\n`);
    md.appendMarkdown(`${t.monthlyLimit} — ${t.resets} ${countdown(c.monthly.resetAt)}\n\n`);
    md.appendMarkdown(`**${pct(c.monthly.used, c.monthly.cap).toFixed(1)}%** · ${formatAmount(c.monthly.used)}/${formatAmount(c.monthly.cap)} ${t.used}\n\n`);
    md.appendMarkdown('---\n\n');
    md.appendMarkdown(`${t.requests}: **${s.totalCount}** · ${t.tokens}: **${formatNumber(s.totalTokens)}** · ${t.success}: **${s.successRate}%**\n\n`);
    md.appendMarkdown(`${t.inputTokens}: ${formatNumber(s.totalTokensIn)} · ${t.outputTokens}: ${formatNumber(s.totalTokensOut)} · ${t.cost}: $${s.totalCost.toFixed(4)}\n\n`);
    md.appendMarkdown(`*${t.clickDetails}*`);
    return md;
  }

  /** 无 API Key 先引导配置；无登录态则引导登录以加载图表。 */
  async showPanel(): Promise<void> {
    const apiKey = await this.getApiKey();
    if (!apiKey) {
      await vscode.commands.executeCommand('minimaxAdapter.setApiKey');
      return;
    }
    const overview = await this.getOverview();
    if (!overview) {
      await vscode.commands.executeCommand('minimaxAdapter.signIn');
      return;
    }
    UsagePanel.show(this.extensionUri, this.data, this.error, this.modelSpeedStore, this.rateTracker);
  }

  /** 仅在面板已打开时重绘，不触发登录引导（用于纯本地操作）。 */
  refreshPanelIfOpen(): void {
    UsagePanel.refreshIfOpen(this.data, this.error, this.modelSpeedStore, this.rateTracker);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== undefined) clearInterval(this.timer);
    if (this.rateTimer !== undefined) clearInterval(this.rateTimer);
    this.item.dispose();
  }
}

function countdown(resetAt: number): string {
  if (!resetAt) return '—';
  const ms = resetAt - Date.now();
  if (ms <= 0) return 'now';
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}
