# MiniMax Copilot Adapter

<div align="center">

![MiniMax Copilot Adapter Logo](./icon.png)

</div>

English | [中文](./README.zh-cn.md)

Connect MiniMax Anthropic-compatible models to VS Code Copilot Chat, with usage and rate statistics in the status bar.

## Supported Models

| Model | Context | Notes |
| --- | --- | --- |
| MiniMax M3.1 Flash | 1,000,000 | Thinking always on, adjustable effort |
| MiniMax M3 | 1,000,000 | Thinking off by default |

## Prerequisites

- VS Code `^1.111.0` (with `languageModelThinkingPart` proposed API support)
- GitHub Copilot Chat extension
- A MiniMax API Key (from the [platform](https://platform.minimax.cn/))

## Installation

```powershell
npm install
npm run build
```

Press `F5` to launch the Extension Development Host, or install the packaged `.vsix` from the Extensions view. `npm run build` produces both `out/extension.js` and `out/upstream.mjs`; the latter is required for streaming requests.

## Configure API Key

Either approach works:

1. **Copilot model panel (recommended)**: select a MiniMax model in the Copilot model picker and enter the API Key when prompted.
2. **Command**: run `MiniMax: Set API Key` from the Command Palette (stored in VS Code SecretStorage).

You can also set `minimaxAdapter.apiKey` in `settings.json` (synced with your VS Code account). Resolution order: Copilot's native provider config → `settings.json` → SecretStorage. The command clears any `settings.json` value so the key you just entered takes effect.

Optional settings (search `minimaxAdapter` in Settings):

| Setting | Default | Description |
| --- | --- | --- |
| `minimaxAdapter.apiKey` | `""` | API key from settings.json; empty = use the key saved by the command |
| `minimaxAdapter.baseUrl` | `https://api.minimax.cn/anthropic` | Anthropic-compatible endpoint root |
| `minimaxAdapter.maxTokens` | `16384` | Max output tokens per request (including thinking) |
| `minimaxAdapter.visibleModels` | `[]` | Model IDs to show; empty = all |
| `minimaxAdapter.timeoutMs` | `600000` | Upstream request timeout in milliseconds |

## Usage Panel

Run `MiniMax: Show Usage` to open the Webview dashboard. It shows:

- **Local statistics**: request count, success/failed, error rate, latency, tokens (input/output/thinking), live rate
- **Model speed**: per-model peak/low tokens-per-second (persisted locally)
- **Official usage** (requires cookie): subscription quota (5h/weekly with reset countdown), credit balance

Official endpoints are authenticated by the `platform.minimax.cn` login cookie. Run `MiniMax: Set Cookie` and paste the cookie from your browser to load them. Cookies are stored in VS Code SecretStorage.

Commands:

- `MiniMax: Show Usage` — open the dashboard
- `MiniMax: Refresh Usage` — reload official usage
- `MiniMax: Set Cookie` — save or clear the login cookie (empty input clears it)
- `MiniMax: Refresh Models` — refresh the model catalog
- `MiniMax: Clear Model Speed Data` — clear recorded peak/low rates

Rate is computed from the server-reported `output_tokens` divided by the generation window, with a 1-second floor to avoid millisecond-level jitter amplification. Thinking tokens are shown separately and not double-counted in the rate numerator.

## Verification

```powershell
npm run typecheck
npm run build
npm run package
```
