/*
 * Zenith Journal — pure analytics helpers.
 * No DOM access in here so it can be unit-tested with Node (see tests/).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ZMetrics = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const num = (v, d = 0) => {
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : d;
  };

  const round2 = (n) => Math.round(n * 100) / 100;

  /**
   * How a breakeven trade (P&L of exactly 0) counts toward win rate:
   * 'exclude' leaves it out (the default), 'win' or 'loss' counts it as one.
   */
  let breakevenMode = 'exclude';
  function setBreakeven(mode) { breakevenMode = ['win', 'loss'].includes(mode) ? mode : 'exclude'; }
  function rateOf(wins, losses, even) {
    if (breakevenMode === 'win') return wins + losses + even ? ((wins + even) / (wins + losses + even)) * 100 : 0;
    if (breakevenMode === 'loss') return wins + losses + even ? (wins / (wins + losses + even)) * 100 : 0;
    return wins + losses ? (wins / (wins + losses)) * 100 : 0;
  }

  /** Local-time YYYY-MM-DD for a Date (avoids the UTC shift of toISOString). */
  function toDateStr(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function toTimeStr(d) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /** Parse 'YYYY-MM-DD' as a local date (midnight). */
  function parseDate(str) {
    const [y, m, d] = String(str).split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  function tradeTimestamp(t) {
    const d = parseDate(t.date);
    const [h, mi] = String(t.time || '00:00').split(':').map(Number);
    d.setHours(h || 0, mi || 0, 0, 0);
    return d.getTime();
  }

  /** Oldest -> newest. Ties broken by id so ordering is stable. */
  function sortChronological(trades) {
    return [...trades].sort((a, b) => tradeTimestamp(a) - tradeTimestamp(b) || String(a.id).localeCompare(String(b.id)));
  }

  /** Price points captured in the trader's favour (negative = against). */
  function pointDiff(direction, entry, exit) {
    return direction === 'SHORT' ? num(entry) - num(exit) : num(exit) - num(entry);
  }

  function grossPnl({ direction, entry, exit, units, multiplier }) {
    return pointDiff(direction, entry, exit) * num(units) * num(multiplier, 1);
  }

  function netPnl(trade) {
    return round2(grossPnl(trade) - num(trade.fees));
  }

  /**
   * Initial risk for a trade.
   * mode: 'dollars' | 'points' | 'price' (stop price) | 'rr' (manual R; risk derived from result)
   * Returns { pointRisk, dollarRisk } or null when not enough info.
   */
  function computeRisk(mode, value, trade) {
    const v = num(value, NaN);
    if (!Number.isFinite(v) || v <= 0) return null;
    const perPoint = num(trade.units) * num(trade.multiplier, 1);
    if (perPoint <= 0) return null;
    let pointRisk;
    if (mode === 'dollars') pointRisk = v / perPoint;
    else if (mode === 'points') pointRisk = v;
    else if (mode === 'price') pointRisk = Math.abs(num(trade.entry) - v);
    else if (mode === 'rr') pointRisk = Math.abs(pointDiff(trade.direction, trade.entry, trade.exit)) / v;
    else return null;
    if (!(pointRisk > 0)) return null;
    return { pointRisk, dollarRisk: round2(pointRisk * perPoint) };
  }

  /** R multiple = net P&L / initial dollar risk. For 'rr' mode the sign follows the result. */
  function computeR(net, risk) {
    if (!risk || !(risk.dollarRisk > 0)) return null;
    return Math.round((net / risk.dollarRisk) * 100) / 100;
  }

  function streaks(sortedTrades) {
    let longestWin = 0, longestLoss = 0, run = 0, runType = null;
    for (const t of sortedTrades) {
      const type = t.pnl > 0 ? 'W' : t.pnl < 0 ? 'L' : null;
      if (!type) { run = 0; runType = null; continue; }
      if (type === runType) run++;
      else { run = 1; runType = type; }
      if (type === 'W') longestWin = Math.max(longestWin, run);
      else longestLoss = Math.max(longestLoss, run);
    }
    return { current: { type: runType, count: runType ? run : 0 }, longestWin, longestLoss };
  }

  function equityCurve(trades, startingBalance = 0) {
    let cum = 0;
    return sortChronological(trades).map((t) => {
      cum = round2(cum + num(t.pnl));
      return { date: t.date, time: t.time, id: t.id, cum, equity: round2(startingBalance + cum) };
    });
  }

  function maxDrawdown(trades, startingBalance = 0) {
    let peak = startingBalance, maxDD = 0, maxDDPct = 0;
    for (const p of equityCurve(trades, startingBalance)) {
      if (p.equity > peak) peak = p.equity;
      const dd = peak - p.equity;
      if (dd > maxDD) maxDD = dd;
      if (peak > 0 && dd / peak > maxDDPct) maxDDPct = dd / peak;
    }
    return { amount: round2(maxDD), pct: maxDDPct * 100 };
  }

  function summarize(trades, startingBalance = 0) {
    const n = trades.length;
    const wins = trades.filter((t) => t.pnl > 0);
    const losses = trades.filter((t) => t.pnl < 0);
    const net = round2(trades.reduce((a, t) => a + num(t.pnl), 0));
    const grossWin = wins.reduce((a, t) => a + t.pnl, 0);
    const grossLoss = Math.abs(losses.reduce((a, t) => a + t.pnl, 0));
    const withR = trades.filter((t) => Number.isFinite(t.rMultiple));
    const withHold = trades.filter((t) => Number.isFinite(t.holdMinutes) && t.holdMinutes >= 0);
    const decided = wins.length + losses.length;
    const avgWin = wins.length ? grossWin / wins.length : 0;
    const avgLoss = losses.length ? grossLoss / losses.length : 0;
    const winRate = rateOf(wins.length, losses.length, n - decided);
    const sorted = sortChronological(trades);
    return {
      count: n,
      wins: wins.length,
      losses: losses.length,
      breakeven: n - decided,
      net,
      grossWin: round2(grossWin),
      grossLoss: round2(grossLoss),
      fees: round2(trades.reduce((a, t) => a + num(t.fees), 0)),
      winRate,
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : 0,
      avgWin,
      avgLoss,
      payoffRatio: avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? Infinity : 0,
      expectancy: n ? net / n : 0,
      avgR: withR.length ? withR.reduce((a, t) => a + t.rMultiple, 0) / withR.length : null,
      rCount: withR.length,
      avgHold: withHold.length ? withHold.reduce((a, t) => a + t.holdMinutes, 0) / withHold.length : null,
      largestWin: wins.length ? Math.max(...wins.map((t) => t.pnl)) : 0,
      largestLoss: losses.length ? Math.min(...losses.map((t) => t.pnl)) : 0,
      returnPct: startingBalance > 0 ? (net / startingBalance) * 100 : null,
      drawdown: maxDrawdown(trades, startingBalance),
      streaks: streaks(sorted),
    };
  }

  /** Group trades and summarize each bucket. Returns array sorted by `order` or net desc. */
  function groupBy(trades, keyFn, order) {
    const map = new Map();
    for (const t of trades) {
      const keys = [].concat(keyFn(t)).filter((k) => k !== undefined && k !== null && k !== '');
      for (const k of keys) {
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(t);
      }
    }
    const rows = [...map.entries()].map(([key, list]) => {
      const wins = list.filter((t) => t.pnl > 0).length;
      const losses = list.filter((t) => t.pnl < 0).length;
      const withR = list.filter((t) => Number.isFinite(t.rMultiple));
      return {
        key,
        count: list.length,
        wins,
        losses,
        net: round2(list.reduce((a, t) => a + num(t.pnl), 0)),
        winRate: rateOf(wins, losses, list.length - wins - losses),
        avgR: withR.length ? withR.reduce((a, t) => a + t.rMultiple, 0) / withR.length : null,
      };
    });
    if (order) return order.map((k) => rows.find((r) => r.key === k) || { key: k, count: 0, wins: 0, losses: 0, net: 0, winRate: 0, avgR: null });
    return rows.sort((a, b) => b.net - a.net);
  }

  const hourOf = (t) => parseInt(String(t.time || '').split(':')[0], 10);

  function byHour(trades) {
    const hours = trades.map(hourOf).filter(Number.isFinite);
    const lo = Math.min(9, ...hours);
    const hi = Math.max(15, ...hours);
    const order = [];
    for (let h = lo; h <= hi; h++) order.push(h);
    return groupBy(trades, hourOf, order);
  }

  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function byWeekday(trades) {
    const rows = groupBy(trades, (t) => parseDate(t.date).getDay(), [0, 1, 2, 3, 4, 5, 6]);
    // Hide weekend buckets when nobody trades them.
    return rows.filter((r) => (r.key !== 0 && r.key !== 6) || r.count > 0).map((r) => ({ ...r, label: WEEKDAYS[r.key] }));
  }

  function hourLabel(h) {
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${hh} ${suffix}`;
  }

  /** Best (highest net) hour with at least one trade, as a readable window. */
  function primeWindow(trades) {
    const rows = byHour(trades).filter((r) => r.count > 0);
    if (!rows.length) return null;
    const best = rows.reduce((a, b) => (b.net > a.net ? b : a));
    if (best.net <= 0) return null;
    return { hour: best.key, net: best.net, label: `${hourLabel(best.key)} – ${hourLabel((best.key + 1) % 24)}` };
  }

  function dailyPnl(trades) {
    const map = {};
    for (const t of trades) {
      if (!map[t.date]) map[t.date] = { net: 0, count: 0, wins: 0, losses: 0 };
      const d = map[t.date];
      d.net = round2(d.net + num(t.pnl));
      d.count++;
      if (t.pnl > 0) d.wins++;
      else if (t.pnl < 0) d.losses++;
    }
    return map;
  }

  /** Histogram of R multiples into fixed buckets. */
  function rDistribution(trades) {
    const buckets = [
      { label: '≤ -2R', test: (r) => r <= -2 },
      { label: '-2 to -1R', test: (r) => r > -2 && r <= -1 },
      { label: '-1 to 0R', test: (r) => r > -1 && r < 0 },
      { label: '0 to 1R', test: (r) => r >= 0 && r < 1 },
      { label: '1 to 2R', test: (r) => r >= 1 && r < 2 },
      { label: '2 to 3R', test: (r) => r >= 2 && r < 3 },
      { label: '≥ 3R', test: (r) => r >= 3 },
    ];
    const rs = trades.map((t) => t.rMultiple).filter(Number.isFinite);
    return buckets.map((b) => ({ label: b.label, count: rs.filter(b.test).length }));
  }

  const RISKY_EMOTIONS = ['FOMO', 'Anxious', 'Revenge', 'Greedy'];

  /** Discipline view: trades taken in a poor state or tagged with mistakes. */
  function discipline(trades) {
    const flagged = trades.filter((t) => RISKY_EMOTIONS.includes(t.emotion) || (t.mistakes && t.mistakes.length));
    const emotional = trades.filter((t) => RISKY_EMOTIONS.includes(t.emotion));
    const mistakes = trades.filter((t) => t.mistakes && t.mistakes.length);
    const risks = trades.map((t) => t.riskDollars).filter((r) => r > 0);
    let consistency = null;
    if (risks.length >= 2) {
      const mean = risks.reduce((a, b) => a + b, 0) / risks.length;
      const sd = Math.sqrt(risks.reduce((a, r) => a + (r - mean) ** 2, 0) / risks.length);
      consistency = Math.max(0, 100 - (sd / mean) * 100);
    }
    return {
      adherence: trades.length ? ((trades.length - flagged.length) / trades.length) * 100 : null,
      emotionalCount: emotional.length,
      emotionalNet: round2(emotional.reduce((a, t) => a + t.pnl, 0)),
      mistakeCount: mistakes.length,
      mistakeNet: round2(mistakes.reduce((a, t) => a + t.pnl, 0)),
      riskConsistency: consistency,
    };
  }

  /**
   * Day-by-day streaks over trading days (days with at least one trade).
   * opts.lossLimit: a day at or below −lossLimit breaks the plan streak.
   * opts.plans: { date: { maxTrades } }; more trades than the max breaks it.
   * A day also breaks the plan streak if any trade on it is marked "broke plan".
   * Returns { plan: { current, best }, green: { current, best }, days }.
   */
  function dayStreaks(trades, opts = {}) {
    const byDay = new Map();
    for (const t of trades) {
      if (!byDay.has(t.date)) byDay.set(t.date, []);
      byDay.get(t.date).push(t);
    }
    const limit = num(opts.lossLimit);
    const plans = opts.plans || {};
    const days = [...byDay.keys()].sort().map((date) => {
      const list = byDay.get(date);
      const net = round2(list.reduce((a, t) => a + num(t.pnl), 0));
      const max = plans[date] ? num(plans[date].maxTrades) : 0;
      const reasons = [];
      if (list.some((t) => t.planStatus === 'broke')) reasons.push('broke');
      if (limit > 0 && net <= -limit) reasons.push('limit');
      if (max > 0 && list.length > max) reasons.push('max');
      return { date, net, count: list.length, kept: !reasons.length, reasons };
    });
    const run = (ok) => {
      let best = 0, cur = 0;
      for (const d of days) { cur = ok(d) ? cur + 1 : 0; best = Math.max(best, cur); }
      return { current: cur, best };
    };
    return { plan: run((d) => d.kept), green: run((d) => d.net > 0), days };
  }

  /**
   * Progress toward a month's goals. month is 'YYYY-MM'; goals { pnl, maxRed }.
   * today (YYYY-MM-DD) sets how many weekdays are left (including today).
   */
  function monthGoals(trades, month, goals = {}, today = '') {
    const list = trades.filter((t) => String(t.date).startsWith(month));
    const daily = dailyPnl(list);
    const nets = Object.values(daily).map((d) => d.net);
    const net = round2(list.reduce((a, t) => a + num(t.pnl), 0));
    const target = num(goals.pnl), maxRed = num(goals.maxRed);
    const red = nets.filter((n) => n < 0).length;
    const [y, m] = month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    let left = 0;
    const startDay = today.startsWith(month) ? Number(today.slice(8, 10)) : today > month ? last + 1 : 1;
    for (let d = startDay; d <= last; d++) { const wd = new Date(y, m - 1, d).getDay(); if (wd !== 0 && wd !== 6) left++; }
    return {
      net, target, toGo: target > 0 ? round2(Math.max(0, target - net)) : 0,
      progress: target > 0 ? Math.max(0, Math.min(1, net / target)) : 0,
      reached: target > 0 && net >= target,
      days: nets.length, green: nets.filter((n) => n > 0).length, red, maxRed,
      redLeft: maxRed > 0 ? Math.max(0, maxRed - red) : null, overRed: maxRed > 0 && red > maxRed,
      weekdaysLeft: left,
    };
  }

  /**
   * Suggested A/B/C grades from how a trade was run, never from whether it made money.
   * Every trade starts at 100 and loses points for each problem found.
   * opts: { lossLimit, setups: [names], cutoffs: { a: 85, b: 60 } }
   * Returns Map(id -> { grade, score, reasons: [{ text, pts }], partial }).
   * Imported trades (id starting "csv") have no stop, setup or mindset to check,
   * so those checks are skipped and the grade is marked partial.
   */
  const AUTO_GRADE = { a: 85, b: 60 };
  const isImported = (t) => String(t.id).startsWith('csv') || t.source === 'csv';
  function autoGrades(trades, opts = {}) {
    const cut = { ...AUTO_GRADE, ...(opts.cutoffs || {}) };
    const limit = num(opts.lossLimit);
    const setups = new Set(opts.setups || []);
    const out = new Map();
    // Usual size per symbol: the median of that symbol's trades.
    const sizes = new Map();
    for (const t of trades) {
      const u = num(t.units);
      if (!(u > 0)) continue;
      const k = String(t.ticker || '').toUpperCase();
      if (!sizes.has(k)) sizes.set(k, []);
      sizes.get(k).push(u);
    }
    const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    // Day's P&L before each trade, in time order.
    const before = new Map();
    const byDay = new Map();
    for (const t of trades) { if (!byDay.has(t.date)) byDay.set(t.date, []); byDay.get(t.date).push(t); }
    for (const list of byDay.values()) {
      let cum = 0;
      for (const t of sortChronological(list)) { before.set(t.id, cum); cum += num(t.pnl); }
    }
    for (const t of trades) {
      const reasons = [];
      const hit = (text, pts) => reasons.push({ text, pts });
      const imported = isImported(t);
      const after = limit > 0 && (before.get(t.id) || 0) <= -limit;
      if (after) hit('Taken after the daily loss limit', 30);
      else if (t.planStatus === 'broke') hit('Broke the day\'s plan', 30);
      if (Number.isFinite(t.rMultiple) && t.rMultiple < -1.2) hit(`Lost ${Math.abs(t.rMultiple).toFixed(1)}R, more than planned`, 30);
      const mis = (t.mistakes || []).filter(Boolean);
      if (mis.length) hit(`Mistake${mis.length > 1 ? 's' : ''}: ${mis.join(', ')}`, Math.min(45, 15 * mis.length));
      const k = String(t.ticker || '').toUpperCase();
      const others = sizes.get(k) || [];
      if (others.length >= 4) {
        const usual = median(others);
        const x = num(t.units) / usual;
        if (usual > 0 && x >= 1.5) hit(`Size ${x.toFixed(1)}× your usual ${k}`, 15);
      }
      if (!imported) {
        if (!(num(t.riskDollars) > 0)) hit('No stop entered', 5);
        if (RISKY_EMOTIONS.includes(t.emotion)) hit(`Mindset: ${t.emotion}`, 10);
        if (!t.setup || t.setup === 'Unspecified' || (setups.size && !setups.has(t.setup))) hit('Setup isn\'t one of your playbook setups', 5);
      }
      const score = Math.max(0, 100 - reasons.reduce((a, r) => a + r.pts, 0));
      out.set(t.id, { grade: score >= cut.a ? 'A' : score >= cut.b ? 'B' : 'C', score, reasons, partial: imported });
    }
    return out;
  }

  /**
   * Exit quality from MAE/MFE, both in points measured from entry (how far the trade went
   * against you, and in your favour, before you closed it). Only trades with both are used.
   */
  function exitQuality(trades) {
    const list = trades.filter((t) => Number.isFinite(t.mae) && Number.isFinite(t.mfe) && t.mae >= 0 && t.mfe >= 0);
    const riskPts = (t) => (num(t.riskDollars) > 0 && num(t.units) > 0 ? num(t.riskDollars) / (num(t.units) * (num(t.multiplier) || 1)) : null);
    const winners = list.filter((t) => t.pnl > 0 && t.mfe > 0);
    const captured = winners.map((t) => Math.max(0, Math.min(1, pointDiff(t.direction, t.entry, t.exit) / t.mfe)));
    const gave = list.filter((t) => t.pnl <= 0 && riskPts(t) && t.mfe >= riskPts(t));
    const losers = list.filter((t) => t.pnl < 0 && riskPts(t));
    const maeR = losers.map((t) => t.mae / riskPts(t));
    const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    return {
      tracked: list.length,
      winners: { count: winners.length, captured: avg(captured) },
      gaveBack: { count: gave.length, net: round2(gave.reduce((a, t) => a + num(t.pnl), 0)) },
      losers: { count: losers.length, maeR: avg(maeR), beyond: maeR.filter((r) => r > 1.05).length },
    };
  }

  /**
   * Merge a backup into this journal without losing either side.
   * Trades match by id; when both have one, the more recently edited copy wins.
   * Accounts, payouts, setups, notes, plans and reviews are combined; this journal wins ties.
   */
  function mergeJournal(local, incoming) {
    const stamp = (t) => ((t.history && t.history.length && t.history[t.history.length - 1].at) || t.createdAt || '');
    const byId = new Map(local.trades.map((t) => [String(t.id), t]));
    let added = 0, updated = 0;
    for (const t of incoming.trades || []) {
      const k = String(t.id), mine = byId.get(k);
      if (!mine) { byId.set(k, t); added++; } else if (stamp(t) > stamp(mine)) { byId.set(k, t); updated++; }
    }
    const ls = local.settings || {}, is = incoming.settings || {};
    const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];
    const accounts = (ls.accounts || []).map((a) => {
      const other = (is.accounts || []).find((b) => b.id === a.id);
      if (!other || !other.cash) return a;
      const ids = new Set((a.cash || []).map((c) => c.id));
      return { ...a, cash: [...(a.cash || []), ...other.cash.filter((c) => !ids.has(c.id))] };
    });
    for (const b of is.accounts || []) if (!accounts.some((a) => a.id === b.id)) accounts.push(b);
    const notes = { ...(local.dayNotes || {}) };
    for (const [d, v] of Object.entries(incoming.dayNotes || {})) {
      const m = notes[d];
      notes[d] = !m || m.includes(v) ? (m || v) : v.includes(m) ? v : `${m}\n\n${v}`;
    }
    const keep = (a, b) => ({ ...(b || {}), ...(a || {}) });
    return {
      trades: [...byId.values()],
      settings: {
        ...ls, accounts: accounts.length ? accounts : ls.accounts,
        playbook: keep(ls.playbook, is.playbook),
        strategies: union(ls.strategies, is.strategies), mistakeTags: union(ls.mistakeTags, is.mistakeTags), rules: union(ls.rules, is.rules),
      },
      dayNotes: notes,
      plans: keep(local.plans, incoming.plans), reviews: keep(local.reviews, incoming.reviews),
      prefs: keep(local.prefs, incoming.prefs), recaps: keep(local.recaps, incoming.recaps),
      added, updated,
    };
  }

  const fmtMoney = (n) => {
    const v = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `${n < 0 ? '-' : n > 0 ? '+' : ''}$${v}`;
  };

  /** Rule-based coaching notes derived from the data (no external AI). */
  function insights(trades) {
    const out = [];
    if (trades.length < 3) {
      out.push('Log a few more trades to unlock personalised insights.');
      return out;
    }
    const s = summarize(trades);
    const setups = groupBy(trades, (t) => t.setup).filter((r) => r.count >= 2);
    const hours = byHour(trades).filter((r) => r.count > 0);
    const d = discipline(trades);
    const prime = primeWindow(trades);

    if (prime) out.push(`Your best window is ${prime.label} (${fmtMoney(prime.net)}). Concentrate size there.`);
    const worstHour = hours.length ? hours.reduce((a, b) => (b.net < a.net ? b : a)) : null;
    if (worstHour && worstHour.net < 0) out.push(`The ${hourLabel(worstHour.key)} hour is costing you ${fmtMoney(worstHour.net)}. Consider sitting it out.`);
    if (setups.length) {
      const worst = setups[setups.length - 1];
      if (worst.net < 0) out.push(`"${worst.key}" is net ${fmtMoney(worst.net)} over ${worst.count} trades. Review or pause this setup.`);
    }
    if (d.emotionalCount && d.emotionalNet < 0) out.push(`Trades tagged FOMO/Anxious/Revenge cost ${fmtMoney(d.emotionalNet)}. Step away when you feel that state.`);
    if (d.mistakeCount && d.mistakeNet < 0) out.push(`Mistake-tagged trades are net ${fmtMoney(d.mistakeNet)}. Fixing these is free edge.`);
    if (s.avgLoss > 0 && s.avgWin < s.avgLoss) out.push(`Average loss (${fmtMoney(-s.avgLoss)}) is bigger than average win (${fmtMoney(s.avgWin)}). Tighten stops or let winners run.`);
    if (s.streaks.current.type === 'L' && s.streaks.current.count >= 3) out.push(`You're on a ${s.streaks.current.count}-trade losing streak. Cut size until you string together a green trade.`);
    if (!out.length) out.push('Execution looks clean. Keep following your plan and logging every trade.');
    return out;
  }

  /**
   * Prop-firm account rules, evaluated on closed trades.
   * rules: {
   *   start: account size, target: profit target ($), maxDD: max drawdown ($),
   *   ddMode: 'trailing' (high-water mark after each trade) | 'eod' (end-of-day balances) | 'static',
   *   lockAt: balance at which the drawdown threshold stops trailing (null = never),
   *   consistency: best day may be at most this % of total profit (0 = off),
   *   minDays: minimum trading days, startDate: 'YYYY-MM-DD' (trades before it are ignored)
   * }
   * The drawdown is measured on closed trades only, so intraday open-trade
   * swings that a firm counts are not visible here.
   */
  function propStatus(trades, rules) {
    const start = num(rules.start);
    const maxDD = num(rules.maxDD);
    const target = num(rules.target);
    const mode = rules.ddMode || 'trailing';
    const cap = rules.lockAt === null || rules.lockAt === undefined || rules.lockAt === '' ? Infinity : num(rules.lockAt);
    const list = sortChronological(trades.filter((t) => !rules.startDate || t.date >= rules.startDate));

    let bal = start, hw = start, breached = false, breachDate = null;
    const thresholdFor = (h) => (mode === 'static' || !(maxDD > 0) ? start - maxDD : Math.min(h - maxDD, cap));
    let threshold = thresholdFor(hw);
    const days = new Map();
    for (const t of list) days.set(t.date, (days.get(t.date) || []).concat(t));
    for (const [date, dayTrades] of days) {
      for (const t of dayTrades) {
        bal = round2(bal + num(t.pnl));
        if (mode === 'trailing') hw = Math.max(hw, bal);
        threshold = thresholdFor(hw);
        if (!breached && maxDD > 0 && bal <= threshold) { breached = true; breachDate = date; }
      }
      if (mode === 'eod') { hw = Math.max(hw, bal); threshold = thresholdFor(hw); }
    }

    const dayNets = [...days.values()].map((ts) => round2(ts.reduce((a, t) => a + num(t.pnl), 0)));
    const profit = round2(bal - start);
    const bestDay = dayNets.length ? Math.max(0, ...dayNets) : 0;
    const consistency = num(rules.consistency);
    const consistencyPct = profit > 0 ? (bestDay / profit) * 100 : null;
    const consistencyOk = !(consistency > 0) || consistencyPct === null || consistencyPct <= consistency + 1e-9;
    // Total profit needed so the best day fits inside the consistency rule.
    const consistencyNeeds = consistency > 0 && bestDay > 0 ? round2(Math.max(0, bestDay / (consistency / 100) - profit)) : 0;
    const tradingDays = days.size;
    const minDays = num(rules.minDays);
    const cushion = round2(bal - threshold);
    const targetMet = target > 0 ? profit >= target : false;
    const passed = !breached && targetMet && tradingDays >= minDays && consistencyOk;
    let status = 'ok';
    if (breached) status = 'breached';
    else if (passed) status = 'passed';
    else if (maxDD > 0 && cushion < maxDD * 0.25) status = 'warning';
    return {
      balance: bal, profit, highWater: hw, threshold: round2(threshold), cushion,
      target, targetLeft: round2(Math.max(0, target - profit)), progress: target > 0 ? Math.max(0, Math.min(1, profit / target)) : 0,
      bestDay, consistencyPct, consistencyOk, consistencyNeeds,
      tradingDays, minDays, daysLeft: Math.max(0, minDays - tradingDays),
      breached, breachDate, passed, status, locked: mode !== 'static' && threshold >= cap,
    };
  }

  /**
   * Position size from risk: how many contracts/shares fit a dollar risk
   * between entry and stop. Rounds down to whole `step` units.
   */
  function positionSize({ risk, entry, stop, multiplier = 1, step = 1 }) {
    const r = num(risk), e = num(entry), s = num(stop), m = num(multiplier, 1) || 1, st = num(step, 1) || 1;
    const dist = Math.abs(e - s);
    if (!(r > 0) || !(e > 0) || !(s > 0) || !(dist > 0)) return null;
    const perUnit = dist * m;
    const units = Math.floor(r / perUnit / st + 1e-9) * st;
    return {
      units, perUnit: round2(perUnit), points: round2(dist),
      actualRisk: round2(units * perUnit), unused: round2(r - units * perUnit),
      direction: s < e ? 'LONG' : 'SHORT',
    };
  }

  return {
    propStatus, positionSize,
    num, round2, toDateStr, toTimeStr, parseDate, tradeTimestamp, sortChronological,
    pointDiff, grossPnl, netPnl, computeRisk, computeR, streaks, equityCurve, maxDrawdown,
    summarize, groupBy, byHour, byWeekday, hourLabel, primeWindow, dailyPnl, rDistribution,
    discipline, insights, fmtMoney, WEEKDAYS, RISKY_EMOTIONS,
    setBreakeven, dayStreaks, monthGoals, autoGrades, AUTO_GRADE, exitQuality, mergeJournal,
  };
});
