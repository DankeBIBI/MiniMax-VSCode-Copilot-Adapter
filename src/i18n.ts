import * as vscode from 'vscode';

/** Whether the current VS Code display language is Chinese. */
export function isChinese(): boolean {
  const lang = vscode.env.language.toLowerCase();
  return lang === 'zh' || lang.startsWith('zh-') || lang.startsWith('zh_');
}

export interface Strings {
  title: string;
  noData: string;
  noKey: string;
  noLogin: string;
  noTrendData: string;
  setKey: string;
  unavailable: string;
  clickDetails: string;
  speed: string;
  session: string;
  weekly: string;
  monthlyCredits: string;
  monthlyLimit: string;
  resets: string;
  used: string;
  left: string;
  unlimited: string;
  available: string;
  none: string;
  requests: string;
  tokens: string;
  success: string;
  inputTokens: string;
  outputTokens: string;
  completed: string;
  failed: string;
  cost: string;
  averageCost: string;
  tokenRatio: string;
  ofTotal: string;
  overview: string;
  billingFrom: string;
  refreshed: string;
  limits: string;
  details: string;
  modelSpeed: string;
  currentSpeed: string;
  model: string;
  peak: string;
  low: string;
  noSpeedData: string;
  clearSpeedHint: string;
  speedDataCleared: string;
  clear: string;
  usageRefreshed: string;
  manageTitle: string;
  manageUpdateKey: string;
  manageClearKey: string;
  manageOpenSettings: string;
  manageKeyPrompt: string;
  manageKeyEmpty: string;
  manageKeySaved: string;
  manageKeyCleared: string;
  loginTitle: string;
  loginProgress: string;
  loginSuccess: string;
  loginFailed: string;
  subscriptionQuota: string;
  creditBalance: string;
  periodTokens: string;
  activeModels: string;
  models: string;
  cacheHitRate: string;
  cacheReadRatio: string;
  hourlyTrend: string;
  callHeatmap: string;
  dailyTokenUsage: string;
  today: string;
  last7Days: string;
  last30Days: string;
  historyNotAffected: string;
  languageModel: string;
  hourlyAverage: string;
  less: string;
  more: string;
  modelBreakdown: string;
  noOverview: string;
  videoCount: string;
  speechCount: string;
}

const en: Strings = {
  title: 'MiniMax - Usage',
  noData: 'No usage data yet. Click to sign in to MiniMax.',
  noKey: 'Click to set your MiniMax API key',
  noLogin: 'Click to sign in to MiniMax and load usage charts',
  noTrendData: 'No calls recorded in this period',
  setKey: 'Set your MiniMax API key to use this model',
  unavailable: 'Usage unavailable',
  clickDetails: 'Click to open full details',
  speed: 'Speed',
  session: 'Session (5h rolling)',
  weekly: 'Weekly',
  monthlyCredits: 'Monthly credits',
  monthlyLimit: 'Monthly limit',
  resets: 'Resets',
  used: 'used',
  left: 'left',
  unlimited: 'Unlimited',
  available: 'Available',
  none: 'None',
  requests: 'Requests',
  tokens: 'Tokens',
  success: 'Success',
  inputTokens: 'Input tokens',
  outputTokens: 'Output tokens',
  completed: 'Completed',
  failed: 'Failed',
  cost: 'Cost',
  averageCost: 'Avg / request',
  tokenRatio: 'Input / Output ratio',
  ofTotal: 'of total',
  overview: 'Overview',
  billingFrom: 'Billing period from',
  refreshed: 'refreshed',
  limits: 'Limits',
  details: 'Details',
  modelSpeed: 'Model Speed (t/s)',
  currentSpeed: 'Current speed',
  model: 'Model',
  peak: 'Peak',
  low: 'Typical',
  noSpeedData: 'No speed data recorded yet. Chat with a model to collect its token rate.',
  clearSpeedHint: 'Clear locally recorded model speed statistics',
  speedDataCleared: 'Model speed data cleared.',
  clear: 'Clear',
  usageRefreshed: 'MiniMax usage refreshed.',
  manageTitle: 'Manage MiniMax provider',
  manageUpdateKey: 'Update API Key',
  manageClearKey: 'Clear API Key',
  manageOpenSettings: 'Open Settings (JSON)',
  manageKeyPrompt: 'Enter your MiniMax API key',
  manageKeyEmpty: 'API key cannot be empty.',
  manageKeySaved: 'MiniMax API key saved.',
  manageKeyCleared: 'MiniMax API key cleared.',
  loginTitle: 'Sign in to MiniMax',
  loginProgress: 'Waiting for MiniMax login in the browser…',
  loginSuccess: 'MiniMax login captured. Usage charts are now available.',
  loginFailed: 'MiniMax login failed',
  subscriptionQuota: 'Subscription quota',
  creditBalance: 'Credit balance',
  periodTokens: 'Period tokens',
  activeModels: 'Active models',
  models: 'models',
  cacheHitRate: 'Cache hit rate',
  cacheReadRatio: 'cache read share',
  hourlyTrend: 'Hourly trend',
  callHeatmap: 'Call heatmap',
  dailyTokenUsage: 'Daily token usage',
  today: 'Today',
  last7Days: '7 days',
  last30Days: '30 days',
  historyNotAffected: 'History is not filtered by the range above',
  languageModel: 'Language model',
  hourlyAverage: 'hourly average',
  less: 'Less',
  more: 'More',
  modelBreakdown: 'Model breakdown',
  noOverview: 'Usage charts need a MiniMax sign-in. Click the status bar item to sign in.',
  videoCount: 'Video',
  speechCount: 'Speech',
};

