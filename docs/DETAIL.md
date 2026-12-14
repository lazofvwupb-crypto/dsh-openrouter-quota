# OpenRouter quota

A read-only quota dashboard for OpenRouter: a full page in the main column, opened from
the sidebar entry that sits between 插件市场 and 自动化任务.

## Surfaces

- `sidebar.panellist` entry `openrouter-quota` (order 9) — the navigation row and its icon.
- `main` keyed entry `openrouter-quota` — the page itself, selected through
  `ctx.layout.selectPanel('openrouter-quota')` when the row is clicked.

The page refreshes itself every 60 seconds while mounted and stops when it is left.

## What it shows

- **剩余额度**: prepaid balance (total purchased minus total used) with a management/provisioning key; with only an inference key, that key's remaining limit is shown instead.
- **已使用**: all-time usage, with the share of the purchased credits or of the key limit.
- **预计可用**: remaining balance divided by the average daily burn of the last 7 completed days; falls back to the key's week/month averages when activity data is unavailable. Turns amber under 7 days and red under 3.
- **今日 / 本周 / 本月**: UTC spend windows straight from the OpenRouter key endpoint.
- **日均烧钱**: the burn rate actually used by the forecast, plus where it came from.
- **Today-divergence warning**: when today's spend is already well above the daily average, the panel says how long the balance lasts at *today's* pace.
- **14-day chart**: daily USD spend bars, today highlighted.
- **Top models**: the five models with the highest spend in the last 30 days.
- **免费模型配额**: `free_model_daily_requests` from `/key` — used / cap for the Free-model
  day window, plus a forecast: today's pace (used ÷ hours elapsed since UTC midnight)
  against the remaining allowance. If that rate would exhaust the cap before the UTC
  reset, the card names the hour it runs out; otherwise it says how many requests
  today is likely to end on.

## Keys

Both keys are read from the DSH credential store and only ever sent from the Host process to `https://openrouter.ai`:

| ref | what it unlocks |
| --- | --- |
| `OPENROUTER_API_KEY` | inference key — usage, daily/weekly/monthly spend, key limit |
| `OPENROUTER_MANAGEMENT_KEY` | management key — `/activity` history (30-day chart, model split) |

`/credits` is tried with the inference key first (it answers on accounts without
provisioning keys, which is where the balance comes from) and falls back to the
management key only when that key is refused.

Paste them in the page's 密钥设置 card; they never reach the page and are never written into plugin config. `DELETE /openrouter-quota/key` clears both.

## Network

Node's global `fetch` ignores `HTTP(S)_PROXY`, and reaching `openrouter.ai` usually needs the local proxy. The host therefore issues a hand-written HTTP/1.1 `GET` over a TLS socket and tries two transports in order, remembering the one that worked:

1. `direct` — TLS straight to `openrouter.ai:443`.
2. `proxy` — `CONNECT openrouter.ai:443` through `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` (honouring `NO_PROXY`), then TLS inside the tunnel.

The panel reports which transport was used (`data.transport`) and shows the proxy hint when both fail.

## Routes

Same-origin, behind the DSH web server's auth:

- `GET /openrouter-quota/status` — which keys are configured, masked previews.
- `GET /openrouter-quota/overview` — key usage, credits, activity aggregate, transport, `fetchedAt`.
- `POST /openrouter-quota/key` — `{ apiKey?, managementKey? }`.
- `DELETE /openrouter-quota/key` — clear stored keys.

## Developing

The package is linked into the profile by a junction, so edits are live on disk. The Host half is re-imported when the plugin entry is toggled off/on (`set_plugin`), and that is enough to pick up a changed `index.js` — no DSH restart needed. The Client half is served by the web shell, so a page reload picks up `client.js`.
