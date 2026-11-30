# MiniMax Copilot Adapter

<div align="center">

![MiniMax Copilot Adapter Logo](./icon.png)

</div>

[English](./README.md) | 中文

把 MiniMax Anthropic 兼容接口模型接入 VS Code Copilot Chat，并在状态栏展示用量与速率统计。

## 支持的模型

| 模型 | 上下文 | 说明 |
| --- | --- | --- |
| MiniMax M3.1 Flash | 1,000,000 | 强制 thinking，思考层级可调 |
| MiniMax M3 | 1,000,000 | 默认关闭 thinking |

## 前置要求

- VS Code `^1.111.0`（需支持 `languageModelThinkingPart` proposed API）
- GitHub Copilot Chat 扩展
- MiniMax API Key（[开放平台](https://platform.minimax.cn/)获取）

## 安装

```powershell
npm install
npm run build
```

按 `F5` 启动扩展开发宿主，或安装打包好的 `.vsix`。`npm run build` 会同时产出 `out/extension.js` 和 `out/upstream.mjs`，后者是流式请求必需的；`npm run watch` 以监听模式增量重建。

## 配置 API Key

两种方式任选其一：

1. **Copilot 模型面板（推荐）**：在 Copilot 模型选择器中选中 MiniMax 模型，按提示填写 API Key。
2. **命令配置**：命令面板运行 `MiniMax: Set API Key`，输入密钥（存入 VS Code SecretStorage）。

也可以在 `settings.json` 中配置 `minimaxAdapter.apiKey`（会随 VS Code 账号同步）。取值优先级：Copilot 原生提供程序配置 → `settings.json` → SecretStorage。命令更新密钥时会清空 `settings.json` 中的旧值，确保刚输入的密钥生效。

可选设置项（Settings 中搜索 `minimaxAdapter`）：

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| `minimaxAdapter.apiKey` | `""` | settings.json 中的密钥；留空则使用命令保存的密钥 |
| `minimaxAdapter.baseUrl` | `https://api.minimax.cn/anthropic` | Anthropic 兼容接口根地址 |
| `minimaxAdapter.maxTokens` | `16384` | 单次最大输出 token（含思考） |
| `minimaxAdapter.visibleModels` | `[]` | 显示的模型 ID；空 = 全部 |
| `minimaxAdapter.timeoutMs` | `600000` | 上游请求超时（毫秒） |

## 用量面板

运行 `MiniMax: Show Usage` 打开 Webview 仪表盘，包含：

- **限额**：会话（5 小时滚动）、每周、每月配额条与重置倒计时，以及输入/输出 Token 占比
- **总览**：本期语言模型 Token 总量、缓存命中率、活跃模型数
- **明细**：每小时 Token 趋势图，以及用 SVG 方格绘制的每日调用热力图
- **模型占比**：本期各模型 Token 占比
- **模型速度**：按模型记录的峰值与典型 tokens/s（本地持久化）

官方用量依赖 `platform.minimax.cn` 的登录态。运行 `MiniMax: Sign In`，在自动打开的受控浏览器中完成登录，抓取到的用量快照存入 VS Code SecretStorage。

命令：

- `MiniMax: Show Usage` — 打开仪表盘
- `MiniMax: Refresh Usage` — 重新加载官方用量
- `MiniMax: Sign In` — 通过受控浏览器登录并抓取用量
- `MiniMax: Set Cookie` — `MiniMax: Sign In` 的别名
- `MiniMax: Set API Key` — 设置、清除 API Key 或打开设置项
- `MiniMax: Refresh Models` — 刷新模型目录
- `MiniMax: Clear Model Speed Data` — 清除记录的速率统计

统计口径：速率 = 服务端上报的 `output_tokens` ÷ 生成时间窗（首个 token → usage 事件）。若 SSE 被缓冲成大块导致真实生成耗时无法得知，该次请求会被跳过而不是估算出虚高值。典型速率用指数滑动平均计算，单次异常不会永久拉偏读数。

## 验证

```powershell
npm run typecheck
npm run build
npm run package
```
