const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../assets/js/metrics.js');

const T = (o) => ({ id: o.id || Math.random().toString(36), date: '2026-11-02', time: '09:45', ticker: 'X', direction: 'LONG', setup: 'S', emotion: 'Calm', mistakes: [], fees: 0, multiplier: 1, ...o });

test('netPnl handles long, short, multiplier and fees', () => {
  assert.equal(M.netPnl({ direction: 'LONG', entry: 100, exit: 102.5, units: 200, multiplier: 1, fees: 5 }), 495);
  assert.equal(M.netPnl({ direction: 'SHORT', entry: 30156, exit: 29754.5, units: 3, multiplier: 20, fees: 0 }), 24090);
  assert.equal(M.netPnl({ direction: 'SHORT', entry: 175.2, exit: 177.1, units: 400, multiplier: 1, fees: 0 }), -760);
});

test('computeRisk supports all modes and R multiple uses net P&L', () => {
  const base = { direction: 'LONG', entry: 100, exit: 104, units: 100, multiplier: 1, fees: 0 };
  assert.deepEqual(M.computeRisk('price', 98, base), { pointRisk: 2, dollarRisk: 200 });
  assert.deepEqual(M.computeRisk('dollars', 200, base), { pointRisk: 2, dollarRisk: 200 });
  assert.deepEqual(M.computeRisk('points', 2, base), { pointRisk: 2, dollarRisk: 200 });
  assert.deepEqual(M.computeRisk('rr', 2, base), { pointRisk: 2, dollarRisk: 200 });
  assert.equal(M.computeRisk('price', '', base), null);
  assert.equal(M.computeR(400, { dollarRisk: 200 }), 2);
  assert.equal(M.computeR(400, null), null);
});

test('summarize computes win rate, profit factor, expectancy and streaks', () => {
  const trades = [
    T({ date: '2026-11-02', pnl: 300, rMultiple: 3 }),
    T({ date: '2026-11-03', pnl: -100, rMultiple: -1 }),
    T({ date: '2026-11-04', pnl: 200, rMultiple: 2 }),
    T({ date: '2026-11-05', pnl: 100, rMultiple: 1 }),
  ];
  const s = M.summarize(trades, 10000);
  assert.equal(s.net, 500);
  assert.equal(s.winRate, 75);
  assert.equal(s.profitFactor, 6);
  assert.equal(s.expectancy, 125);
  assert.equal(s.avgR, 1.25);
  assert.equal(s.returnPct, 5);
  assert.deepEqual(s.streaks.current, { type: 'W', count: 2 });
  assert.equal(s.streaks.longestWin, 2);
  assert.equal(s.streaks.longestLoss, 1);
});

test('profit factor is Infinity with no losses and 0 with no trades', () => {
  assert.equal(M.summarize([T({ pnl: 50 })]).profitFactor, Infinity);
  assert.equal(M.summarize([]).profitFactor, 0);
  assert.equal(M.summarize([]).winRate, 0);
});

test('maxDrawdown measures peak-to-trough on chronological equity', () => {
  const trades = [
    T({ date: '2026-11-02', pnl: 1000 }),
    T({ date: '2026-11-03', pnl: -400 }),
    T({ date: '2026-11-04', pnl: -200 }),
    T({ date: '2026-11-05', pnl: 900 }),
  ];
  const dd = M.maxDrawdown(trades, 10000);
  assert.equal(dd.amount, 600);
  assert.ok(Math.abs(dd.pct - (600 / 11000) * 100) < 1e-9);
});

test('byHour and primeWindow find the best hour', () => {
  const trades = [T({ time: '09:31', pnl: 500 }), T({ time: '09:50', pnl: -100 }), T({ time: '14:10', pnl: -300 })];
  const rows = M.byHour(trades);
  assert.equal(rows.find((r) => r.key === 9).net, 400);
  assert.equal(M.primeWindow(trades).label, '9 AM – 10 AM');
});

test('dailyPnl and toDateStr use local dates', () => {
  const daily = M.dailyPnl([T({ date: '2026-11-02', pnl: 10 }), T({ date: '2026-11-02', pnl: -4 }), T({ date: '2026-11-03', pnl: 7 })]);
  assert.deepEqual(daily['2026-11-02'], { net: 6, count: 2, wins: 1, losses: 1 });
  assert.equal(M.toDateStr(new Date(2026, 0, 5, 23, 30)), '2026-01-05');
});

test('discipline flags emotional and mistake trades', () => {
  const d = M.discipline([T({ pnl: 100 }), T({ pnl: -50, emotion: 'FOMO' }), T({ pnl: -30, mistakes: ['Chased entry'] })]);
  assert.equal(d.emotionalNet, -50);
  assert.equal(d.mistakeNet, -30);
  assert.ok(Math.abs(d.adherence - 100 / 3) < 1e-9);
});

