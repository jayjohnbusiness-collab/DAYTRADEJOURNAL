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

const TV_HEADER = 'Symbol,Side,Type,Quantity,Limit price,Stop price,Fill price,Commission,Placing time,Closing time,Order ID,Level ID,Leverage,Margin';

test('TradingView order history: continuous futures use their contract point value', () => {
  const csv = [
    TV_HEADER,
    'CME_MINI:ES1!,Sell,Market,3,,,6886.75,,2026-01-21 09:12:25,2026-01-21 09:12:25,1,,,',
    'CME_MINI:ES1!,Buy,Market,3,,,6846.5,,2026-01-21 09:12:26,2026-01-21 09:12:26,2,,,',
    'CME_MINI:MES1!,Sell,Limit,4,6663.25,,6663.25,,2026-03-13 10:40:02,2026-03-13 10:41:10,3,,,',
    'CME_MINI:MES1!,Buy,Market,4,,,6639.75,,2026-03-13 10:49:44,2026-03-13 10:49:44,4,,,',
    'CME_MINI:MES1!,Buy,Limit,1,6500,,,,2026-03-13 11:00:00,2026-03-13 11:30:00,5,,,',
  ].join('\n');
  const r = Csv.importTrades(csv);
  assert.equal(r.format, 'tradingview');
  assert.equal(r.trades.length, 2);
  assert.equal(r.skipped, 1, 'the unfilled limit order is skipped');
  assert.deepEqual(r.errors, []);
  const [es, mes] = r.trades;
  assert.equal(es.ticker, 'ES');
  assert.equal(es.direction, 'SHORT');
  assert.equal(es.multiplier, 50);
  assert.equal(es.assetClass, 'FUTURES');
  assert.equal(es.date, '2026-01-21');
  assert.equal(es.time, '09:12');
  assert.equal(es.pnl, 6037.5);
  assert.equal(mes.ticker, 'MES');
  assert.equal(mes.multiplier, 5);
  assert.equal(mes.date, '2026-03-13');
  assert.equal(mes.time, '10:41', 'the fill (closing) time is used, not the placing time');
  assert.equal(mes.holdMinutes, 9);
  assert.equal(mes.pnl, 470);
});

test('TradingView: an order that reverses a position closes one trade and opens another', () => {
  const csv = [
    TV_HEADER,
    'CME_MINI:ES1!,Buy,Market,3,,,6794,,2026-02-05 17:40:00,2026-02-05 17:40:00,1,,,',
    'CME_MINI:ES1!,Sell,Market,6,,,6793,,2026-02-05 17:45:39,2026-02-05 17:45:39,2,,,',
    'CME_MINI:ES1!,Buy,Market,3,,,6790,,2026-02-05 17:50:00,2026-02-05 17:50:00,3,,,',
  ].join('\n');
  const r = Csv.importTrades(csv);
  assert.equal(r.trades.length, 2);
  const [long, short] = r.trades;
  assert.deepEqual([long.direction, long.entry, long.exit, long.units, long.pnl], ['LONG', 6794, 6793, 3, -150]);
  assert.deepEqual([short.direction, short.entry, short.exit, short.units, short.pnl, short.time], ['SHORT', 6793, 6790, 3, 450, '17:45']);
  assert.deepEqual(r.open, []);
});

test('TradingView: each closing order is its own trade, priced against the average entry', () => {
  const csv = [
    TV_HEADER,
    'CME_MINI:ES1!,Sell,Market,1,,,7003,,2026-01-28 15:50:21,2026-01-28 15:50:21,1,,,',
    'CME_MINI:ES1!,Sell,Market,2,,,7003,,2026-01-28 15:50:21,2026-01-28 15:50:21,2,,,',
    'CME_MINI:ES1!,Buy,Market,1,,,7007.5,,2026-01-28 15:50:22,2026-01-28 15:50:22,3,,,',
    'CME_MINI:ES1!,Buy,Market,2,,,7007.5,,2026-01-28 15:50:22,2026-01-28 15:50:22,4,,,',
  ].join('\n');
  const r = Csv.importTrades(csv);
  assert.deepEqual(r.trades.map((t) => [t.units, t.pnl]), [[1, -225], [2, -450]]);
});

test('TradingView symbols: exchange prefixes, continuous and dated contracts', () => {
  const cases = {
    'CME_MINI:ES1!': ['ES', 'ES'], 'CME_MINI:MES1!': ['MES', 'MES'], 'CME_MINI:MES2!': ['MES', 'MES'],
    'CME_MINI:NQ1!': ['NQ', 'NQ'], 'COMEX:GC1!': ['GC', 'GC'], 'CME_MINI:ESH2026': ['ESH2026', 'ES'],
    'NASDAQ:AAPL': ['AAPL', null], NQZ5: ['NQZ5', 'NQ'], AAPL: ['AAPL', null],
  };
  for (const [sym, [clean, root]] of Object.entries(cases)) {
    assert.equal(Csv.cleanSymbol(sym), clean, sym);
    assert.equal(Csv.futuresRoot(sym), root, sym);
  }
});
