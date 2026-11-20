# Zenith Journal: Day Trading Journal

A calm, minimalist day trading journal that runs entirely in the browser. Trades, plans and reviews are stored in `localStorage`, so there is no server, no account and no data leaves your machine.

## Features

- **Today**: today's P&L with the daily loss limit, plan for the day (max trades, allowed setups, rules checklist, bias), equity curve, key stats, coaching tip, weekly review card and recent trades.
- **Lockout**: hitting the loss limit or your max trades switches Today to "Done for today". Logging another trade needs a confirmation and is marked as breaking the plan.
- **Logging**: one-line quick entry (`NQ short 21040 21010 2 stop 21050`), per-symbol memory of size and setup, and automatic $/point for futures. Options use ×100. Also: stop, $ risk, points or manual R; fees, hold time, mindset, mistakes, notes and chart screenshots (choose, drag or paste).
- **Journal**: trades grouped by day, search and filters, edit, duplicate, delete and full edit history.
- **Calendar**: monthly P&L heatmap with weekly totals and a daily journal entry for each day.
- **Insights**: weekly review (three questions, with next week's rule shown on Today), setups, time of day, mindset, R distribution, symbols, mistakes and plan discipline.
- **Import / export**: broker CSVs from Tradovate, NinjaTrader, Thinkorswim, Interactive Brokers and Webull, or any one-row-per-trade or one-row-per-fill file. Partial fills are joined into trades. CSV export, plus JSON backup and restore.
- **Liquid glass interface**: WebGL2 refraction adapted from [liquid-glass-studio](https://github.com/iyinchao/liquid-glass-studio) (MIT). It falls back to a frosted blur when WebGL2 is unavailable.
- Light and dark themes, keyboard shortcuts (`N` logs a trade, `Esc` closes panels), and a phone layout.

The previous dashboard-style layout is kept at `classic/`. It reads the same saved data.

## Run it

Open `index.html` in a browser. No build step is needed.

To host it, publish the repository root on any static host (GitHub Pages, Netlify, Vercel, Cloudflare Pages).

## Develop

```bash
npm install          # Tailwind CLI, Chart.js, Font Awesome (classic page only)
npm test             # unit tests: metrics, CSV and broker imports
npm run build        # rebuild vendor assets + classic page CSS
```

### Project layout

```
index.html                 Main app
assets/css/journal.css     Main app styles
assets/js/journal.js       Main app controller
assets/js/glass.js         WebGL2 liquid glass renderer
assets/js/metrics.js       Shared analytics (P&L, R, drawdown, streaks, insights)
assets/js/csv.js           Shared CSV parser, broker importers, exporter
assets/js/store.js         Shared localStorage persistence + sample data
classic/index.html         Previous layout (uses assets/js/app.js, charts.js, css/tailwind.css)
src/input.css              Tailwind source for the classic page
tests/                     node:test unit tests
```

## Data & privacy

All data lives in your browser's local storage (about 5 MB). Clearing site data deletes your journal, so use **Settings → Export backup** regularly.

*Not financial advice.*