test('insights returns guidance strings', () => {
  const trades = [T({ time: '09:40', pnl: 400 }), T({ time: '13:10', pnl: -300, emotion: 'FOMO' }), T({ time: '13:20', pnl: -200, emotion: 'Revenge' })];
  const out = M.insights(trades);
  assert.ok(out.length >= 2);
  assert.ok(out.some((s) => s.includes('FOMO')));
});

test('breakeven trades: left out, counted as wins or counted as losses', () => {
  const list = [T({ pnl: 100 }), T({ pnl: -50 }), T({ pnl: 0 }), T({ pnl: 0 })];
  try {
    assert.equal(M.summarize(list).winRate, 50);
    M.setBreakeven('win');
    assert.equal(M.summarize(list).winRate, 75);
    assert.equal(M.groupBy(list, (t) => t.setup)[0].winRate, 75);
    M.setBreakeven('loss');
    assert.equal(M.summarize(list).winRate, 25);
  } finally { M.setBreakeven('exclude'); }
  assert.equal(M.summarize(list).winRate, 50);
});

test('dayStreaks counts plan-kept and green trading days', () => {
  const d = (date, pnl, extra = {}) => T({ date, pnl, ...extra });
  const trades = [
    d('2026-11-02', 100), d('2026-11-03', -40), d('2026-11-04', 60, { planStatus: 'broke' }),
    d('2026-11-05', 50), d('2026-11-06', -600), d('2026-11-09', 30), d('2026-11-09', 20), d('2026-11-09', 10),
    d('2026-11-10', 80), d('2026-11-11', 90),
  ];
  const s = M.dayStreaks(trades, { lossLimit: 500, plans: { '2026-11-09': { maxTrades: 2 } } });
  // Kept: 02 03 | broke 04 | 05 | limit 06 | max 09 | 10 11
  assert.deepEqual(s.plan, { current: 2, best: 2 });
  assert.deepEqual(s.green, { current: 3, best: 3 });
  assert.deepEqual(s.days.find((x) => x.date === '2026-11-09').reasons, ['max']);
});

test('monthGoals reports progress, red days and weekdays left', () => {
  const trades = [T({ date: '2026-12-01', pnl: 1500 }), T({ date: '2026-12-02', pnl: -300 }), T({ date: '2026-12-03', pnl: -100 }), T({ date: '2026-11-30', pnl: 999 })];
  const g = M.monthGoals(trades, '2026-12', { pnl: 4400, maxRed: 3 }, '2026-12-04');
  assert.equal(g.net, 1100);
  assert.equal(g.toGo, 3300);
  assert.equal(g.progress, 0.25);
  assert.equal(g.red, 2);
  assert.equal(g.redLeft, 1);
  assert.equal(g.weekdaysLeft, 20); // Dec 4 (Fri) to Dec 31, weekdays only
  assert.equal(M.monthGoals(trades, '2026-11', {}, '2026-12-04').weekdaysLeft, 0);
});

test('autoGrades scores process, not profit', () => {
  const base = { ticker: 'ES', units: 1, riskDollars: 100, setup: 'ORB', emotion: 'Calm' };
  const trades = [
    T({ id: 'clean-loss', ...base, pnl: -100, rMultiple: -1, time: '09:40' }),
    T({ id: 'u1', ...base, date: '2026-11-03', pnl: 50 }), T({ id: 'u2', ...base, date: '2026-11-04', pnl: 50 }), T({ id: 'u3', ...base, date: '2026-11-05', pnl: 50 }),
    T({ id: 'lucky', ...base, units: 3, pnl: 900, planStatus: 'broke', mistakes: ['Chased entry'], emotion: 'FOMO', time: '10:00' }),
    T({ id: 'no-stop', ...base, date: '2026-11-06', riskDollars: null, pnl: 20 }),
    T({ id: 'big-loss', ...base, date: '2026-11-07', pnl: -250, rMultiple: -2.5 }),
    T({ id: 'csv-1', ...base, date: '2026-11-09', riskDollars: null, setup: 'CSV Import', pnl: -40 }),
  ];
  const g = M.autoGrades(trades, { setups: ['ORB'], lossLimit: 0 });
  assert.equal(g.get('clean-loss').grade, 'A');
  assert.equal(g.get('clean-loss').score, 100);
  const lucky = g.get('lucky');
  assert.equal(lucky.grade, 'C'); // broke plan 30 + mistake 15 + size 15 + FOMO 10 = 70 off
  assert.equal(lucky.score, 30);
  assert.deepEqual(lucky.reasons.map((r) => r.pts), [30, 15, 15, 10]);
  assert.equal(g.get('no-stop').grade, 'A'); // 95
  assert.equal(g.get('big-loss').grade, 'B'); // 70
  const csv = g.get('csv-1');
  assert.equal(csv.partial, true);
  assert.equal(csv.score, 100); // stop, setup and mindset not checked on imports
  // Taken after the loss limit was already hit
  const day = [T({ id: 'd1', pnl: -600, time: '09:35', riskDollars: 100, setup: 'ORB' }), T({ id: 'd2', pnl: 300, time: '10:30', riskDollars: 100, setup: 'ORB', planStatus: 'broke' })];
  const g2 = M.autoGrades(day, { setups: ['ORB'], lossLimit: 500, cutoffs: { a: 90, b: 75 } });
  assert.equal(g2.get('d2').reasons[0].text, 'Taken after the daily loss limit');
  assert.equal(g2.get('d2').reasons.length, 1); // the lockout's broke-plan mark isn't counted twice
  assert.equal(g2.get('d2').grade, 'C'); // 70 is under the custom B cutoff of 75
});

