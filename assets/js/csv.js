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
    date: ['date', 'trade date', 'open date', 'entry date', 'datetime', 'date/time', 'date time', 'opened'],
    time: ['time', 'entry time', 'open time'],
    ticker: ['ticker', 'symbol', 'instrument', 'contract', 'asset'],
    direction: ['direction', 'side', 'dir', 'type', 'action', 'long/short'],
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
    const neg = /^\(.*\)$/.test(s);
    s = s.replace(/[()$,\s]/g, '');
    const n = parseFloat(s);
    return Number.isFinite(n) ? (neg ? -Math.abs(n) : n) : NaN;
  };

  /**
   * Convert CSV text into trade objects.
   * Returns { trades, skipped, errors[] }.
   */
  function importTrades(text, { defaultSetup = 'CSV Import', idPrefix = 'csv' } = {}) {
    const rows = parseCSV(text);
    if (!rows.length) return { trades: [], skipped: 0, errors: ['File is empty.'] };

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
      const ticker = (get(row, 'ticker') || '').toUpperCase();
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
      const multiplier = Math.abs(money(get(row, 'multiplier'))) || 1;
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
      const hold = money(get(row, 'holdMinutes'));
      const mistakesRaw = get(row, 'mistakes');

      trades.push({
        id: `${idPrefix}-${now.getTime()}-${i}`,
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

  /** 'NQZ5', '/NQZ25', 'MNQ DEC25', 'ES 03-26' -> 'NQ' / 'MNQ' / 'ES'; null when not a known future. */
  function futuresRoot(symbol) {
    const s = String(symbol || '').toUpperCase().replace(/^\//, '').trim();
    if (FUTURES_POINT_VALUE[s]) return s;
    const first = s.split(/[\s.:]/)[0];
    if (FUTURES_POINT_VALUE[first]) return first;
    const m = first.match(/^([A-Z0-9]{1,4}?)([FGHJKMNQUVXZ])(\d{1,2})$/);
    if (m && FUTURES_POINT_VALUE[m[1]] && MONTH_CODES.includes(m[2])) return m[1];
    return null;
  }

  return { parseCSV, importTrades, exportTrades, normalizeDate, normalizeDirection, FUTURES_POINT_VALUE, futuresRoot };
});
