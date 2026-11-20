# Zenith Journal: Day Trading Journal

A minimalist day trading journal website with performance analytics, a P&L calendar, a daily review deck and a max-daily-loss guard. It runs entirely in the browser. Trades are stored in `localStorage`, so there is no server, no account and no data leaves your machine.

## Features

- **Dashboard**: net P&L and return %, win rate, profit factor, avg R, expectancy, avg hold time, current streak, daily loss guard, equity curve (all / 30D / 7D), P&L by hour with your prime trading window, recent trades and data-driven coaching insights.
- **Trade log**: log, edit, duplicate and delete trades. Supports stocks, futures (point multiplier presets: NQ, MNQ, ES, MES, CL, GC) and options (×100). Risk can be entered as a stop price, $ risk, points or a manual R. Fees, hold time, setup, mindset, mistake tags, notes and chart screenshots (click, drag-drop or paste; images are compressed automatically). The log has search, filters, sortable columns and pagination.
- **CSV import / export**: maps common broker column names (`Date, Time, Symbol, Side, Entry Price, Exit Price, Qty, Commission, P&L, Stop, Setup…`), calculates P&L from prices when it's missing and skips duplicate rows.
- **Calendar**: monthly P&L heatmap with weekly totals. Click a day to see its trades and write a daily journal entry.
- **Analytics**: 12 key stats plus P&L by setup, weekday and mindset, the R-multiple distribution, a setup performance table, and breakdowns by direction, symbol, mistakes and hold time. Filter by period.
- **Review deck**: a 4-card summary of performance, risk, top setup and discipline audit. It can open automatically once per day.
- **Settings**: account name, starting balance, daily loss limit, default fees and multiplier, playbook setups, mistake tags, JSON backup and restore, demo data, and reset.
- Light and dark themes, keyboard shortcuts (`N` = new trade, `Esc` = close), and a mobile-friendly layout.

## Run it

Open `index.html` in a browser. That's it. No build step is needed because the compiled CSS and vendored libraries are committed.

To host it, deploy the repository root to any static host (GitHub Pages, Netlify, Vercel, Cloudflare Pages).

## Develop

```bash
npm install          # Tailwind CLI, Chart.js, Font Awesome
npm run build        # copy vendor assets + compile assets/css/tailwind.css
npm run watch:css    # rebuild CSS while editing
npm test             # unit tests for metrics + CSV parsing
```

### Project layout

```
index.html               App shell: views, modals, forms
src/input.css            Tailwind source + component styles
assets/css/tailwind.css  Compiled CSS (generated, committed)
assets/js/metrics.js     Pure analytics (P&L, R, drawdown, streaks, insights)
assets/js/csv.js         CSV parser / importer / exporter
assets/js/store.js       localStorage persistence + demo data
assets/js/charts.js      Chart.js wrappers
assets/js/app.js         UI controller
assets/vendor/           Chart.js + Font Awesome (copied by scripts/vendor.js)
tests/                   node:test unit tests
```

## Data & privacy

All data lives in your browser's local storage (about 5 MB). Clearing site data deletes your journal, so use **Settings → Export backup** regularly.

*Not financial advice.*
