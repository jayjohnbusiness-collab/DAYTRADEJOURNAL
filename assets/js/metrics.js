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
    const winRate = decided ? (wins.length / decided) * 100 : 0;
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
        winRate: wins + losses ? (wins / (wins + losses)) * 100 : 0,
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
  };
});
