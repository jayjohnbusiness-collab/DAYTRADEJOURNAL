const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../assets/js/metrics.js');

const T = (date, pnl, time = '10:00') => ({ id: `${date}-${time}-${pnl}`, date, time, pnl });
const RULES = { start: 50000, target: 3000, maxDD: 2500, ddMode: 'trailing', lockAt: 50100, consistency: 30, minDays: 3 };

test('trailing drawdown follows the high-water mark after each trade', () => {
  const s = M.propStatus([T('2026-11-02', 1000), T('2026-11-03', -500)], { ...RULES, lockAt: null });
  assert.equal(s.highWater, 51000);
  assert.equal(s.threshold, 48500);
  assert.equal(s.balance, 50500);
  assert.equal(s.cushion, 2000);
  assert.equal(s.status, 'ok');
});

test('trailing threshold stops at lockAt', () => {
  const s = M.propStatus([T('2026-11-02', 4000)], RULES);
  assert.equal(s.threshold, 50100);
  assert.equal(s.locked, true);
});

test('end-of-day trailing ignores the intraday peak', () => {
  const trades = [T('2026-11-02', 1500, '09:40'), T('2026-11-02', -1000, '10:30')];
  const eod = M.propStatus(trades, { ...RULES, ddMode: 'eod', lockAt: null });
  const tr = M.propStatus(trades, { ...RULES, lockAt: null });
  assert.equal(eod.threshold, 48000); // end-of-day balance 50,500 - 2,500
  assert.equal(tr.threshold, 49000); // peak 51,500 - 2,500
});

test('static drawdown never moves', () => {
  const s = M.propStatus([T('2026-11-02', 2000)], { ...RULES, ddMode: 'static' });
  assert.equal(s.threshold, 47500);
});

test('breach is detected and reported with its date', () => {
  const s = M.propStatus([T('2026-11-02', 800), T('2026-11-03', -3400)], { ...RULES, lockAt: null });
  assert.equal(s.breached, true);
  assert.equal(s.breachDate, '2026-11-03');
  assert.equal(s.status, 'breached');
});

test('consistency rule and profit needed to satisfy it', () => {
  const s = M.propStatus([T('2026-11-02', 2000), T('2026-11-03', 500), T('2026-11-04', 500)], RULES);
  assert.equal(s.profit, 3000);
  assert.equal(s.bestDay, 2000);
  assert.ok(Math.abs(s.consistencyPct - 66.67) < 0.01);
  assert.equal(s.consistencyOk, false);
  assert.equal(s.consistencyNeeds, 3666.67); // 2000 / 0.30 - 3000
  assert.equal(s.passed, false);
});

test('passes when target, days, consistency and drawdown all hold', () => {
  const trades = ['02', '03', '04', '05'].map((d) => T(`2026-11-${d}`, 800));
  const s = M.propStatus(trades, RULES);
  assert.equal(s.profit, 3200);
  assert.equal(s.tradingDays, 4);
  assert.equal(s.consistencyOk, true);
  assert.equal(s.passed, true);
  assert.equal(s.status, 'passed');
});

test('startDate excludes earlier trades; warning under 25% cushion', () => {
  const s = M.propStatus([T('2026-10-01', -5000), T('2026-11-02', -2000)], { ...RULES, startDate: '2026-11-01' });
  assert.equal(s.balance, 48000);
  assert.equal(s.cushion, 500);
  assert.equal(s.status, 'warning');
});

test('positionSize rounds down to whole units and infers direction', () => {
  const nq = M.positionSize({ risk: 500, entry: 21040, stop: 21030, multiplier: 20 });
  assert.deepEqual(nq, { units: 2, perUnit: 200, points: 10, actualRisk: 400, unused: 100, direction: 'LONG' });
  const stock = M.positionSize({ risk: 250, entry: 100, stop: 101.5 });
  assert.equal(stock.units, 166);
  assert.equal(stock.direction, 'SHORT');
  assert.equal(M.positionSize({ risk: 100, entry: 100, stop: 100 }), null);
  assert.equal(M.positionSize({ risk: 100, entry: 21000, stop: 20900, multiplier: 20 }).units, 0);
});
