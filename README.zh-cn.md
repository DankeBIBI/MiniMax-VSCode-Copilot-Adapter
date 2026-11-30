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

按 `F5` 启动扩展开发宿主，或安装打包好的 `.vsix`。`npm run build` 会同时产出 `out/extension.js` 和 `out/upstream.mjs`，后者是流式请求必需的。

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

- **本地统计**：请求数、成功/失败、错误率、延迟、Token 消耗（输入/输出/思考）、实时速率
- **模型速度**：按模型记录的最高/最低 tokens/s（本地持久化）
- **官方用量**（需 Cookie）：订阅配额（5h/周限额 + 重置倒计时）、积分余额

官方接口靠 `platform.minimax.cn` 登录态 Cookie 鉴权。运行 `MiniMax: Set Cookie`，从浏览器粘贴 Cookie 即可加载；输入空内容则清除。Cookie 存入 VS Code SecretStorage。

命令：

- `MiniMax: Show Usage` — 打开仪表盘
- `MiniMax: Refresh Usage` — 重新加载官方用量
- `MiniMax: Set Cookie` — 保存或清除登录 Cookie
- `MiniMax: Refresh Models` — 刷新模型目录
- `MiniMax: Clear Model Speed Data` — 清除记录的最高/最低速率

统计口径：速率按最近一次响应的服务端 `output_tokens` 除以生成时间窗计算，时间窗有 1 秒下限以避免毫秒级抖动放大；思考 token 单独展示，不重复计入速率分子。

## 验证

```powershell
npm run typecheck
npm run build
npm run package
```
