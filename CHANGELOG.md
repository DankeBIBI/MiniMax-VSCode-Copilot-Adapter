# Changelog

All notable changes to the MiniMax Copilot Adapter extension are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0]

### Added

- Language model chat provider backed by the MiniMax Anthropic-compatible API, registered under the `minimax` vendor.
- API key management via `MiniMax: Set API Key`, writing to both `settings.json` and VS Code SecretStorage, with read-back verification.
- Controlled-browser sign-in flow that captures the official usage snapshot into SecretStorage.
- Usage dashboard (`MiniMax: Show Usage`) with:
  - Overview cards for language-model token volume, cache hit rate, and active models.
  - Quota bars for the 5-hour session window, weekly window, and monthly limit, with reset countdowns.
  - Hourly trend chart and a daily call heatmap rendered as an SVG grid of square cells.
  - Per-model token breakdown and per-model generation speed chart.
- Model speed statistics persisted per model, reporting peak and typical (EMA) token rates.
- Status bar entry showing current generation speed and quota usage.

### Fixed

- Model speed no longer reports inflated values when the SSE stream arrives in large buffered chunks; unmeasurable windows are skipped instead of being estimated.
- Heatmap cells keep equal horizontal and vertical spacing, and remain square at every container width.
- Quota bars render as discrete segments with a slow shimmer instead of a solid fill.