test('exitQuality: share of the move kept, gave-backs and MAE in R', () => {
  const b = { direction: 'LONG', entry: 100, units: 10, multiplier: 1, riskDollars: 20 }; // risk 2 points
  const trades = [
    T({ ...b, exit: 106, pnl: 60, mae: 1, mfe: 8 }),   // kept 6 of 8
    T({ ...b, exit: 102, pnl: 20, mae: 0.5, mfe: 8 }), // kept 2 of 8
    T({ ...b, exit: 99, pnl: -10, mae: 1.5, mfe: 3 }), // was +1.5R, closed red
    T({ ...b, exit: 97, pnl: -30, mae: 3, mfe: 0 }),   // went 1.5R against: past the stop
    T({ ...b, exit: 101, pnl: 10 }),                   // no MAE/MFE: ignored
  ];
  const q = M.exitQuality(trades);
  assert.equal(q.tracked, 4);
  assert.equal(q.winners.count, 2);
  assert.equal(q.winners.captured, 0.5);
  assert.deepEqual(q.gaveBack, { count: 1, net: -10 });
  assert.equal(q.losers.count, 2);
  assert.equal(q.losers.maeR, 1.125);
  assert.equal(q.losers.beyond, 1);
});

test('mergeJournal keeps both sides and the newer copy of an edited trade', () => {
  const local = {
    trades: [{ id: 'a', pnl: 1, createdAt: '2026-12-01T10:00' }, { id: 'b', pnl: 2, createdAt: '2026-12-01T10:00', history: [{ at: '2026-12-03T09:00' }] }],
    settings: { accounts: [{ id: 'main', name: 'Main', cash: [{ id: 'c1', amount: 100 }] }], strategies: ['ORB'], playbook: { ORB: { rules: 'mine' } } },
    dayNotes: { '2026-12-01': 'Phone note' }, plans: {}, reviews: {}, prefs: {}, recaps: {},
  };
  const incoming = {
    trades: [{ id: 'a', pnl: 9, createdAt: '2026-12-01T10:00', history: [{ at: '2026-12-02T09:00' }] }, { id: 'b', pnl: 8, createdAt: '2026-12-01T10:00' }, { id: 'c', pnl: 3 }],
    settings: { accounts: [{ id: 'main', name: 'Main', cash: [{ id: 'c1', amount: 100 }, { id: 'c2', amount: 50 }] }, { id: 'apex', name: 'Apex' }], strategies: ['VWAP'], playbook: { ORB: { rules: 'theirs' }, VWAP: { rules: 'v' } } },
    dayNotes: { '2026-12-01': 'Laptop note', '2026-12-02': 'Only here' }, recaps: { '2026-12-02': { text: 'x' } },
  };
  const m = M.mergeJournal(local, incoming);
  assert.equal(m.added, 1);
  assert.equal(m.updated, 1);
  const by = Object.fromEntries(m.trades.map((t) => [t.id, t.pnl]));
  assert.deepEqual(by, { a: 9, b: 2, c: 3 });
  assert.deepEqual(m.settings.accounts.map((a) => a.id), ['main', 'apex']);
  assert.deepEqual(m.settings.accounts[0].cash.map((c) => c.id), ['c1', 'c2']);
  assert.deepEqual(m.settings.strategies, ['ORB', 'VWAP']);
  assert.equal(m.settings.playbook.ORB.rules, 'mine');
  assert.equal(m.dayNotes['2026-12-01'], 'Phone note\n\nLaptop note');
  assert.equal(m.dayNotes['2026-12-02'], 'Only here');
  assert.ok(m.recaps['2026-12-02']);
});
