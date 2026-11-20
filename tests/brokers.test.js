const test = require('node:test');
const assert = require('node:assert/strict');
const Csv = require('../assets/js/csv.js');

test('detects Tradovate performance exports (round trips, buy/sell columns)', () => {
  const csv = [
    'symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration',
    'NQZ5,-2,0,0.25,1,2,2,21000.25,21010.75,$420.00,11/18/2026 09:31:05,11/18/2026 09:40:05,9min 0sec',
    'MESZ5,-2,0,0.25,3,4,1,6005.00,6001.00,$(20.00),11/18/2026 10:20:00,11/18/2026 10:12:00,8min',
  ].join('\n');
  const r = Csv.importTrades(csv);
  assert.equal(r.format, 'tradovate');
  assert.equal(r.trades.length, 2);
  const [a, b] = r.trades;
  assert.equal(a.ticker, 'NQZ5');
  assert.equal(a.direction, 'LONG');
  assert.equal(a.multiplier, 20);
  assert.equal(a.entry, 21000.25);
  assert.equal(a.exit, 21010.75);
  assert.equal(a.pnl, 420);
  assert.equal(a.time, '09:31');
  assert.equal(a.holdMinutes, 9);
  // sold before bought = short
  assert.equal(b.direction, 'SHORT');
  assert.equal(b.entry, 6001);
  assert.equal(b.exit, 6005);
  assert.equal(b.pnl, -20);
  assert.equal(b.time, '10:12');
});

test('maps NinjaTrader trade performance exports', () => {
  const csv = [
    'Trade number,Instrument,Account,Strategy,Market pos.,Qty,Entry price,Exit price,Entry time,Exit time,Entry name,Exit name,Profit,Cum. net profit,Commission,MAE,MFE,ETD,Bars',
    '1,ES DEC26,Sim101,,Short,2,6010.25,6004.75,11/19/2026 9:45:10 AM,11/19/2026 10:02:30 AM,Entry,Exit,$541.76,$541.76,$8.24,0,0,0,3',
  ].join('\n');
  const r = Csv.importTrades(csv);
  assert.equal(r.format, 'ninjatrader');
  const t = r.trades[0];
  assert.equal(t.direction, 'SHORT');
  assert.equal(t.multiplier, 50);
  assert.equal(t.units, 2);
  assert.equal(t.fees, 8.24);
  assert.equal(t.pnl, 541.76);
  assert.equal(t.time, '09:45');
  assert.equal(t.holdMinutes, 17);
});

test('combines partial fills into round-trip trades (FIFO, per symbol)', () => {
  const csv = [
    'Symbol,Date/Time,Quantity,T. Price,Comm/Fee',
    'AAPL,"2026-11-18, 09:35:00",100,200.00,-1',
    'AAPL,"2026-11-18, 09:36:00",100,201.00,-1',
    'AAPL,"2026-11-18, 09:50:00",-150,203.00,-1',
    'AAPL,"2026-11-18, 09:55:00",-50,204.00,-1',
  ].join('\n');
  const r = Csv.importTrades(csv);
  assert.equal(r.format, 'fills');
  assert.equal(r.trades.length, 1);
  const t = r.trades[0];
  assert.equal(t.direction, 'LONG');
  assert.equal(t.units, 200);
  assert.equal(t.entry, 200.5);
  assert.equal(t.exit, 203.25);
  assert.equal(t.fees, 4);
  assert.equal(t.pnl, 546); // (203.25-200.5)*200 - 4
  assert.equal(t.time, '09:35');
  assert.equal(t.holdMinutes, 20);
});

test('fills that flip the position open a new trade in the other direction', () => {
  const csv = [
    'Exec Time,Side,Qty,Symbol,Price',
    '11/19/26 10:00:00,BUY,+2,/NQZ26,21000',
    '11/19/26 10:05:00,SELL,-3,/NQZ26,21010',
    '11/19/26 10:10:00,BUY,+1,/NQZ26,21004',
  ].join('\n');
  const r = Csv.importTrades(csv);
  assert.equal(r.format, 'fills');
  assert.equal(r.trades.length, 2);
  const [a, b] = r.trades;
  assert.equal(a.direction, 'LONG');
  assert.equal(a.units, 2);
  assert.equal(a.multiplier, 20);
  assert.equal(a.pnl, 400);
  assert.equal(b.direction, 'SHORT');
  assert.equal(b.units, 1);
  assert.equal(b.pnl, 120);
});

test('Webull-style order exports skip cancelled orders', () => {
  const csv = [
    'Name,Symbol,Side,Status,Filled,Total Qty,Price,Avg Price,Time-in-Force,Placed Time,Filled Time',
    'Tesla,TSLA,Sell,Filled,50,50,@MKT,305.10,DAY,11/18/2026 10:30:00 EST,11/18/2026 10:30:01 EST',
    'Tesla,TSLA,Buy,Cancelled,0,50,299.00,,DAY,11/18/2026 10:10:00 EST,',
    'Tesla,TSLA,Buy,Filled,50,50,@MKT,300.10,DAY,11/18/2026 10:00:00 EST,11/18/2026 10:00:02 EST',
  ].join('\n');
  const r = Csv.importTrades(csv);
  assert.equal(r.format, 'fills');
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].direction, 'LONG');
  assert.equal(r.trades[0].pnl, 250);
});

test('an explicit format overrides detection and open positions are reported', () => {
  const csv = 'Symbol,Time,Side,Qty,Price\nSPY,2026-11-18 09:31,BUY,100,590\n';
  const r = Csv.importTrades(csv, { format: 'fills' });
  assert.equal(r.trades.length, 0);
  assert.equal(r.open.length, 1);
  assert.equal(r.open[0].symbol, 'SPY');
});
