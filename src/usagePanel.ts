import * as vscode from 'vscode';
import { type UsageData, type UsageOverview, type TrendPoint, resetCountdown, formatAmount } from './usage';
import { strings } from './i18n';
import type { ModelSpeedStore } from './modelSpeedStore';
import type { RateTracker } from './rate';

export class UsagePanel {
  private static current: UsagePanel | undefined;
  private readonly panel: vscode.WebviewPanel;
  private data: UsageData | undefined;
  private error: string | undefined;
  private store: ModelSpeedStore | undefined;
  private rateTracker: RateTracker | undefined;

  private constructor(panel: vscode.WebviewPanel) {
    this.panel = panel;
    panel.onDidDispose(() => {
      if (UsagePanel.current === this) UsagePanel.current = undefined;
    });
  }

  static show(
    extensionUri: vscode.Uri,
    data: UsageData | undefined,
    error: string | undefined,
    store?: ModelSpeedStore,
    rateTracker?: RateTracker,
  ): void {
    if (UsagePanel.current) {
      const current = UsagePanel.current;
      current.data = data;
      current.error = error;
      current.store = store;
      current.rateTracker = rateTracker;
      try {
        current.render();
        current.panel.reveal();
      } catch {
        // 面板在 await 期间被销毁，重建一个新的。
        UsagePanel.current = undefined;
      }
      if (UsagePanel.current) return;
    }
    const s = strings();
    const panel = vscode.window.createWebviewPanel(
      'minimaxUsage',
      s.title,
      vscode.ViewColumn.Beside,
      { enableScripts: false, enableCommandUris: true, retainContextWhenHidden: true },
    );
    panel.iconPath = vscode.Uri.joinPath(extensionUri, 'icon.png');
    UsagePanel.current = new UsagePanel(panel);
    UsagePanel.current.data = data;
    UsagePanel.current.error = error;
    UsagePanel.current.store = store;
    UsagePanel.current.rateTracker = rateTracker;
    UsagePanel.current.render();
  }

  private render(): void {
    this.panel.title = strings().title;
    this.panel.webview.html = buildHtml(this.data, this.error, this.store, this.rateTracker);
  }

  /** 面板已打开时刷新内容；未打开或已销毁则什么都不做。 */
  static refreshIfOpen(
    data: UsageData | undefined,
    error: string | undefined,
    store?: ModelSpeedStore,
    rateTracker?: RateTracker,
  ): void {
    const current = UsagePanel.current;
    if (!current) return;
    try {
      current.data = data;
      current.error = error;
      current.store = store;
      current.rateTracker = rateTracker;
      current.render();
    } catch {
      // 面板可能已被异步销毁，忽略以免向上抛异常。
      UsagePanel.current = undefined;
    }
  }
}

function pct(used: number, cap: number): number {
  return cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
}

/**
 * 限额行：对齐官方用量页的三列结构（标签 160px / 进度条自适应 / 数值 auto）。
 * cap 为 0 表示该窗口不限额，显示「无限制」而非 0%。
 */
function bar(
  label: string,
  used: number,
  cap: number,
  resetAt: number,
  color: string,
  s: ReturnType<typeof strings>,
): string {
  const unlimited = cap <= 0;
  const percent = pct(used, cap);
  const remaining = Math.max(0, cap - used);
  const width = unlimited ? 0 : percent;
  const valueText = unlimited
    ? s.unlimited
    : `${percent}%`;
  const footText = unlimited
    ? `${formatAmount(used)} ${s.used}`
    : `${formatAmount(used)} / ${formatAmount(cap)} ${s.used} · ${formatAmount(remaining)} ${s.left}`;
  return `
    <div class="limit-row">
      <div class="limit-meta">
        <b class="limit-label">${label}</b>
        <span class="limit-reset">${s.resets} ${resetCountdown(resetAt)}</span>
      </div>
      <div class="limit-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${width}">
        <div class="limit-fill" style="width:${width}%;background:${color}"></div>
        <div class="limit-seg"></div>
      </div>
      <div class="limit-value" style="color:${unlimited ? 'var(--vscode-descriptionForeground)' : color}">${valueText}</div>
      <div class="limit-foot">${footText}</div>
    </div>`;
}

