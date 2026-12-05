/*
 * Zenith Journal — persistence layer (localStorage).
 * Everything lives in the browser; nothing is sent to a server.
 */
(function (root) {
  'use strict';
  const M = root.ZMetrics;

  const KEYS = {
    trades: 'zenith_trades_v1',
    settings: 'zenith_settings_v1',
    dayNotes: 'zenith_daynotes_v1',
    theme: 'zenith_theme',
    strategiesLegacy: 'zenith_strategies',
    plans: 'zenith_plans_v1',
    reviews: 'zenith_reviews_v1',
    prefs: 'zenith_prefs_v1',
    recaps: 'zenith_recaps_v1',
  };

  const DEFAULT_STRATEGIES = ['VWAP Reversal', 'Key Level Breakout', 'ORB (Opening Range)', 'ABCD Pattern', 'Flag Pullback'];
  const DEFAULT_MISTAKES = ['Chased entry', 'Moved stop', 'Oversized', 'Early exit', 'No setup', 'Revenge trade', 'Ignored plan'];

  const DEFAULT_SETTINGS = {
    accountName: 'Main Trading Acct',
    accountId: '#8492-APEX',
    startingBalance: 50000,
    dailyLossLimit: 1500,
    defaultFees: 0,
    defaultMultiplier: 20,
    autoOpenDeck: true,
    lastDeckShown: null,
    strategies: DEFAULT_STRATEGIES,
    mistakeTags: DEFAULT_MISTAKES,
    seeded: false,
    riskPerTrade: 250,
    riskUnit: 'dollars',
    prop: { on: false, target: 3000, maxDD: 2500, ddMode: 'trailing', lockAt: null, consistency: 0, minDays: 0, startDate: '' },
    breakeven: 'exclude', // how $0 trades count in win rate: 'exclude', 'win' or 'loss'
    goals: { pnl: 0, maxRed: 0 }, // monthly goals for the active account
    playbook: {}, // { setup name: { rules, shot } }
    accounts: null, // [{ id, name, number, startingBalance, dailyLossLimit, prop, goals }], built on first load
    activeAccount: null, // an account id, or 'all'
    rules: ['Only A+ setups from my playbook', 'Stop placed before entry', 'No trades in the first 5 minutes', 'Walk away after 2 losses in a row'],
  };

  function safeGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }

  /** Returns true on success, false if storage is full/unavailable. */
  function safeSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch (e) { return false; }
  }

  function readJSON(key, fallback) {
    const raw = safeGet(key);
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  // ---------- Demo data ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const DEMO_TICKERS = [
    { t: 'NQ', cls: 'FUTURES', mult: 20, px: 21000, units: [1, 2, 3], vol: 40 },
    { t: 'ES', cls: 'FUTURES', mult: 50, px: 6000, units: [1, 2], vol: 10 },
    { t: 'NVDA', cls: 'STOCK', mult: 1, px: 140, units: [100, 200, 300], vol: 2.2 },
    { t: 'TSLA', cls: 'STOCK', mult: 1, px: 330, units: [100, 150], vol: 4.5 },
    { t: 'AMD', cls: 'STOCK', mult: 1, px: 150, units: [200, 300], vol: 2 },
    { t: 'META', cls: 'STOCK', mult: 1, px: 590, units: [50, 100], vol: 6 },
    { t: 'SPY', cls: 'STOCK', mult: 1, px: 590, units: [200, 300], vol: 1.6 },
    { t: 'AAPL', cls: 'STOCK', mult: 1, px: 228, units: [200, 300], vol: 1.8 },
  ];

  /** Deterministic sample journal covering the last ~6 weeks so every view has data. */
  function generateDemoTrades(today = new Date()) {
    const rand = mulberry32(8492);
    const pick = (arr) => arr[Math.floor(rand() * arr.length)];
    const trades = [];
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let id = 1;
    for (let back = 42; back >= 0; back--) {
      const d = new Date(day);
      d.setDate(day.getDate() - back);
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      if (back > 0 && rand() < 0.2) continue; // some days off
      const n = back === 0 ? 2 : 1 + Math.floor(rand() * 3);
      for (let k = 0; k < n; k++) {
        const inst = pick(DEMO_TICKERS);
        const hour = rand() < 0.6 ? 9 + Math.floor(rand() * 2) : 11 + Math.floor(rand() * 5);
        const minute = hour === 9 ? 30 + Math.floor(rand() * 30) : Math.floor(rand() * 60);
        const direction = rand() < 0.55 ? 'LONG' : 'SHORT';
        const setup = pick(DEFAULT_STRATEGIES);
        const units = pick(inst.units);
        const entry = M.round2(inst.px * (0.95 + rand() * 0.1));
        const riskPts = M.round2(inst.vol * (0.6 + rand() * 0.6));
        // Morning trades and Focused/Calm states have better odds — makes analytics meaningful.
        const emotion = rand() < 0.72 ? pick(['Focused', 'Calm', 'Focused']) : pick(['FOMO', 'Anxious', 'Revenge']);
        const tilted = ['FOMO', 'Anxious', 'Revenge'].includes(emotion);
        let edge = 0.5 + (hour < 11 ? 0.12 : -0.08) + (tilted ? -0.32 : 0.05);
        if (setup === 'VWAP Reversal') edge += 0.08;
        if (setup === 'ABCD Pattern') edge -= 0.1;
        const win = rand() < edge;
        const rOutcome = win ? (tilted ? 0.4 + rand() * 1.0 : 0.8 + rand() * 2.6) : -(tilted ? 0.9 + rand() * 0.8 : 0.4 + rand() * 0.75);
        const move = M.round2(riskPts * rOutcome);
        const exit = M.round2(direction === 'LONG' ? entry + move : entry - move);
        const stop = M.round2(direction === 'LONG' ? entry - riskPts : entry + riskPts);
        const fees = inst.cls === 'FUTURES' ? M.round2(units * 4.12) : M.round2(units * 0.005 + 1);
        const base = { direction, entry, exit, units, multiplier: inst.mult, fees };
        const pnl = M.netPnl(base);
        const risk = M.computeRisk('price', stop, base);
        const mistakes = [];
        if (!win && rand() < 0.45) mistakes.push(pick(DEFAULT_MISTAKES));
        trades.push({
          id: `demo-${id++}`,
          date: M.toDateStr(d),
          time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
          ticker: inst.t,
          assetClass: inst.cls,
          ...base,
          pnl,
          riskMode: 'price',
          riskValue: stop,
          riskDollars: risk ? risk.dollarRisk : null,
          rMultiple: M.computeR(pnl, risk),
          holdMinutes: 3 + Math.floor(rand() * 55),
          setup,
          emotion,
          mistakes,
          notes: win ? 'Waited for confirmation and followed the plan.' : 'Entry was early; next time wait for the reclaim.',
          screenshot: null,
        });
      }
    }
    return trades;
  }

  // ---------- Public API ----------
  const Store = {
    KEYS,
    DEFAULT_SETTINGS,

    loadSettings() {
      const saved = readJSON(KEYS.settings, {});
      const s = { ...DEFAULT_SETTINGS, ...saved };
      // Carry over strategies saved by the original single-file version.
      if (!saved.strategies) {
        const legacy = readJSON(KEYS.strategiesLegacy, null);
        if (Array.isArray(legacy) && legacy.length) s.strategies = legacy;
      }
      return s;
    },

    saveSettings(settings) {
      return safeSet(KEYS.settings, JSON.stringify(settings));
    },

    loadTrades() {
      const t = readJSON(KEYS.trades, null);
      return Array.isArray(t) ? t : null;
    },

    saveTrades(trades) {
      return safeSet(KEYS.trades, JSON.stringify(trades));
    },

    loadDayNotes() {
      return readJSON(KEYS.dayNotes, {});
    },

    saveDayNotes(notes) {
      return safeSet(KEYS.dayNotes, JSON.stringify(notes));
    },

    /** Generic JSON blobs for newer features (plans, weekly reviews, per-symbol prefs). */
    load(name, fallback) {
      return readJSON(KEYS[name], fallback);
    },

    save(name, value) {
      return safeSet(KEYS[name], JSON.stringify(value));
    },

    getTheme() {
      return safeGet(KEYS.theme) || 'dark';
    },

    setTheme(theme) {
      safeSet(KEYS.theme, theme);
    },

    generateDemoTrades,

    backup(trades, settings, dayNotes, extra = {}) {
      return JSON.stringify({ app: 'zenith-journal', version: 2, exportedAt: new Date().toISOString(), trades, settings, dayNotes, ...extra }, null, 2);
    },

    parseBackup(text) {
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.trades)) throw new Error('Not a Zenith Journal backup file.');
      return { trades: data.trades, settings: data.settings || {}, dayNotes: data.dayNotes || {}, plans: data.plans || {}, reviews: data.reviews || {}, prefs: data.prefs || {}, recaps: data.recaps || {} };
    },

    clearAll() {
      [KEYS.trades, KEYS.settings, KEYS.dayNotes, KEYS.strategiesLegacy, KEYS.plans, KEYS.reviews, KEYS.prefs, KEYS.recaps].forEach((k) => {
        try { localStorage.removeItem(k); } catch (e) { /* ignore */ }
      });
    },
  };

  root.ZStore = Store;
})(typeof self !== 'undefined' ? self : this);
