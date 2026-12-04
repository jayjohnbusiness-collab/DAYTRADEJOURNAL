/*
 * Zenith Journal — CSV import/export (pure, testable).
 */
(function (root, factory) {
  const api = factory(root.ZMetrics || (typeof require === 'function' ? require('./metrics.js') : null));
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ZCsv = api;
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  /** RFC4180-ish parser: handles quoted fields, escaped quotes, CRLF and commas inside quotes. */
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', inQuotes = false;
    const s = String(text).replace(/^﻿/, '');
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inQuotes) {
        if (c === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.some((f) => f.trim() !== '')) rows.push(row);
        row = [];
      } else field += c;
    }
    row.push(field);
    if (row.some((f) => f.trim() !== '')) rows.push(row);
    return rows.map((r) => r.map((f) => f.trim()));
  }

  const ALIASES = {
    date: ['date', 'trade date', 'open date', 'entry date', 'datetime', 'date/time', 'date time', 'opened', 'entry time'],
    time: ['time', 'entry time', 'open time'],
    exitTime: ['exit time', 'close time', 'closed', 'exit date'],
    ticker: ['ticker', 'symbol', 'instrument', 'contract', 'asset'],
    direction: ['direction', 'side', 'dir', 'type', 'action', 'long/short', 'market pos.', 'position'],
    setup: ['setup', 'strategy', 'pattern', 'playbook'],
    entry: ['entry', 'entry price', 'open price', 'avg entry', 'buy price', 'price in'],
    exit: ['exit', 'exit price', 'close price', 'avg exit', 'sell price', 'price out'],
    units: ['units', 'qty', 'quantity', 'size', 'shares', 'contracts', 'position size'],
    multiplier: ['multiplier', 'point value', '$/pt', 'tick multiplier'],
    fees: ['fees', 'commission', 'commissions', 'fee', 'comm'],
    pnl: ['pnl', 'p&l', 'net p&l', 'net pnl', 'profit', 'realized p&l', 'net p&l ($)', 'net', 'gain/loss'],
    rMultiple: ['r', 'r-multiple', 'r multiple', 'rmultiple', 'r:r'],
    stop: ['stop', 'stop loss', 'stop price', 'sl'],
    holdMinutes: ['hold', 'hold minutes', 'duration', 'duration (min)', 'hold time'],
    emotion: ['emotion', 'mindset', 'mood'],
    notes: ['notes', 'note', 'comment', 'comments', 'journal'],
    mistakes: ['mistakes', 'tags', 'mistake'],
  };

  // Column order used by the original Zenith CSV import (no header mapping).
  const POSITIONAL = ['date', 'ticker', 'direction', 'setup', 'entry', 'exit', 'units', 'pnl', 'rMultiple'];

  function mapHeader(header) {
    const map = {};
    header.forEach((h, idx) => {
      const k = h.toLowerCase().replace(/\s+/g, ' ').trim();
      for (const [field, names] of Object.entries(ALIASES)) {
        if (names.includes(k) && map[field] === undefined) map[field] = idx;
      }
    });
    return map;
  }

  function normalizeDate(raw) {
    if (!raw) return null;
    const s = raw.trim();
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
    if (m) return { date: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, time: m[4] ? `${m[4].padStart(2, '0')}:${m[5]}` : null };
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?)?/);
    if (m) {
      let y = m[3].length === 2 ? `20${m[3]}` : m[3];
      let time = null;
      if (m[4]) {
        let h = parseInt(m[4], 10);
        if (m[6]) { const pm = /p/i.test(m[6]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
        time = `${String(h).padStart(2, '0')}:${m[5]}`;
      }
      return { date: `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`, time };
    }
    const d = new Date(s);
    if (!isNaN(d)) return { date: M.toDateStr(d), time: M.toTimeStr(d) };
    return null;
  }

  function normalizeTime(raw) {
    if (!raw) return null;
    const m = raw.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    if (m[3]) { const pm = /p/i.test(m[3]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    return `${String(h).padStart(2, '0')}:${m[2]}`;
  }

  function normalizeDirection(raw) {
    const s = String(raw || '').trim().toUpperCase();
    if (['SHORT', 'S', 'SELL', 'SELL SHORT', 'SS', 'SHRT'].includes(s)) return 'SHORT';
    return 'LONG';
  }

  const money = (v) => {
    if (v === undefined || v === null || v === '') return NaN;
    let s = String(v).trim();
    const neg = /^-?\$?\(.*\)$/.test(s);
    s = s.replace(/[()$,\s]/g, '');
    const n = parseFloat(s);
    return Number.isFinite(n) ? (neg ? -Math.abs(n) : n) : NaN;
  };

  /** Parse a broker timestamp into a local Date. Handles US and ISO dates, AM/PM, seconds, IBKR "YYYY-MM-DD, HH:MM:SS",
   *  "YYYYMMDD;HHMMSS" and trailing time-zone labels such as "EST". */
  function parseDateTime(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    let m = s.match(/^(\d{4})(\d{2})(\d{2})[;\s]+(\d{2}):?(\d{2}):?(\d{2})?/);
    let y, mo, d, h = 0, mi = 0, se = 0, ap = null;
    if (m) { [, y, mo, d, h, mi, se] = m; }
    else if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AaPp][Mm])?)?/))) { [, y, mo, d, h, mi, se, ap] = m; }
    else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?/))) { [, mo, d, y, h, mi, se, ap] = m; if (y.length === 2) y = `20${y}`; }
    else { const dt = new Date(s); return isNaN(dt) ? null : dt; }
    h = parseInt(h || 0, 10);
    if (ap) { const pm = /p/i.test(ap); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    const dt = new Date(+y, +mo - 1, +d, h, +(mi || 0), +(se || 0));
    return isNaN(dt) ? null : dt;
  }

  const normKey = (h) => String(h || '').toLowerCase().replace(/\s+/g, ' ').trim();

  /** First column whose header matches the earliest name in `names` (order = preference). */
  function pickCol(header, names) {
    const keys = header.map(normKey);
    for (const n of names) { const i = keys.indexOf(n); if (i >= 0) return i; }
    return -1;
  }

  const FILL_COLS = {
    symbol: ['symbol', 'instrument', 'contract', 'ticker', 'underlying'],
    time: ['filled time', 'fill time', 'closing time', 'placing time', 'exec time', 'execution time', 'date/time', 'trade time', 'timestamp', 'datetime', 'time', 'date'],
    side: ['side', 'action', 'buy/sell', 'b/s'],
    qty: ['filled', 'fill qty', 'quantity', 'qty', 'shares', 'size'],
    price: ['avg price', 'fill price', 't. price', 'trade price', 'exec price', 'price', 'net price'],
    fees: ['comm/fee', 'commission', 'commissions', 'fees', 'fee'],
    status: ['status'],
  };

  /** Find the header row (statements often start with a few lines of account text). */
  function findHeader(rows) {
    let best = 0, bestScore = -1;
    rows.slice(0, 40).forEach((r, i) => {
      const keys = r.map(normKey);
      const all = Object.values(ALIASES).flat().concat(Object.values(FILL_COLS).flat(), ['buyprice', 'sellprice', 'market pos.']);
      const score = keys.filter((k) => all.includes(k)).length;
      if (score > bestScore) { best = i; bestScore = score; }
    });
    return bestScore >= 2 ? best : 0;
  }

  function detectFormat(header) {
    const keys = header.map(normKey);
    const has = (k) => keys.includes(k);
    if (has('fill price') && (has('closing time') || has('placing time'))) return 'tradingview';
    if (has('buyprice') && has('sellprice')) return 'tradovate';
    if (has('market pos.') && has('entry price')) return 'ninjatrader';
    const map = mapHeader(header);
    if (map.entry !== undefined && map.exit !== undefined) return 'generic';
    if (pickCol(header, FILL_COLS.symbol) >= 0 && pickCol(header, FILL_COLS.qty) >= 0 && pickCol(header, FILL_COLS.price) >= 0) return 'fills';
    return 'generic';
  }

  function pointValue(symbol, fallback = 1) {
    const root = futuresRoot(symbol);
    return root ? FUTURES_POINT_VALUE[root] : fallback;
  }

  function baseTrade(fields, opts, i) {
    const { direction, entry, exit, units, multiplier, fees } = fields;
    const pnl = Number.isFinite(fields.pnl) ? M.round2(fields.pnl) : M.netPnl({ direction, entry, exit, units, multiplier, fees });
    return {
      id: `${opts.idPrefix}-${opts.stamp}-${i}`,
      date: fields.date,
      time: fields.time || '09:30',
      ticker: fields.ticker,
      direction,
      assetClass: multiplier > 1 ? 'FUTURES' : 'STOCK',
      entry, exit, units, multiplier, fees,
      pnl,
      rMultiple: null, riskMode: null, riskValue: null, riskDollars: null,
      holdMinutes: Number.isFinite(fields.holdMinutes) ? fields.holdMinutes : null,
      setup: opts.defaultSetup,
      emotion: 'Calm',
      mistakes: [],
      notes: '',
      screenshot: null,
    };
  }

  const minutesBetween = (a, b) => (a && b ? Math.round(Math.abs(b - a) / 60000) : null);

  function importTradovate(header, rows, opts) {
    const c = (n) => pickCol(header, [n]);
    const iSym = c('symbol'), iQty = c('qty'), iBuy = c('buyprice'), iSell = c('sellprice'), iPnl = c('pnl'), iBT = c('boughttimestamp'), iST = c('soldtimestamp');
    const trades = [], errors = [];
    let skipped = 0;
    rows.forEach((r, i) => {
      const ticker = cleanSymbol(r[iSym]);
      const qty = Math.abs(money(r[iQty])), buy = money(r[iBuy]), sell = money(r[iSell]);
      const bt = parseDateTime(r[iBT]), st = parseDateTime(r[iST]);
      if (!ticker || !(qty > 0) || !Number.isFinite(buy) || !Number.isFinite(sell)) { skipped++; errors.push(`Row ${i + 2}: incomplete Tradovate row.`); return; }
      const long = !(bt && st) || bt <= st;
      const open = long ? bt : st;
      const pnl = money(r[iPnl]);
      let mult = pointValue(ticker, NaN);
      if (!Number.isFinite(mult)) mult = Number.isFinite(pnl) && sell !== buy ? Math.abs(pnl / ((sell - buy) * qty)) : 1;
      trades.push(baseTrade({
        ticker, direction: long ? 'LONG' : 'SHORT', entry: long ? buy : sell, exit: long ? sell : buy, units: qty, multiplier: M.round2(mult) || 1, fees: 0,
        pnl, date: open ? M.toDateStr(open) : M.toDateStr(new Date()), time: open ? M.toTimeStr(open) : null, holdMinutes: minutesBetween(bt, st),
      }, opts, i));
    });
    return { trades, skipped, errors };
  }

  /**
   * Execution-by-execution exports (Thinkorswim, IBKR, Webull, most brokers' "fills"):
   * rebuild round trips per symbol, combining partial fills and splitting flips.
   * opts.perExit (TradingView): every order that reduces a position is its own trade, priced against
   * the position's average entry, which is how TradingView books realized P&L in Balance History.
   */
  function importFills(header, rows, opts) {
    const col = Object.fromEntries(Object.entries(FILL_COLS).map(([k, names]) => [k, pickCol(header, names)]));
    const fills = [], errors = [];
    let skipped = 0;
    rows.forEach((r, i) => {
      const status = col.status >= 0 ? String(r[col.status] || '') : '';
      if (status && !/fill|exec|complete/i.test(status)) { skipped++; return; }
      const symbol = cleanSymbol(r[col.symbol]);
      let qty = money(r[col.qty]);
      const price = money(r[col.price]);
      const when = parseDateTime(r[col.time]);
      // An order with no fill price never filled (cancelled, rejected or still working): skip it quietly.
      if (symbol && String(r[col.price] || '').trim() === '') { skipped++; return; }
      if (!symbol || !Number.isFinite(qty) || qty === 0 || !Number.isFinite(price)) { skipped++; if (symbol) errors.push(`Row ${i + 2}: missing quantity or price.`); return; }
      if (col.side >= 0) {
        const side = String(r[col.side] || '').trim().toUpperCase();
        const sell = /^(S|SELL|SLD|SOLD|SHORT|SELL SHORT|SELL TO OPEN|SELL TO CLOSE|SS)\b/.test(side);
        qty = (sell ? -1 : 1) * Math.abs(qty);
      }
      fills.push({ symbol, qty, price, fee: Math.abs(money(col.fees >= 0 ? r[col.fees] : '')) || 0, when, order: i });
    });
    fills.sort((a, b) => ((a.when ? a.when.getTime() : 0) - (b.when ? b.when.getTime() : 0)) || a.order - b.order);

    const pos = new Map();
    const trades = [];
    const close = (symbol, p, when) => {
      const mult = pointValue(symbol, 1);
      trades.push(baseTrade({
        ticker: symbol, direction: p.dir > 0 ? 'LONG' : 'SHORT',
        entry: M.round2(p.entryCost / p.entryQty * 10000) / 10000, exit: M.round2(p.exitCost / p.exitQty * 10000) / 10000,
        units: p.entryQty, multiplier: mult, fees: M.round2(p.fees),
        pnl: M.round2((p.dir > 0 ? p.exitCost / p.exitQty - p.entryCost / p.entryQty : p.entryCost / p.entryQty - p.exitCost / p.exitQty) * p.entryQty * mult - p.fees),
        date: p.first ? M.toDateStr(p.first) : M.toDateStr(new Date()), time: p.first ? M.toTimeStr(p.first) : null, holdMinutes: minutesBetween(p.first, when),
      }, opts, trades.length));
    };
    for (const f of fills) {
      let p = pos.get(f.symbol);
      let remaining = f.qty;
      const feePerUnit = f.fee / Math.abs(f.qty);
      // One order can close a position and open the opposite one (Sell 6 while long 3 = close 3, short 3).
      // Each part becomes its own trade, with the order's fee shared by quantity.
      while (remaining !== 0) {
        if (!p || p.qty === 0) {
          p = { qty: 0, dir: Math.sign(remaining), entryQty: 0, entryCost: 0, exitQty: 0, exitCost: 0, fees: 0, first: f.when };
          pos.set(f.symbol, p);
        }
        if (Math.sign(remaining) === p.dir) {
          p.fees += feePerUnit * Math.abs(remaining);
          p.entryQty += Math.abs(remaining); p.entryCost += Math.abs(remaining) * f.price; p.qty += remaining; remaining = 0;
        } else {
          const amt = Math.min(Math.abs(remaining), Math.abs(p.qty));
          if (opts.perExit) {
            const open = Math.abs(p.qty), avg = p.entryCost / p.entryQty;
            const entryFees = p.fees * (amt / open);
            const part = { dir: p.dir, entryQty: amt, entryCost: avg * amt, exitQty: amt, exitCost: amt * f.price, fees: entryFees + feePerUnit * amt, first: p.first };
            p.fees -= entryFees; p.entryQty -= amt; p.entryCost -= avg * amt;
            p.qty += Math.sign(remaining) * amt;
            remaining -= Math.sign(remaining) * amt;
            close(f.symbol, part, f.when);
            if (Math.abs(p.qty) < 1e-9) p.qty = 0;
            continue;
          }
          p.fees += feePerUnit * amt;
          p.exitQty += amt; p.exitCost += amt * f.price;
          p.qty += Math.sign(remaining) * amt;
          remaining -= Math.sign(remaining) * amt;
          if (Math.abs(p.qty) < 1e-9) { p.qty = 0; close(f.symbol, p, f.when); }
        }
      }
    }
    const open = [...pos].filter(([, p]) => p.qty !== 0).map(([symbol, p]) => ({ symbol, qty: p.qty }));
    return { trades, skipped, errors, open };
  }

  /**
   * Convert CSV text into trade objects.
   * options.format: 'auto' | 'generic' | 'tradovate' | 'ninjatrader' | 'fills'
   * Returns { trades, skipped, errors[], format, open[] } — `open` lists positions left open in fill-based files.
   */
  function importTrades(text, { defaultSetup = 'CSV Import', idPrefix = 'csv', format = 'auto' } = {}) {
    const all = parseCSV(text);
    if (!all.length) return { trades: [], skipped: 0, errors: ['File is empty.'], format: 'generic', open: [] };
    const h = findHeader(all);
    const header = all[h];
    const rows = all.slice(h + 1);
    const fmt = format && format !== 'auto' ? format : detectFormat(header);
    const opts = { defaultSetup, idPrefix, stamp: Date.now() };
    if (fmt === 'tradovate') return { ...importTradovate(header, rows, opts), format: fmt, open: [] };
    if (fmt === 'fills' || fmt === 'tradingview') return { ...importFills(header, rows, { ...opts, perExit: fmt === 'tradingview' }), format: fmt };
    return { ...importRoundTrips(all.slice(h), opts), format: fmt === 'ninjatrader' ? fmt : 'generic', open: [] };
  }

  /** One row per completed trade (Zenith export, NinjaTrader, most journals and spreadsheets). */
  function importRoundTrips(rows, { defaultSetup, idPrefix, stamp }) {
    let map = mapHeader(rows[0]);
    let dataRows = rows.slice(1);
    const hasHeader = map.ticker !== undefined || map.entry !== undefined || map.pnl !== undefined;
    if (!hasHeader) {
      map = {};
      POSITIONAL.forEach((f, i) => (map[f] = i));
      // First row might still be a header in an unknown language; skip it if it has no numbers.
      dataRows = rows[0].some((c) => Number.isFinite(money(c))) ? rows : rows.slice(1);
    }

    const get = (row, f) => (map[f] !== undefined ? row[map[f]] : undefined);
    const trades = [], errors = [];
    let skipped = 0;
    const now = new Date();

    dataRows.forEach((row, i) => {
      const ticker = cleanSymbol(get(row, 'ticker'));
      const entry = money(get(row, 'entry'));
      const exit = money(get(row, 'exit'));
      let pnl = money(get(row, 'pnl'));
      if (!ticker || (!Number.isFinite(pnl) && !(Number.isFinite(entry) && Number.isFinite(exit)))) {
        skipped++;
        errors.push(`Row ${i + 2}: missing ticker or price/P&L data.`);
        return;
      }
      const dt = normalizeDate(get(row, 'date')) || { date: M.toDateStr(now), time: null };
      const time = normalizeTime(get(row, 'time')) || dt.time || '09:30';
      const units = Math.abs(money(get(row, 'units'))) || 1;
      const multiplier = Math.abs(money(get(row, 'multiplier'))) || pointValue(ticker, 1);
      const fees = Math.abs(money(get(row, 'fees'))) || 0;
      const direction = normalizeDirection(get(row, 'direction'));
      const base = { direction, entry: Number.isFinite(entry) ? entry : 0, exit: Number.isFinite(exit) ? exit : 0, units, multiplier, fees };
      if (!Number.isFinite(pnl)) pnl = M.netPnl(base);

      let rMultiple = money(get(row, 'rMultiple'));
      let riskDollars = null;
      const stop = money(get(row, 'stop'));
      if (Number.isFinite(stop) && Number.isFinite(entry)) {
        const risk = M.computeRisk('price', stop, base);
        if (risk) { riskDollars = risk.dollarRisk; if (!Number.isFinite(rMultiple)) rMultiple = M.computeR(pnl, risk); }
      }
      let hold = money(get(row, 'holdMinutes'));
      if (!Number.isFinite(hold) && map.exitTime !== undefined) {
        const a = parseDateTime(get(row, map.date !== undefined ? 'date' : 'time')), b = parseDateTime(get(row, 'exitTime'));
        const mins = minutesBetween(a, b);
        if (mins !== null) hold = mins;
      }
      const mistakesRaw = get(row, 'mistakes');

      trades.push({
        id: `${idPrefix}-${stamp || now.getTime()}-${i}`,
        date: dt.date,
        time,
        ticker,
        direction,
        assetClass: multiplier > 1 ? 'FUTURES' : 'STOCK',
        ...base,
        pnl: M.round2(pnl),
        rMultiple: Number.isFinite(rMultiple) ? rMultiple : null,
        riskMode: Number.isFinite(stop) ? 'price' : null,
        riskValue: Number.isFinite(stop) ? stop : null,
        riskDollars,
        holdMinutes: Number.isFinite(hold) ? hold : null,
        setup: get(row, 'setup') || defaultSetup,
        emotion: get(row, 'emotion') || 'Calm',
        mistakes: mistakesRaw ? mistakesRaw.split(/[;|]/).map((s) => s.trim()).filter(Boolean) : [],
        notes: get(row, 'notes') || '',
        screenshot: null,
      });
    });
    return { trades, skipped, errors };
  }

  const EXPORT_COLUMNS = [
    ['Date', (t) => t.date], ['Time', (t) => t.time], ['Ticker', (t) => t.ticker], ['Direction', (t) => t.direction],
    ['Asset Class', (t) => t.assetClass], ['Setup', (t) => t.setup], ['Entry', (t) => t.entry], ['Exit', (t) => t.exit],
    ['Units', (t) => t.units], ['Multiplier', (t) => t.multiplier], ['Fees', (t) => t.fees], ['Net P&L', (t) => t.pnl],
    ['R Multiple', (t) => (t.rMultiple ?? '')], ['Risk $', (t) => (t.riskDollars ?? '')], ['Hold Minutes', (t) => (t.holdMinutes ?? '')],
    ['Emotion', (t) => t.emotion], ['Mistakes', (t) => (t.mistakes || []).join('; ')], ['Notes', (t) => t.notes || ''],
  ];

  function escapeField(v) {
    let s = v === null || v === undefined ? '' : String(v);
    // Neutralise spreadsheet formula injection.
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportTrades(trades) {
    const lines = [EXPORT_COLUMNS.map((c) => c[0]).join(',')];
    for (const t of M.sortChronological(trades)) lines.push(EXPORT_COLUMNS.map((c) => escapeField(c[1](t))).join(','));
    return lines.join('\r\n');
  }

  /** Dollar value of one full point for common CME/COMEX/NYMEX contracts. */
  const FUTURES_POINT_VALUE = {
    NQ: 20, MNQ: 2, ES: 50, MES: 5, YM: 5, MYM: 0.5, RTY: 50, M2K: 5,
    CL: 1000, MCL: 100, QM: 500, NG: 10000, GC: 100, MGC: 10, SI: 5000, SIL: 1000, HG: 25000,
    ZB: 1000, ZN: 1000, ZF: 1000, ZT: 2000, '6E': 125000, '6J': 12500000, '6B': 62500, BTC: 5, MBT: 0.1, ETH: 50, MET: 0.1,
  };
  const MONTH_CODES = 'FGHJKMNQUVXZ';

  /** Drop a TradingView-style exchange prefix: 'CME_MINI:ES1!' -> 'ES1!', 'NASDAQ:AAPL' -> 'AAPL'. */
  const stripExchange = (s) => { const i = s.lastIndexOf(':'); return i > 0 && i < s.length - 1 ? s.slice(i + 1) : s; };

  /**
   * Contract root for a futures symbol, or null when it isn't a known future.
   * 'NQZ5', '/NQZ25', 'MNQ DEC25', 'ES 03-26', TradingView 'CME_MINI:ES1!' (continuous),
   * 'CME_MINI:MES2!' (next contract) and 'CME_MINI:ESH2026' -> 'NQ' / 'MNQ' / 'ES' / 'MES'.
   */
  function futuresRoot(symbol) {
    const raw = String(symbol || '').toUpperCase().replace(/^\//, '').trim();
    for (const s of [stripExchange(raw), raw]) {
      if (FUTURES_POINT_VALUE[s]) return s;
      const first = s.split(/[\s.:]/)[0];
      if (FUTURES_POINT_VALUE[first]) return first;
      const cont = first.match(/^([A-Z0-9]{1,4}?)\d{1,2}!$/);
      if (cont && FUTURES_POINT_VALUE[cont[1]]) return cont[1];
      const m = first.match(/^([A-Z0-9]{1,4}?)([FGHJKMNQUVXZ])(\d{1,4})$/);
      if (m && FUTURES_POINT_VALUE[m[1]] && MONTH_CODES.includes(m[2])) return m[1];
    }
    return null;
  }

  /**
   * The ticker to store for an imported symbol. TradingView continuous futures become their root
   * ('CME_MINI:ES1!' -> 'ES') and exchange prefixes are dropped ('NASDAQ:AAPL' -> 'AAPL').
   */
  function cleanSymbol(symbol) {
    const s = String(symbol || '').trim().toUpperCase().replace(/^\//, '');
    if (!s) return '';
    const bare = stripExchange(s);
    if (/\d{1,2}!$/.test(bare)) return futuresRoot(bare) || bare.replace(/\d{1,2}!$/, '');
    return bare;
  }

  const FORMATS = [
    { id: 'auto', label: 'Detect automatically' },
    { id: 'tradovate', label: 'Tradovate (Performance report)' },
    { id: 'tradingview', label: 'TradingView (Order history, incl. Paper Trading)' },
    { id: 'ninjatrader', label: 'NinjaTrader (Trades export)' },
    { id: 'fills', label: 'Thinkorswim (Account trade history)' },
    { id: 'fills', label: 'Interactive Brokers (Trades / Flex query)' },
    { id: 'fills', label: 'Webull (Orders export)' },
    { id: 'fills', label: 'Other broker: one row per fill' },
    { id: 'generic', label: 'Other: one row per trade' },
  ];
  const FORMAT_NAMES = { tradovate: 'Tradovate', tradingview: 'TradingView', ninjatrader: 'NinjaTrader', fills: 'fill-by-fill', generic: 'one row per trade' };

  return { parseCSV, importTrades, exportTrades, normalizeDate, normalizeDirection, parseDateTime, FUTURES_POINT_VALUE, futuresRoot, cleanSymbol, FORMATS, FORMAT_NAMES };
});