/**
 * 趋势柱状图：Y 轴刻度与柱区共用同一高度基准，X 标签独立成行，
 * 避免标签挤占柱高导致轴线错位。
 */
function trendChart(points: readonly TrendPoint[], s: ReturnType<typeof strings>): string {
  if (points.length === 0) return `<p class="empty">${s.noTrendData}</p>`;
  const max = Math.max(...points.map((p) => p.total), 1);
  // 柱子多时标签会重叠，按密度抽稀：最多显示 8 个标签。
  const step = Math.max(1, Math.ceil(points.length / 8));

  const bars = points.map((point) => {
    const height = Math.max(1, Math.round((point.total / max) * 100));
    return `<div class="trend-col" title="${escapeHtml(point.label)} · ${formatNumber(point.total)}">
      <div class="trend-bar" style="height:${height}%"></div>
    </div>`;
  }).join('');

  const labels = points.map((point, index) => {
    const showLabel = index % step === 0 || index === points.length - 1;
    const label = showLabel ? point.label.slice(5) : '';
    return `<div class="trend-axis-item">${escapeHtml(label)}</div>`;
  }).join('');

  const yTicks = [1, 0.75, 0.5, 0.25, 0].map((ratio) =>
    `<div class="trend-tick">${formatNumber(Math.round(max * ratio))}</div>`).join('');

  return `<div class="trend-wrap">
    <div class="trend-y">${yTicks}</div>
    <div class="trend-main">
      <div class="trend-plot">${bars}</div>
      <div class="trend-axis">${labels}</div>
    </div>
  </div>`;
}

/**
 * 调用热力图：按 周几 × 周序 铺色块。
 * 时间标签是 YYYY-MM-DD，先归一到「周一..周日」再按周分列。
 */
function heatmap(points: readonly TrendPoint[], s: ReturnType<typeof strings>): string {
  if (points.length === 0) return `<p class="empty">${s.noTrendData}</p>`;
  const max = Math.max(...points.map((p) => p.total), 1);
  const dayNames = ['一', '二', '三', '四', '五', '六', '日'];

  const cells: Array<{ week: number; day: number; point: TrendPoint }> = [];
  // 用最小周起始时间作基准：服务端若乱序返回，负数 week 会导致格子丢失。
  const starts: Array<{ stamp: number; day: number; point: TrendPoint }> = [];
  for (const point of points) {
    const date = new Date(`${point.label}T00:00:00`);
    if (Number.isNaN(date.getTime())) continue;
    const startOfWeek = new Date(date);
    startOfWeek.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    startOfWeek.setHours(0, 0, 0, 0);
    starts.push({ stamp: startOfWeek.getTime(), day: (date.getDay() + 6) % 7, point });
  }
  if (starts.length === 0) return `<p class="empty">${s.noTrendData}</p>`;

  const weekBase = Math.min(...starts.map((item) => item.stamp));
  for (const item of starts) {
    const week = Math.round((item.stamp - weekBase) / (7 * 24 * 3_600_000));
    cells.push({ week, day: item.day, point: item.point });
  }

  const weekCount = Math.max(...cells.map((c) => c.week)) + 1;
  const grid = new Map<string, TrendPoint>();
  for (const cell of cells) grid.set(`${cell.week}:${cell.day}`, cell.point);

  // 用 SVG + viewBox 绘制：格子尺寸固定为 cell 像素，横纵间隙统一为 gap，
  // 整体宽度铺满父容器（宽度不足时等比缩小），保证任何容器下横纵边距始终一致。
  const cell = 14;
  const gap = 4;
  const gutter = 18;
  const headerH = 14;
  const width = gutter + weekCount * cell + (weekCount - 1) * gap;
  const height = headerH + 7 * cell + 6 * gap;
  const xOf = (w: number): number => gutter + w * (cell + gap);
  const yOf = (d: number): number => headerH + d * (cell + gap);

  // 列标签按官方样式显示月份，同月只标一次，避免连续重复。
  let lastMonth = '';
  const monthLabels: string[] = [];
  for (let w = 0; w < weekCount; w += 1) {
    const first = cells.find((c) => c.week === w);
    const month = first ? `${first.point.label.slice(5, 7)}月` : '';
    if (!month || month === lastMonth) continue;
    lastMonth = month;
    monthLabels.push(
      `<text x="${xOf(w) + cell / 2}" y="${headerH - 4}" text-anchor="middle">${escapeHtml(month)}</text>`,
    );
  }

  const dayLabels = dayNames.map((dayName, dayIndex) =>
    `<text x="${gutter - 6}" y="${yOf(dayIndex) + cell / 2}" text-anchor="end" dominant-baseline="middle">${dayName}</text>`,
  ).join('');

  const rects = dayNames.map((_, dayIndex) =>
    Array.from({ length: weekCount }, (_, w) => {
      const point = grid.get(`${w}:${dayIndex}`);
      const x = xOf(w);
      const y = yOf(dayIndex);
      if (!point) return `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" class="cell empty"></rect>`;
      const level = point.total === 0 ? 0 : Math.max(1, Math.ceil((point.total / max) * 4));
      return `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="3" class="cell lv${level}"><title>${escapeHtml(point.label)} · ${formatNumber(point.total)}</title></rect>`;
    }).join(''),
  ).join('');

  return `<div class="heat-wrap">
    <svg class="heat-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" role="img">
      ${monthLabels.join('')}
      ${dayLabels}
      ${rects}
    </svg>
    <div class="heat-legend"><span>${s.less}</span>
      <i class="heat-cell lv0"></i><i class="heat-cell lv1"></i><i class="heat-cell lv2"></i><i class="heat-cell lv3"></i><i class="heat-cell lv4"></i>
      <span>${s.more}</span>
    </div>
  </div>`;
}