const zh: Strings = {
  title: 'MiniMax - 用量',
  noData: '暂无用量数据，点击状态栏登录 MiniMax。',
  noKey: '点击设置 MiniMax API key',
  noLogin: '点击登录 MiniMax 以加载用量图表',
  noTrendData: '该时间段暂无调用记录',
  setKey: '设置 MiniMax API key 后使用此模型',
  unavailable: '用量不可用',
  clickDetails: '点击查看完整详情',
  speed: '速度',
  session: '会话（5 小时滚动）',
  weekly: '每周',
  monthlyCredits: '每月额度',
  monthlyLimit: '每月限额',
  resets: '重置',
  used: '已用',
  left: '剩余',
  unlimited: '无限制',
  available: '可用',
  none: '无',
  requests: '请求数',
  tokens: 'Token 数',
  success: '成功率',
  inputTokens: '输入 Token',
  outputTokens: '输出 Token',
  completed: '完成',
  failed: '失败',
  cost: '费用',
  averageCost: '单次均值',
  tokenRatio: '输入 / 输出占比',
  ofTotal: '占总量',
  overview: '概览',
  billingFrom: '账单周期自',
  refreshed: '刷新于',
  limits: '限额',
  details: '明细',
  modelSpeed: '模型速度（t/s）',
  currentSpeed: '当前速率',
  model: '模型',
  peak: '峰值',
  low: '典型',
  noSpeedData: '暂无速度数据，与模型对话后将记录 token 速率。',
  clearSpeedHint: '清除本地记录的模型速度统计',
  speedDataCleared: '模型速度数据已清除。',
  clear: '清除',
  usageRefreshed: 'MiniMax 用量已刷新。',
  manageTitle: '管理 MiniMax 提供程序',
  manageUpdateKey: '更新 API 密钥',
  manageClearKey: '清除 API 密钥',
  manageOpenSettings: '打开设置 (JSON)',
  manageKeyPrompt: '输入 MiniMax API 密钥',
  manageKeyEmpty: 'API 密钥不能为空。',
  manageKeySaved: 'MiniMax API 密钥已保存。',
  manageKeyCleared: 'MiniMax API 密钥已清除。',
  loginTitle: '登录 MiniMax',
  loginProgress: '请在浏览器中完成 MiniMax 登录…',
  loginSuccess: '已获取 MiniMax 登录态，用量图表可用。',
  loginFailed: 'MiniMax 登录失败',
  subscriptionQuota: '订阅配额',
  creditBalance: '积分余额',
  periodTokens: '本期 Token',
  activeModels: '活跃模型',
  models: '个',
  cacheHitRate: '缓存命中率',
  cacheReadRatio: '缓存读取占比',
  hourlyTrend: '小时趋势',
  callHeatmap: '调用热力图',
  dailyTokenUsage: '每天的 Token 用量',
  today: '当日',
  last7Days: '近 7 天',
  last30Days: '近 30 天',
  historyNotAffected: '历史用量不受上方日期筛选影响',
  languageModel: '语言模型',
  hourlyAverage: '小时均值',
  less: '少',
  more: '多',
  modelBreakdown: '模型占比',
  noOverview: '用量图表需要登录 MiniMax，点击状态栏登录即可。',
  videoCount: '视频',
  speechCount: '语音字符',
};

/** Get the string table for the current locale. */
export function strings(): Strings {
  return isChinese() ? zh : en;
}
