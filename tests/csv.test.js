const test = require('node:test');
const assert = require('node:assert/strict');
const Csv = require('../assets/js/csv.js');

test('parseCSV handles quotes, commas and CRLF', () => {
  const rows = Csv.parseCSV('a,b,c\r\n"x, y","he said ""hi""",3\r\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['x, y', 'he said "hi"', '3']]);
});

test('importTrades maps broker-style headers and computes P&L', () => {
  const csv = 'Date,Time,Symbol,Side,Entry Price,Exit Price,Qty,Commission,Stop\n11/03/2026,9:45 AM,nvda,Buy,100,102,100,2,99\n';
  const { trades, skipped } = Csv.importTrades(csv);
  assert.equal(skipped, 0);
  assert.equal(trades.length, 1);
  const t = trades[0];
  assert.equal(t.date, '2026-11-03');
  assert.equal(t.time, '09:45');
  assert.equal(t.ticker, 'NVDA');
  assert.equal(t.direction, 'LONG');
  assert.equal(t.pnl, 198);
  assert.equal(t.riskDollars, 100);
  assert.equal(t.rMultiple, 1.98);
});

test('importTrades supports the original positional format', () => {
  const csv = '2026-10-30 10:14,NVDA,LONG,Key Level Breakout,870,882.5,200,2500,2.8\n2026-10-30 09:42,TSLA,SHORT,VWAP Reversal,175.2,177.1,400,-760,-1';
  const { trades } = Csv.importTrades(csv);
  assert.equal(trades.length, 2);
  assert.equal(trades[0].time, '10:14');
  assert.equal(trades[1].pnl, -760);
  assert.equal(trades[1].direction, 'SHORT');
});

test('importTrades skips invalid rows and parses accounting negatives', () => {
  const csv = 'Symbol,P&L\nAAPL,(120.50)\n,50\n';
  const { trades, skipped } = Csv.importTrades(csv);
  assert.equal(trades.length, 1);
  assert.equal(trades[0].pnl, -120.5);
  assert.equal(skipped, 1);
});

test('export then import round-trips the key fields', () => {
  const src = [{ id: 'a', date: '2026-11-04', time: '10:05', ticker: 'ES', direction: 'SHORT', assetClass: 'FUTURES', setup: 'ORB, fade', entry: 6000, exit: 5990, units: 2, multiplier: 50, fees: 8.24, pnl: 991.76, rMultiple: 2, riskDollars: 500, holdMinutes: 12, emotion: 'Focused', mistakes: ['Early exit'], notes: '=cmd "quoted"' }];
  const text = Csv.exportTrades(src);
  assert.ok(text.includes("'=cmd"), 'formula injection neutralised');
  const { trades } = Csv.importTrades(text);
  const t = trades[0];
  assert.equal(t.ticker, 'ES');
  assert.equal(t.direction, 'SHORT');
  assert.equal(t.setup, 'ORB, fade');
  assert.equal(t.pnl, 991.76);
  assert.equal(t.multiplier, 50);
  assert.deepEqual(t.mistakes, ['Early exit']);
});