/** 按模型汇总 token 占比，取前 6 个模型，其余合并。 */
function modelBreakdown(points: readonly TrendPoint[], s: ReturnType<typeof strings>): string {
  const totals = new Map<string, number>();
  for (const point of points) {
    for (const slice of point.models) {
      totals.set(slice.model, (totals.get(slice.model) ?? 0) + slice.token);
    }
  }
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  if (sorted.length === 0) return `<p class="empty">${s.noTrendData}</p>`;
  const grand = sorted.reduce((sum, [, value]) => sum + value, 0) || 1;
  const top = sorted.slice(0, 6);
  const restValue = sorted.slice(6).reduce((sum, [, value]) => sum + value, 0);
  const rows = [...top, ...(restValue > 0 ? [['其他', restValue] as [string, number]] : [])];

  const palette = ['--mm-pink', '--mm-pink-2', '--mm-pink-3', '--mm-pink-4', '--mm-pink-5', '--mm-pink-6', '--vscode-panel-border'];
  return `<div class="breakdown">${rows.map(([name, value], index) => {
    const percent = (value / grand) * 100;
    return `<div class="bd-row">
      <div class="bd-name" title="${escapeHtml(name)}"><i class="dot" style="background:var(${palette[index] ?? '--vscode-panel-border'})"></i>${escapeHtml(name)}</div>
      <div class="bd-track"><div class="bd-fill" style="width:${percent.toFixed(1)}%;background:var(${palette[index] ?? '--vscode-panel-border'})"></div></div>
      <div class="bd-val">${formatNumber(value)} · ${percent.toFixed(1)}%</div>
    </div>`;
  }).join('')}</div>`;
}

function speedChart(store: ModelSpeedStore | undefined, s: ReturnType<typeof strings>): string {
  const rows = store?.all() ?? [];
  if (rows.length === 0) {
    return `<p class="empty">${s.noSpeedData}</p>`;
  }
  const max = Math.max(...rows.map((r) => Math.max(r.peak, r.low)), 1);
  const bars = rows.map((r) => {
    // low 现在是典型速率的指数滑动平均，可能短暂高于历史峰值，先钳制再绘图。
    const typical = Math.min(r.low, r.peak);
    const peakPct = Math.round((r.peak / max) * 100);
    const hasRange = r.samples > 1 && typical < r.peak;
    const typicalPct = hasRange ? Math.round((typical / max) * 100) : 0;
    const typicalBar = hasRange
      ? `<div class="speed-low" style="width:${typicalPct}%" title="${s.low}: ${typical.toFixed(1)} t/s"></div>`
      : '';
    const valueText = hasRange
      ? `${s.peak} ${r.peak.toFixed(1)} · ${s.low} ${typical.toFixed(1)}`
      : `${r.peak.toFixed(1)} t/s`;
    return `
      <div class="speed-row">
        <div class="speed-label" title="${escapeHtml(r.model)}">${escapeHtml(r.model)}</div>
        <div class="speed-bars${hasRange ? '' : ' single'}">
          <div class="speed-peak" style="width:${peakPct}%" title="${s.peak}: ${r.peak.toFixed(1)} t/s"></div>
          ${typicalBar}
        </div>
        <div class="speed-vals">${valueText}</div>
      </div>`;
  }).join('');
  return `<div class="speed-chart">${bars}</div>`;
}

