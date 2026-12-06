# Zenith: Day Trading Journal

A calm, minimalist day trading journal that runs entirely in the browser. Trades, plans and reviews are stored in `localStorage`, so there is no server, no account and no data leaves your machine.

## Features

- **Get started**: on first visit, Today shows a four-step checklist (log or import a trade, set your loss limit and rules, plan your day, clear the sample trades). Steps tick themselves off, and the card can be hidden.
- **Today**: today's P&L with the daily loss limit, an all-time P&L card (account balance, best and worst day, max drawdown, with a link to all-time Insights), this month's goals and streaks, plan for the day (max trades, allowed setups, rules checklist, bias), equity curve (one point per trading day, round price steps, the worst drawdown shaded, and the date, day P&L and running total on hover, tap or arrow keys; 1W, 1M and All also set the stats and coaching tip under it), key stats, coaching tip, weekly review card and recent trades.
- **Accounts**: keep evaluation, funded and paper accounts apart. Click the account name in the sidebar (on phones, the chip under Today) to switch, add or delete accounts, or pick **All accounts** for a combined view. Each account has its own balance, daily loss limit, prop rules and monthly goals. New trades and imports go into the account you choose.
- **Monthly goals and streaks**: set a profit goal and a most-red-days limit per month (Today → Set goals, or Settings). Today shows progress, weekdays left and red days used; the Calendar shows the same for the month on screen. The plan streak counts trading days in a row with no broke-plan trades, under your loss limit and max trades; the green streak counts winning days in a row.
- **Grades and playbook**: grade each trade A, B or C for how well you ran it, win or lose. Trades you don't grade are graded automatically (dashed badge) from how they were run, never from profit: each starts at 100 and loses points for breaking the plan or trading past the loss limit (30), losing more than 1.2R (30), each mistake tag (15), size 1.5× your usual for the symbol (15), a FOMO, anxious or revenge mindset (10), no stop (5) or a setup outside your playbook (5). A is 85+, B is 60+ (both adjustable in Settings, where it can also be turned off). The log form shows the suggestion as you type, the trade page lists the reasons, and imported trades are marked partial because they carry no stop, setup or mindset. Insights shows P&L by grade and how your own grades compare with the rules. Pick a setup in Insights (or on a trade) to open its playbook page: its stats, rules, an example chart and recent trades.
- **Share cards**: the share button on Today's P&L, the all-time card, a trade or a day (or `Ctrl`/`⌘`+`Shift`+`S`) makes an image of the card for Instagram stories, X or messages: today's P&L, this week's P&L (Monday to Sunday), all-time P&L or a single trade. The image is a 9:16 story (1080×1920): a rounded card, about 60% of the story's width, on one of eight backgrounds (Sky, Lime, Peach, Mint, Paper, Midnight, Aurora, Graphite). Choose dollars, % of account or R, a light or dark card, the background, and whether to show the curve, stats, account name, trade note and your name. On a phone, Share opens the share sheet; on a computer it saves the PNG (or Copy puts it on the clipboard). The image is made on your device.
- **Day wrap-up**: after 4pm New York time, once you're locked out, or from **Wrap up the day** on Today, a card sums up the day (P&L, trades against the plan, grades, loss limit, plan streak) and asks one question that depends on how the day went. The answer is saved to that day's journal entry.
- **Payouts and fees**: record payouts, deposits and the evaluation, reset and activation fees you pay for each account (Accounts → Payouts and fees, or the all-time card). Payouts lower the account balance; fees are tracked separately, and the all-time card shows what you've paid out and your net after fees.
- **Prop account rules**: profit target, max drawdown (trailing, end-of-day or static, with an optional lock balance), consistency rule and minimum trading days. An evaluation card on Today shows progress and drawdown room, and the log form warns before a trade would break a rule.
- **Size calculator** (`C`): risk in dollars or % of balance, entry and stop give whole contracts or shares, with daily-loss and drawdown room. "Log this trade" fills in a new trade.
- **Install as an app**: works offline after the first visit, with home-screen shortcuts for Log trade and Size calculator. Install from Settings → App (or the browser's install option; on iPhone, Share → Add to Home Screen). Needs https, which GitHub Pages provides.
- **Lockout**: hitting the loss limit or your max trades switches Today to "Done for today". Logging another trade needs a confirmation and is marked as breaking the plan.
- **Logging**: one-line quick entry (`NQ short 21040 21010 2 stop 21050`), per-symbol memory of size and setup, and automatic $/point for futures. Options use ×100. Also: stop, $ risk, points or manual R; fees, hold time, most against and most in favour (MAE/MFE in points; quick entry `mae 4 mfe 12`), mindset, mistakes, notes and chart screenshots (choose, drag or paste).
- **Journal**: trades grouped by day, search and filters (setup, side, dates, grade, and account in the All accounts view), edit, duplicate, delete and full edit history. **Select** (or `Ctrl`/`⌘`+`A`) picks several trades at once: tap rows, **Select day**, or **Select all** (everything the current search and filters show), then **Delete** with a confirmation and Undo.
- **Calendar**: monthly P&L heatmap with weekly totals and a daily journal entry for each day. **Monthly report** previews a one-page summary of any month (stats, calendar, equity, setups, grades, best and worst trades, goals and payouts) and prints it or saves it as a PDF.
- **Insights**: weekly review (three questions, with next week's rule shown on Today), setups, time of day, mindset, R distribution, symbols, mistakes, grades, exits (how much of the move winners kept, trades that were 1R up and still lost, and how far losers went past the stop, from MAE/MFE) and plan discipline.
- **Import / export**: broker CSVs from Tradovate, TradingView (Order History, including Paper Trading), NinjaTrader, Thinkorswim, Interactive Brokers and Webull, or any one-row-per-trade or one-row-per-fill file. Partial fills are joined into trades, and an order that reverses a position becomes two trades. TradingView futures symbols such as `CME_MINI:ES1!` are read as their contract (ES, $50 a point; MES, $5), and each closing order is its own trade, matching TradingView's Balance History. CSV export, plus JSON backup and restore.
- **Phone and computer**: data stays in each browser, so Zenith syncs through backup files. Export a backup on one device (on a phone it opens the share sheet, for AirDrop, Files, Drive or email), then **Restore or merge → Merge** on the other. Merging keeps trades, accounts, payouts, notes and plans from both; when the same trade is on both, the more recently edited copy wins.
- **Liquid glass interface**: WebGL2 refraction adapted from [liquid-glass-studio](https://github.com/iyinchao/liquid-glass-studio) (MIT). It falls back to a frosted blur when WebGL2 is unavailable.
- **Backgrounds**: patterns from [Pattern Craft](https://github.com/megh-bari/pattern-craft) (MIT), each with a light and a dark version: Ombre (default: a sky-blue-to-cream fade in light, a black-to-navy fade in dark), Lime (a bright lime radial fade in light, near black with a soft lime glow in dark; it matches the app icon), Chart paper, Dot matrix, Emerald glow, Paper, or the animated Ambient scene. Pick one in Settings → Background. The glass refracts the pattern.
- **Keyboard shortcuts**: `W`/`S` (or ↑/↓) move through the sidebar menu, `A`/`D` (or ←/→) step through the current page (month, period, range or filter), `1`–`4` jump to a section, `N` logs a trade, `/` searches, `P` opens today's plan, `C` opens the size calculator, `I` imports, `T` switches light/dark, `,` opens Settings, `?` shows the full list in Settings. Single-key shortcuts can be turned off in Settings.
- **Breakeven trades**: Settings lets you choose how $0 trades count in win rate: left out (the default), as wins or as losses.
- **Backup reminder**: once you have 5 trades, Zenith reminds you to export a backup every 30 days or 50 trades (at most once a day). Settings → Your data shows the date of your last backup. After your first trade it also suggests installing the app, where the browser supports it.
- Light and dark themes, a phone layout and a centred tab bar on tablets. Text sizes are in rem, so the browser's text size setting applies.
- **Share preview**: Open Graph and Twitter tags with a 1200×630 image (`assets/img/og-image.png`). Some sites need an absolute image URL, so set `og:image` and `twitter:image` to the full address once the site is hosted.

The previous dashboard-style layout is kept at `classic/`. It reads the same saved data.

## Design rules

The interface follows Apple's Liquid Glass guidance:

- **Glass navigation and key cards.** The sidebar, tab bar, + button and side panels are glass, and so are the Today cards (Net P&L, Evaluation, Weekly review). Lists, rows and forms stay solid, so text-heavy content stays easy to read.
- **iOS 27 optics.** The renderer (`assets/js/glass.js`) uses the iOS 27 regular-material model and values from [liquid_glass_widgets](https://github.com/sdegenaar/liquid_glass_widgets) (MIT): a paraxial lens, a brightness-adaptive frost, a half-point rim hairline, two rim-light lobes, and a clear lens for the selected tab.
- **Glass draws on demand.** The renderer redraws only when a glass shape, the tab lens, the theme or the background changes, so an idle page uses no GPU time (the animated Ambient background is the exception).
- **Accessibility.** Text meets 4.5:1 contrast. Reduce Transparency, Increase Contrast and Reduce Motion are respected, and Settings has a "Reduce transparency" switch and a System / Light / Dark appearance choice.

## Claude Code skills

- `.claude/skills/liquid-glass-widgets/` is the liquid_glass_widgets agent guide (MIT, license included). It targets Flutter code. Its platter rules and optical values are applied here by hand.
- `.claude/skills/pattern-craft/` holds all 258 Pattern Craft backgrounds as plain CSS (`patterns.json`), rules for using them, and how to add a preset (MIT, license included).
- The [Apple design skill](https://github.com/dickwu/apple-design-skill) reviews designs against Apple's Human Interface Guidelines. It isn't committed because its reference pages are Apple's text. Install it locally with:

  ```bash
  npx skills add dickwu/apple-design-skill -a claude-code
  ```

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
manifest.webmanifest       App name, icons and home-screen shortcuts
sw.js                      Service worker (offline support)
assets/css/journal.css     Main app styles
assets/js/journal.js       Main app controller
assets/js/glass.js         WebGL2 liquid glass renderer
assets/js/patterns.js      Pattern Craft backgrounds and presets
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