function buildHtml(data: UsageData | undefined, error: string | undefined, store: ModelSpeedStore | undefined, rateTracker?: RateTracker): string {
  const s = strings();
  const styles = `
    <style>
      body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 24px 28px; max-width: 1100px; margin: 0 auto; }
      h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; display: flex; align-items: center; gap: 8px; }
      h2 { font-size: 13px; font-weight: 600; margin: 26px 0 14px; text-transform: uppercase; letter-spacing: .08em; color: var(--vscode-descriptionForeground); border-bottom: 1px solid var(--vscode-panel-border); padding-bottom: 8px; }
      .sub { color: var(--vscode-descriptionForeground); font-size: 12px; margin-bottom: 24px; }
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; margin-bottom: 8px; }
      .card { border: 1px solid var(--vscode-panel-border); border-radius: 8px; padding: 16px 18px; position: relative; overflow: hidden; }
      .card::before { content: ''; position: absolute; top: 0; left: 0; width: 3px; height: 100%; background: var(--accent, var(--vscode-charts-blue)); }
      .card .k { font-size: 11px; text-transform: uppercase; color: var(--vscode-descriptionForeground); letter-spacing: .06em; display: flex; align-items: center; gap: 6px; }
      .card .v { font-size: 30px; font-weight: 600; margin-top: 8px; font-variant-numeric: tabular-nums; line-height: 1.1; }
      .card .sub2 { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 8px; font-variant-numeric: tabular-nums; }
      .limits { display: flex; flex-direction: column; border: 1px solid var(--vscode-panel-border); border-radius: 10px; padding: 4px 20px; }
      .limit-row { display: grid; grid-template-columns: 160px minmax(0, 1fr) auto; grid-template-areas: "meta bar value" "foot foot foot"; gap: 6px 24px; align-items: center; padding: 16px 0; border-bottom: 1px solid var(--vscode-panel-border); }
      .limit-row:last-child { border-bottom: 0; }
      .limit-meta { grid-area: meta; display: flex; flex-direction: column; }
      .limit-label { font-size: 13px; font-weight: 500; }
      .limit-reset { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 2px; }
      .limit-bar { grid-area: bar; position: relative; height: 10px; width: 100%; overflow: hidden; border-radius: 3px; background: var(--vscode-panel-border); }
      .limit-fill { position: relative; height: 100%; border-radius: 3px; transition: width 1.6s cubic-bezier(.4, 0, .2, 1); overflow: hidden; }
      .limit-fill::after { content: ''; position: absolute; inset: 0; background: linear-gradient(100deg, rgba(255, 255, 255, 0) 20%, rgba(255, 255, 255, .45) 50%, rgba(255, 255, 255, 0) 80%); background-size: 250% 100%; animation: limit-shimmer 9s ease-in-out infinite; }
      .limit-seg { position: absolute; inset: 0; pointer-events: none; background: repeating-linear-gradient(90deg, transparent 0 11px, var(--vscode-editor-background) 11px 14px); }
      @keyframes limit-shimmer { 0% { background-position: 250% 0; } 55% { background-position: -150% 0; } 100% { background-position: -150% 0; } }
      .limit-value { grid-area: value; font-size: 13px; font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
      .limit-foot { grid-area: foot; font-size: 11px; color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; }
      .ratio { border: 1px solid var(--vscode-panel-border); border-radius: 8px; padding: 16px 18px; margin-top: 14px; }
      .ratio-head { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 10px; }
      .ratio-track { display: flex; height: 12px; border-radius: 6px; overflow: hidden; background: var(--vscode-panel-border); }
      .ratio-in { background: var(--vscode-charts-blue); }
      .ratio-out { background: var(--vscode-charts-orange); }
      .ratio-legend { display: flex; gap: 18px; font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 10px; }
      .dot { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; }
      .error { color: var(--vscode-errorForeground); padding: 12px; border: 1px solid var(--vscode-errorForeground); border-radius: 8px; }
      .empty { color: var(--vscode-descriptionForeground); }
      .clear-btn { float: right; font-size: 11px; font-weight: 400; text-transform: none; letter-spacing: 0; color: var(--vscode-textLink-foreground); text-decoration: none; cursor: pointer; }
      .clear-btn:hover { text-decoration: underline; }
      .speed-chart { display: flex; flex-direction: column; gap: 10px; }
      .speed-row { display: grid; grid-template-columns: minmax(90px, 180px) 1fr auto; gap: 12px; align-items: center; }
      .speed-label { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .speed-bars { position: relative; height: 20px; background: var(--vscode-panel-border); border-radius: 4px; }
      .speed-bars.single { height: 10px; }
      .speed-peak { position: absolute; top: 0; left: 0; height: 10px; background: var(--vscode-charts-green); border-radius: 4px 4px 0 0; }
      .speed-bars.single .speed-peak { height: 100%; border-radius: 4px; }
      .speed-low { position: absolute; bottom: 0; left: 0; height: 10px; background: var(--vscode-charts-blue); border-radius: 0 0 4px 4px; }
      .speed-vals { font-size: 11px; color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; white-space: nowrap; }

      /* MiniMax 官方用量页配色：粉色主色 + 灰阶背景 */
      body { --mm-pink: #f04a6a; --mm-pink-2: #f7718c; --mm-pink-3: #fa97ad; --mm-pink-4: #fbbdcd; --mm-pink-5: #fdd7e1; --mm-pink-6: #feeaef; }

      .overview-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin-bottom: 20px; }
      .ov-card { border: 1px solid var(--vscode-panel-border); border-radius: 10px; padding: 18px 20px; }
      .ov-head { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: var(--vscode-descriptionForeground); margin-bottom: 14px; }
      .ov-big { font-size: 34px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1; }
      .ov-unit { font-size: 13px; font-weight: 400; color: var(--vscode-descriptionForeground); margin-left: 4px; }
      .ov-sub { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 10px; }
      .cache-track { height: 10px; border-radius: 5px; background: var(--vscode-panel-border); overflow: hidden; margin-top: 12px; }
      .cache-fill { height: 100%; background: var(--mm-pink); border-radius: 5px; }

      .charts { display: grid; grid-template-columns: 1.3fr 1fr; gap: 16px; align-items: stretch; }
      @media (max-width: 860px) { .charts { grid-template-columns: 1fr; } }
      .chart-card { border: 1px solid var(--vscode-panel-border); border-radius: 10px; padding: 16px 18px; display: flex; flex-direction: column; min-height: 0; }
      .chart-card .heat-wrap { flex: 1; max-width: none; min-height: 0; }
      .chart-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 16px; gap: 12px; flex-wrap: wrap; }
      .chart-title { font-size: 13px; font-weight: 600; }
      .chart-meta { font-size: 11px; color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; }
      .chart-note { font-size: 11px; color: var(--vscode-descriptionForeground); margin-top: 6px; }

      .trend-wrap { display: flex; gap: 8px; }
      .trend-y { display: flex; flex-direction: column; justify-content: space-between; height: 200px; font-size: 10px; color: var(--vscode-descriptionForeground); text-align: right; min-width: 46px; font-variant-numeric: tabular-nums; padding-bottom: 20px; box-sizing: border-box; }
      .trend-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
      .trend-plot { display: flex; align-items: flex-end; gap: 3px; height: 180px; border-bottom: 1px solid var(--vscode-panel-border); }
      .trend-col { flex: 1; min-width: 6px; display: flex; flex-direction: column; justify-content: flex-end; height: 100%; }
      .trend-bar { width: 100%; max-width: 22px; margin: 0 auto; background: var(--mm-pink); border-radius: 3px 3px 0 0; transition: opacity .15s; }
      .trend-col:hover .trend-bar { opacity: .75; }
      .trend-axis { display: flex; gap: 3px; margin-top: 6px; }
      .trend-axis-item { flex: 1; min-width: 6px; font-size: 9px; color: var(--vscode-descriptionForeground); text-align: center; white-space: nowrap; overflow: visible; }

      .heat-wrap { display: flex; flex-direction: column; gap: 10px; flex: 1 1 auto; min-height: 0; }
      .heat-svg { display: block; flex: 1 1 auto; width: 100%; height: 100%; min-height: 0; max-width: 460px; margin: 0 auto; font-size: 9px; fill: var(--vscode-descriptionForeground); overflow: visible; }
      .heat-svg .cell { fill: var(--mm-pink-6); }
      .heat-svg .cell.empty { fill: transparent; }
      .heat-svg .cell.lv0 { fill: var(--mm-pink-6); }
      .heat-svg .cell.lv1 { fill: var(--mm-pink-5); }
      .heat-svg .cell.lv2 { fill: var(--mm-pink-3); }
      .heat-svg .cell.lv3 { fill: var(--mm-pink-2); }
      .heat-svg .cell.lv4 { fill: var(--mm-pink); }
      .heat-svg .cell:hover { stroke: var(--vscode-foreground); stroke-width: 1; }
      .heat-legend { display: flex; align-items: center; gap: 4px; font-size: 10px; color: var(--vscode-descriptionForeground); flex: 0 0 auto; }
      .heat-legend .heat-cell { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin: 0; }
      .heat-cell.lv0 { background: var(--mm-pink-6); }
      .heat-cell.lv1 { background: var(--mm-pink-5); }
      .heat-cell.lv2 { background: var(--mm-pink-3); }
      .heat-cell.lv3 { background: var(--mm-pink-2); }
      .heat-cell.lv4 { background: var(--mm-pink); }
      .breakdown { display: flex; flex-direction: column; gap: 10px; }
      .bd-row { display: grid; grid-template-columns: minmax(110px, 190px) 1fr auto; gap: 12px; align-items: center; }
      .bd-name { font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bd-track { height: 8px; border-radius: 4px; background: var(--vscode-panel-border); overflow: hidden; }
      .bd-fill { height: 100%; border-radius: 4px; }
      .bd-val { font-size: 10px; color: var(--vscode-descriptionForeground); font-variant-numeric: tabular-nums; white-space: nowrap; }
    </style>`;

  if (error) {
    return `<!DOCTYPE html><html><head>${styles}</head><body><h1>${s.title}</h1><div class="error">${escapeHtml(error)}</div>${speedSection(store, rateTracker, s)}</body></html>`;
  }
  if (!data) {
    return `<!DOCTYPE html><html><head>${styles}</head><body><h1>${s.title}</h1><p class="empty">${s.noData}</p>${speedSection(store, rateTracker, s)}</body></html>`;
  }

  const d = data.summary;
  const c = data.credits;
  // 面板主体按官方用量页组织：可用额度 → 用量详情（总览 + 图表）→ 模型速度
  const thirty = data.overview?.['30d'] ?? data.overview?.['7d'] ?? data.overview?.['1d'];
  const trendPoints = thirty?.trend ?? [];

  const bars = `
    <div class="limits">
      ${bar(s.session, c.fiveHour.used, c.fiveHour.cap, c.fiveHour.resetAt, 'var(--mm-pink)', s)}
      ${bar(s.weekly, c.weekly.used, c.weekly.cap, c.weekly.resetAt, 'var(--mm-pink-2)', s)}
      ${bar(s.monthlyLimit, c.monthly.used, c.monthly.cap, c.monthly.resetAt, 'var(--mm-pink-3)', s)}
    </div>`;

  const inPct = d.totalTokens > 0 ? Math.round((d.totalTokensIn / d.totalTokens) * 100) : 0;
  const outPct = 100 - inPct;
  const ratio = `
    <div class="ratio">
      <div class="ratio-head"><span>${s.tokenRatio}</span><span>${inPct}% / ${outPct}%</span></div>
      <div class="ratio-track">
        <div class="ratio-in" style="width:${inPct}%"></div>
        <div class="ratio-out" style="width:${outPct}%"></div>
      </div>
      <div class="ratio-legend">
        <span><i class="dot" style="background:var(--mm-pink)"></i>${s.inputTokens} ${formatNumber(d.totalTokensIn)}</span>
        <span><i class="dot" style="background:var(--mm-pink-3)"></i>${s.outputTokens} ${formatNumber(d.totalTokensOut)}</span>
      </div>
    </div>`;

  return `<!DOCTYPE html><html><head>${styles}</head><body>
    <h1>${s.title}</h1>
    <div class="sub">${s.billingFrom} ${new Date(d.periodStart).toLocaleDateString()} · ${s.refreshed} ${new Date(data.fetchedAt).toLocaleTimeString()}</div>

    <h2>${s.limits}</h2>
    ${bars}
    ${ratio}

    <h2>${s.overview}</h2>
    ${overviewCards(thirty, s)}

    <h2>${s.details}</h2>
    <div class="charts">
      <div class="chart-card">
        <div class="chart-head">
          <span class="chart-title">${s.hourlyTrend}</span>
          <span class="chart-meta">${formatNumber(thirty?.trendTotal ?? 0)} ${s.tokens} · ${formatNumber(thirty?.trendAverage ?? 0)} ${s.hourlyAverage}</span>
        </div>
        ${trendChart(trendPoints, s)}
      </div>
      <div class="chart-card">
        <div class="chart-head">
          <span class="chart-title">${s.callHeatmap}</span>
          <span class="chart-meta">${formatNumber(trendPoints.reduce((sum, p) => sum + p.total, 0))}</span>
        </div>
        <div class="chart-note">${s.historyNotAffected}</div>
        ${heatmap(trendPoints, s)}
        <div class="chart-note">${s.dailyTokenUsage}</div>
      </div>
    </div>

    <div class="chart-card" style="margin-top:16px">
      <div class="chart-head"><span class="chart-title">${s.modelBreakdown}</span></div>
      ${modelBreakdown(trendPoints, s)}
    </div>

    ${speedSection(store, rateTracker, s)}
  </body></html>`;
}

/** 总览卡片：语言模型 token 总量 + 缓存命中率 + 本期用量，全部来自真实数据。 */
function overviewCards(overview: UsageOverview | undefined, s: ReturnType<typeof strings>): string {
  if (!overview) return `<p class="empty">${s.noOverview}</p>`;
  const cache = Math.max(0, Math.min(100, overview.cacheHitPercent));
  const modelCount = new Set(overview.trend.flatMap((p) => p.models.map((m) => m.model))).size;
  return `<div class="overview-cards">
    <div class="ov-card">
      <div class="ov-head"><span>${s.languageModel}</span></div>
      <div class="ov-big">${formatNumber(overview.languageTokens)}<span class="ov-unit">Token</span></div>
      <div class="ov-sub">${s.videoCount}: ${overview.videoCount} · ${s.speechCount}: ${formatNumber(overview.speechCharCount)}</div>
    </div>
    <div class="ov-card">
      <div class="ov-head"><span>${s.cacheHitRate}</span></div>
      <div class="ov-big">${cache.toFixed(1)}<span class="ov-unit">%</span></div>
      <div class="cache-track"><div class="cache-fill" style="width:${cache}%"></div></div>
      <div class="ov-sub">${s.cacheReadRatio}</div>
    </div>
    <div class="ov-card">
      <div class="ov-head"><span>${s.activeModels}</span></div>
      <div class="ov-big">${modelCount > 0 ? `${modelCount}<span class="ov-unit">${s.models}</span>` : '—'}</div>
      <div class="ov-sub">${s.periodTokens} ${formatNumber(overview.trendTotal)}</div>
    </div>
  </div>`;
}

function speedSection(store: ModelSpeedStore | undefined, _rateTracker: RateTracker | undefined, s: ReturnType<typeof strings>): string {
  // 实时速度只在状态栏显示：面板里放每秒变化的数值会引发重绘闪烁。
  const clearBtn = `<a class="clear-btn" href="command:minimaxAdapter.clearModelSpeeds" title="${s.clearSpeedHint}">${s.clear}</a>`;
  return `<h2>${s.modelSpeed} ${clearBtn}</h2>${speedChart(store, s)}`;
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch] ?? ch);
}
