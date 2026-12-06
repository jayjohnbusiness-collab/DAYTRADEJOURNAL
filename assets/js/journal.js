/*
 * Zenith Journal — UI controller for the main page (index.html).
 * Uses the shared, tested data layer: assets/js/metrics.js, csv.js, store.js.
 * Same storage keys as the original site, so existing journals carry over.
 */
(() => {
  'use strict';
  const M = window.ZMetrics;
  const Csv = window.ZCsv;
  const Store = window.ZStore;
  const Glass = window.ZGlass || { refresh() {}, setSheet() {}, setPattern() { return false; } };
  const Patterns = window.ZPatterns;

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const r2 = M.round2;
  const pad = (n) => String(n).padStart(2, '0');
  const ds = M.toDateStr;
  const pdate = M.parseDate;
  const ts = M.tradeTimestamp;
  const todayStr = () => ds(new Date());
  const money = (n, sign = true) => `${sign ? (n > 0 ? '+' : n < 0 ? '−' : '') : n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const short = (n) => { const a = Math.abs(n); const s = a >= 10000 ? `${(a / 1000).toFixed(1)}k` : a.toLocaleString('en-US', { maximumFractionDigits: 0 }); return `${n > 0 ? '+' : n < 0 ? '−' : ''}$${s}`; };
  const cls = (n) => (n > 0 ? 'gain' : n < 0 ? 'loss' : '');
  const fR = (r) => (Number.isFinite(r) ? `${r > 0 ? '+' : ''}${r.toFixed(2)}R` : '—');
  const pf = (v) => (v === Infinity ? '∞' : v.toFixed(2));
  const hourLabel = (h) => `${h % 12 === 0 ? 12 : h % 12}${h >= 12 ? 'pm' : 'am'}`;
  const sideLabel = (d) => (d === 'SHORT' ? 'Short' : 'Long');
  const fmtDay = (d, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => pdate(d).toLocaleDateString('en-US', opts);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(n) ? n : NaN; };

  const MOODS = ['Focused', 'Calm', 'Confident', 'FOMO', 'Anxious', 'Revenge'];
  const BAD = ['FOMO', 'Anxious', 'Revenge', 'Greedy'];
  const GRADES = ['A', 'B', 'C'];
  const GRADE_HELP = { A: 'Followed the process: right setup, size and exit.', B: 'Mostly to plan, with a small slip.', C: 'Off plan: forced, chased or mismanaged.' };
  const GRADE_NOTE = 'How well you ran the trade, win or lose.';
  const autoOn = () => S.settings.autoGrade !== false;
  const gradeCuts = () => ({ ...M.AUTO_GRADE, ...(S.settings.gradeCutoffs || {}) });
  const gradeOpts = () => ({ lossLimit: S.settings.dailyLossLimit, setups: S.settings.strategies, cutoffs: gradeCuts() });
  let gradeCache = { src: null, key: '', map: new Map() };
  /** Automatic grades for the trades on screen, recomputed only when trades or settings change. */
  function gradeMap() {
    const key = JSON.stringify(gradeOpts());
    if (gradeCache.src !== S.trades || gradeCache.key !== key) gradeCache = { src: S.trades, key, map: M.autoGrades(S.trades, gradeOpts()) };
    return gradeCache.map;
  }
  /** The grade to show: yours if you set one, otherwise the automatic one (when on). */
  function gradeOf(t) {
    const info = autoOn() ? gradeMap().get(t.id) || null : null;
    if (t.grade) return { grade: t.grade, auto: false, info };
    if (info) return { grade: info.grade, auto: true, info };
    return null;
  }
  const gradeWhy = (info) => (info.reasons.length ? info.reasons.map((r) => `${r.text} (−${r.pts})`).join(' · ') : 'No problems found');
  const RISK_LABEL = { price: 'Stop price', dollars: '$ risk', points: 'Risk (pts)', rr: 'R multiple' };

  // ---------------------------------------------------------------- state
  const S = {
    _all: [], // every trade, in every account
    settings: Store.loadSettings(),
    dayNotes: Store.loadDayNotes(),
    plans: Store.load('plans', {}),
    reviews: Store.load('reviews', {}),
    recaps: Store.load('recaps', {}), // { date: { text, at } } end-of-day wrap-ups
    recapOpen: false,
    prefs: Store.load('prefs', {}),
    view: 'today',
    range: 30,
    period: 7,
    sel: null, // Set of selected trade ids while selecting in the Journal
    filters: { res: 'all', q: '', setup: '', side: '', from: '', to: '', grade: '', acct: '' },
    dayLimit: 20,
    cal: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(),
    sheet: null,
  };

  // ---------------------------------------------------------------- accounts
  // Each trade carries an `account` id. S.trades is the active account's trades (or all of
  // them in the "All accounts" view); assigning to it replaces just that account's trades.
  // The active account's name, balance, loss limit, prop rules and goals are mirrored onto
  // the top level of S.settings, so the rest of the page (and the classic page) reads them as before.
  const ACCT_KEYS = ['startingBalance', 'dailyLossLimit', 'prop', 'goals'];
  const ALL = 'all';
  const accounts = () => S.settings.accounts;
  const defaultAcct = () => accounts()[0].id;
  const acctOf = (t) => t.account || defaultAcct();
  const allMode = () => S.settings.activeAccount === ALL;
  const activeAcct = () => accounts().find((a) => a.id === S.settings.activeAccount) || null;
  const acctById = (id) => accounts().find((a) => a.id === id) || null;
  const acctName = (id) => (acctById(id) || {}).name || 'Account';
  const multiAcct = () => accounts().length > 1;
  /** Where a new trade goes: the active account, or the first one in the All view. */
  const newTradeAcct = () => (allMode() ? defaultAcct() : S.settings.activeAccount);
  const acctTrades = (id) => S._all.filter((t) => acctOf(t) === id);
  /** Payouts, fees and deposits recorded on an account: { id, date, type, amount, note }. */
  const cashOf = (a) => (a && Array.isArray(a.cash) ? a.cash : []);
  const viewCash = () => (allMode() ? accounts().flatMap((a) => cashOf(a).map((c) => ({ ...c, acct: a.id }))) : cashOf(activeAcct()).map((c) => ({ ...c, acct: S.settings.activeAccount })));
  function cashTotals(list) {
    const sum = (type) => r2(list.filter((c) => c.type === type).reduce((x, c) => x + M.num(c.amount), 0));
    const payouts = sum('payout'), fees = sum('fee'), deposits = sum('deposit');
    return { payouts, fees, deposits, net: r2(payouts - fees) };
  }
  /** Balance = starting balance + trade P&L − payouts + deposits. Fees are paid separately, so they don't move it. */
  const acctBalance = (a) => { const c = cashTotals(cashOf(a)); return r2(M.num(a.startingBalance) + acctTrades(a.id).reduce((x, t) => x + t.pnl, 0) - c.payouts + c.deposits); };
  const viewBalance = () => (allMode() ? r2(accounts().reduce((x, a) => x + acctBalance(a), 0)) : acctBalance(activeAcct()));

  let view = { src: null, id: null, list: [] };
  Object.defineProperty(S, 'trades', {
    get() {
      if (allMode()) return S._all;
      const id = S.settings.activeAccount;
      if (view.src !== S._all || view.id !== id) view = { src: S._all, id, list: acctTrades(id) };
      return view.list;
    },
    set(list) {
      if (allMode()) { list.forEach((t) => { if (!t.account) t.account = defaultAcct(); }); S._all = list; return; }
      const id = S.settings.activeAccount;
      list.forEach((t) => { if (!t.account) t.account = id; });
      S._all = [...list, ...S._all.filter((t) => acctOf(t) !== id)];
    },
  });

  /** Build the account list on first run (from the old single-account settings) and mirror the active one. */
  function ensureAccounts() {
    const st = S.settings;
    if (!Array.isArray(st.accounts) || !st.accounts.length) {
      st.accounts = [{
        id: 'main', name: st.accountName || 'Main account', number: st.accountId || '',
        startingBalance: M.num(st.startingBalance), dailyLossLimit: M.num(st.dailyLossLimit),
        prop: st.prop || { on: false }, goals: st.goals || { pnl: 0, maxRed: 0 },
      }];
    }
    if (st.activeAccount !== ALL && !acctById(st.activeAccount)) st.activeAccount = st.accounts[0].id;
    if (st.activeAccount === ALL && st.accounts.length < 2) st.activeAccount = st.accounts[0].id;
    mirrorAccount();
    M.setBreakeven(st.breakeven);
  }
  function mirrorAccount() {
    const st = S.settings, a = activeAcct();
    if (a) {
      st.accountName = a.name; st.accountId = a.number || '';
      st.startingBalance = M.num(a.startingBalance); st.dailyLossLimit = M.num(a.dailyLossLimit);
      st.prop = a.prop || { on: false }; st.goals = a.goals || { pnl: 0, maxRed: 0 };
    } else {
      const sum = (k) => accounts().reduce((x, b) => x + M.num(b[k]), 0);
      st.accountName = 'All accounts'; st.accountId = '';
      st.startingBalance = sum('startingBalance'); st.dailyLossLimit = sum('dailyLossLimit');
      st.prop = { on: false };
      st.goals = { pnl: accounts().reduce((x, b) => x + M.num((b.goals || {}).pnl), 0), maxRed: 0 };
    }
  }
  /** Copy edits made through the mirrored fields back onto the active account. */
  function syncAccountBack() {
    const st = S.settings, a = activeAcct();
    if (!a) return;
    a.name = st.accountName; a.number = st.accountId || '';
    ACCT_KEYS.forEach((k) => { a[k] = st[k]; });
  }
  /** Give every trade an explicit account so removing or reordering accounts can't move them. */
  function stampAccounts() { const d = defaultAcct(); S._all.forEach((t) => { if (!t.account) t.account = d; }); }

  function persistTrades() {
    if (Store.saveTrades(S._all)) return true;
    toast('Browser storage is full. Remove some screenshots or export a backup.', 'warn');
    return false;
  }
  const persistSettings = () => { syncAccountBack(); return Store.saveSettings(S.settings); };

  function switchAccount(id) {
    if (id !== ALL && !acctById(id)) return;
    syncAccountBack();
    S.settings.activeAccount = id;
    S.sel = null;
    mirrorAccount();
    persistSettings();
    render();
  }

  // ---------------------------------------------------------------- analytics helpers
  const sorted = (list) => M.sortChronological(list);
  function since(days, list = S.trades) {
    if (!days) return list;
    const c = new Date(); c.setHours(0, 0, 0, 0); c.setDate(c.getDate() - days + 1);
    return list.filter((t) => pdate(t.date) >= c);
  }
  const summary = (list) => M.summarize(list, M.num(S.settings.startingBalance));
  const hourOf = (t) => parseInt(String(t.time).split(':')[0], 10);
  const todayTrades = () => S.trades.filter((t) => t.date === todayStr());
  const fmtStamp = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  /** Monday of the week containing `d`, as YYYY-MM-DD. */
  function weekStart(d = new Date()) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return ds(x);
  }
  function prevWeekStart() { const d = pdate(weekStart()); d.setDate(d.getDate() - 7); return ds(d); }
  const weekTrades = () => S.trades.filter((t) => t.date >= weekStart());
  const savePlans = () => Store.save('plans', S.plans);
  const saveReviews = () => Store.save('reviews', S.reviews);
  const saveRecaps = () => Store.save('recaps', S.recaps);
  const savePrefs = () => Store.save('prefs', S.prefs);

  /** Today is locked once the loss limit or the plan's max trades is reached. */
  function lockState() {
    const tl = todayTrades();
    const net = r2(tl.reduce((a, t) => a + t.pnl, 0));
    const limit = M.num(S.settings.dailyLossLimit);
    const plan = S.plans[todayStr()];
    if (limit > 0 && net <= -limit) return { locked: true, reason: `You hit your daily loss limit of ${money(limit, false)}.` };
    const ps = propState();
    if (ps && ps.breached) return { locked: true, reason: `Your account is below its drawdown threshold of ${money(ps.threshold, false)}.` };
    if (plan && plan.maxTrades > 0 && tl.length >= plan.maxTrades) return { locked: true, reason: `You've taken ${plural(tl.length, 'trade')}, your max for today.` };
    return { locked: false, reason: '' };
  }

  /** Suggest whether a trade followed the plan for its day. Returns { status, why }. */
  function suggestPlan(date, setup, excludeId) {
    const plan = S.plans[date];
    if (!plan) return { status: null, why: 'No plan set for this day.' };
    const n = S.trades.filter((t) => t.date === date && t.id !== excludeId).length;
    if (plan.maxTrades > 0 && n >= plan.maxTrades) return { status: 'broke', why: `Over your max of ${plan.maxTrades} trades.` };
    if (plan.setups && plan.setups.length && setup && !plan.setups.includes(setup)) return { status: 'broke', why: `${setup} isn't on today's setup list.` };
    return { status: 'followed', why: 'Matches today\'s plan.' };
  }

  function takeaways(list) {
    if (list.length < 3) return ['Log a few more trades to see patterns here.'];
    const out = [];
    const setups = M.groupBy(list, (t) => t.setup).filter((r) => r.count >= 2);
    const hours = M.groupBy(list, hourOf);
    const moods = list.filter((t) => BAD.includes(t.emotion));
    const mist = list.filter((t) => t.mistakes && t.mistakes.length);
    if (setups.length && setups[0].net > 0) out.push(`${setups[0].key} is your best setup: ${short(setups[0].net)} over ${plural(setups[0].count, 'trade')} at ${setups[0].winRate.toFixed(0)}% wins.`);
    const best = hours.length ? hours.reduce((a, b) => (b.net > a.net ? b : a)) : null;
    if (best && best.net > 0) out.push(`Your best hour is ${hourLabel(best.key)}–${hourLabel(best.key + 1)}. Trade your full size there.`);
    const mn = moods.reduce((a, t) => a + t.pnl, 0);
    if (moods.length && mn < 0) out.push(`Trades taken while FOMO, anxious or revenge-driven cost ${short(mn)}. Step away when you notice that state.`);
    const ms = mist.reduce((a, t) => a + t.pnl, 0);
    if (mist.length && ms < 0) out.push(`Tagged mistakes cost ${short(ms)} across ${plural(mist.length, 'trade')}.`);
    if (setups.length > 1 && setups[setups.length - 1].net < 0) out.push(`${setups[setups.length - 1].key} lost ${short(setups[setups.length - 1].net)}. Pause it until you review the losers.`);
    if (!out.length) out.push('Execution looks clean. Keep following the plan and logging every trade.');
    return out.slice(0, 4);
  }

  // ---------------------------------------------------------------- shared renderers
  function tradeRow(t, showDate) {
    const when = showDate ? fmtDay(t.date, { month: 'short', day: 'numeric' }) : t.time;
    const picking = S.sel && !showDate;
    return `<button type="button" class="row" data-trade="${esc(t.id)}"${picking ? ` aria-pressed="${S.sel.has(String(t.id))}"` : ''}>${picking ? '<span class="pick" aria-hidden="true"><svg class="icon"><use href="#i-check"/></svg></span>' : ''}
      <span class="t num">${esc(when)}</span>
      <span class="sym"><span class="tk">${esc(t.ticker)}</span>${(() => { const g = gradeOf(t); return g ? `<span class="grade g-${g.grade.toLowerCase()}${g.auto ? ' auto' : ''}" title="${g.auto ? `Automatic grade ${g.grade}: ${esc(gradeWhy(g.info))}` : `Your grade: ${g.grade}`}">${g.grade}</span>` : ''; })()}${t.mistakes && t.mistakes.length ? '<span class="flag" title="Has a mistake tag"></span>' : ''}${t.planStatus === 'broke' ? '<span class="flag warn" title="Broke plan"></span>' : ''}${t.screenshot ? '<svg class="icon tiny" aria-label="Has screenshot"><use href="#i-image"/></svg>' : ''}</span>
      <span class="side">${sideLabel(t.direction)}</span>
      <span class="setup">${esc(t.setup)}${t.history && t.history.length ? ' <span class="edited">edited</span>' : ''}</span>
      <span class="r num">${fR(t.rMultiple)}</span>
      <span class="pl num ${cls(t.pnl)}">${money(t.pnl)}</span>
    </button>`;
  }

  /** Round axis steps (1, 2, 2.5 or 5 × 10ⁿ) so labels read $0 / $5k / $10k instead of $7,091. */
  function niceTicks(min, max, want = 4) {
    const span = max - min || Math.max(1, Math.abs(max)) || 1;
    const raw = span / want, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((v) => v >= raw) || 10 * mag;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const ticks = []; for (let v = lo; v <= hi + step / 2; v += step) ticks.push(r2(v));
    return { lo, hi: hi === lo ? lo + step : hi, step, ticks };
  }
  const axisMoney = (v, step) => {
    const a = Math.abs(v), sg = v < 0 ? '−' : '';
    if (!a) return '$0';
    if (step >= 1000 || a >= 10000) { const k = a / 1000; return `${sg}$${k.toFixed(step >= 1000 && Number.isInteger(k) ? 0 : step >= 100 ? 1 : 2).replace(/\.0+$/, '')}k`; }
    return `${sg}$${a.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  };

  /** The equity curve: one point per trading day, so a busy day doesn't stretch the line. */
  function equitySVG(list) {
    const wrap = $('#equity');
    const daily = M.dailyPnl(list);
    const days = Object.keys(daily).sort();
    if (!days.length) { wrap.innerHTML = ''; return null; }
    // pts[0] is the start (0) and pts[i] the running total after day i
    const pts = [0]; let cum = 0;
    days.forEach((d) => { cum += daily[d].net; pts.push(r2(cum)); });
    const w = Math.max(280, wrap.clientWidth || 600), h = 240, padB = 26, padT = 14, gut = 58, padR = 10;
    const nt = niceTicks(Math.min(0, ...pts), Math.max(0, ...pts));
    const plotW = w - gut - padR;
    const x = (i) => (i / Math.max(1, pts.length - 1)) * plotW;
    const y = (v) => padT + (1 - (v - nt.lo) / (nt.hi - nt.lo)) * (h - padT - padB);
    const line = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
    const end = pts[pts.length - 1];
    const color = end >= 0 ? 'var(--gain)' : 'var(--loss)';
    const area = `${line}L${x(pts.length - 1).toFixed(1)},${y(nt.lo).toFixed(1)}L0,${y(nt.lo).toFixed(1)}Z`;
    const grid = nt.ticks.map((v) => `<line x1="0" x2="${plotW}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="var(--line)"${v === 0 ? ' stroke-dasharray="3 4" stroke-opacity="1" class="zero"' : ''}/><text x="${w - padR}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${axisMoney(v, nt.step)}</text>`).join('');
    // worst drawdown on the curve: highest point before the deepest fall
    let peakI = 0, ddAmt = 0, ddFrom = 0, ddTo = 0;
    pts.forEach((v, i) => { if (v > pts[peakI]) peakI = i; const dd = pts[peakI] - v; if (dd > ddAmt) { ddAmt = dd; ddFrom = peakI; ddTo = i; } });
    const dd = ddAmt > 0 && ddTo > ddFrom ? `<rect class="dd" x="${x(ddFrom).toFixed(1)}" y="${padT}" width="${Math.max(2, x(ddTo) - x(ddFrom)).toFixed(1)}" height="${h - padT - padB}" fill="var(--loss)" opacity=".07"/>
      <text class="dd-l" x="${Math.min(plotW - 4, Math.max(4, (x(ddFrom) + x(ddTo)) / 2)).toFixed(1)}" y="${padT + 12}" text-anchor="middle">Max drawdown −${short(r2(ddAmt)).replace(/^[+−]/, '')}</text>` : '';
    // date labels: month starts when the range is long, otherwise a few evenly spaced days
    const label = (i) => fmtDay(days[i - 1], { month: 'short', day: 'numeric' });
    const marks = [];
    const minGap = 64;
    const months = days.length > 20;
    days.forEach((d, k) => {
      const i = k + 1;
      const isMonth = k === 0 || d.slice(0, 7) !== days[k - 1].slice(0, 7);
      if (months ? isMonth : true) marks.push({ i, t: months ? pdate(d).toLocaleDateString('en-US', { month: 'short', ...(d.slice(0, 4) !== days[0].slice(0, 4) || days[0].slice(0, 4) !== days[days.length - 1].slice(0, 4) ? { year: '2-digit' } : {}) }) : label(i) });
    });
    const kept = []; marks.forEach((m) => { if (!kept.length || x(m.i) - x(kept[kept.length - 1].i) >= minGap) kept.push(m); });
    const xl = kept.map((m) => `<text x="${Math.min(plotW, x(m.i)).toFixed(1)}" y="${h - 6}" text-anchor="${x(m.i) > plotW - 30 ? 'end' : x(m.i) < 20 ? 'start' : 'middle'}">${esc(m.t)}</text><line x1="${x(m.i).toFixed(1)}" x2="${x(m.i).toFixed(1)}" y1="${h - padB}" y2="${h - padB + 4}" stroke="var(--line-strong)"/>`).join('');
    wrap.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" tabindex="0" aria-label="Equity curve over ${plural(days.length, 'trading day')} from ${fmtDay(days[0])} to ${fmtDay(days[days.length - 1])}, ending at ${money(end)}${ddAmt ? `, worst drawdown ${money(-ddAmt)}` : ''}. Use the left and right arrow keys to read each day.">
      <defs><linearGradient id="eqf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".18"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      ${grid}${dd}
      <path d="${area}" fill="url(#eqf)"/>
      <path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(pts.length - 1)}" cy="${y(end)}" r="7" fill="${color}" opacity=".18"/>
      <circle cx="${x(pts.length - 1)}" cy="${y(end)}" r="3.5" fill="${color}"/>
      ${xl}
      <g class="eq-hover" visibility="hidden"><line class="eq-vl" y1="${padT}" y2="${h - padB}" stroke="var(--ink-3)" stroke-dasharray="2 3"/><circle class="eq-dot" r="4.5" fill="${color}" stroke="var(--bg, #fff)" stroke-width="2"/></g>
    </svg><div class="eq-tip" role="status" aria-live="polite" hidden></div>`;
    // hover, tap and arrow-key readout
    const svg = wrap.querySelector('svg'), g = svg.querySelector('.eq-hover'), tip = wrap.querySelector('.eq-tip');
    let cur = -1;
    const show = (i) => {
      i = Math.max(1, Math.min(days.length, i)); cur = i;
      const d = days[i - 1], info = daily[d];
      const sx = svg.getBoundingClientRect().width / w;
      g.setAttribute('visibility', 'visible');
      g.querySelector('.eq-vl').setAttribute('x1', x(i)); g.querySelector('.eq-vl').setAttribute('x2', x(i));
      g.querySelector('.eq-dot').setAttribute('cx', x(i)); g.querySelector('.eq-dot').setAttribute('cy', y(pts[i]));
      tip.innerHTML = `<b>${esc(fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</b><span>Day <b class="num ${cls(info.net)}">${money(info.net)}</b> · ${plural(info.count, 'trade')}</span><span>Running <b class="num ${cls(pts[i])}">${money(pts[i])}</b></span>`;
      tip.hidden = false;
      const tw = tip.offsetWidth, px = x(i) * sx;
      tip.style.left = `${Math.max(0, Math.min(px - tw / 2, plotW * sx - tw))}px`;
    };
    const hide = () => { g.setAttribute('visibility', 'hidden'); tip.hidden = true; cur = -1; };
    const at = (clientX) => { const r = svg.getBoundingClientRect(); const px = (clientX - r.left) / (r.width / w); return Math.round((px / plotW) * (pts.length - 1)); };
    svg.addEventListener('pointermove', (e) => show(at(e.clientX)));
    svg.addEventListener('pointerdown', (e) => show(at(e.clientX)));
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); show((cur < 0 ? days.length + (e.key === 'ArrowLeft' ? 0 : 1) : cur) + (e.key === 'ArrowLeft' ? -1 : 1)); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); e.stopPropagation(); show(e.key === 'Home' ? 1 : days.length); }
      else if (e.key === 'Escape' && cur > 0) { e.stopPropagation(); hide(); }
    });
    return { days: days.length, first: days[0], last: days[days.length - 1], end, dd: ddAmt };
  }

  const RANGE_NAMES = { 7: 'last 7 days', 30: 'last 30 days', 0: 'all time' };
  /** Equity, the stats under it and the tip: all follow the 1W / 1M / All range. */
  function renderEquity() {
    const list = since(S.range);
    const name = RANGE_NAMES[S.range] || `last ${S.range} days`;
    const sub = $('#equity-sub');
    if (!list.length) {
      const last = lastTradeDay();
      $('#equity').innerHTML = S.trades.length
        ? emptyCta(`No trades in the ${name}. Your last trade was on ${esc(fmtDay(last, { month: 'long', day: 'numeric', year: 'numeric' }))}.`, [['range-all', 'Show all time', 'primary']])
        : emptyCta('Your equity curve starts with your first trade.', [['log', 'Log trade', 'primary'], ['import', 'Import CSV']]);
      sub.textContent = '';
    } else {
      const e = equitySVG(list);
      sub.innerHTML = `Running P&amp;L · <span class="num ${cls(e.end)}">${money(e.end)}</span> over ${plural(e.days, 'trading day')} · ${esc(fmtDay(e.first, { month: 'short', day: 'numeric' }))} – ${esc(fmtDay(e.last, { month: 'short', day: 'numeric', year: 'numeric' }))}`;
    }
    const m = summary(list);
    const n = list.length;
    let prior = [];
    if (S.range) {
      const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(a);
      a.setDate(a.getDate() - 2 * S.range + 1); b.setDate(b.getDate() - S.range + 1);
      prior = S.trades.filter((t) => { const d = pdate(t.date); return d >= a && d < b; });
    }
    const p = summary(prior);
    const ok = (v) => Number.isFinite(v) && v !== Infinity;
    const vs = S.range === 7 ? 'prior week' : `prior ${S.range}d`;
    const note = (a, b, f, fallback) => (!n ? `no trades in the ${name}` : prior.length && ok(a) && ok(b) ? `${a - b >= 0 ? '▲' : '▼'} ${f(Math.abs(a - b))} vs ${vs}` : fallback);
    const decided = m.wins + m.losses;
    $('#today-stats').innerHTML = [
      ['Win rate', n && decided ? `${m.winRate.toFixed(0)}%` : '—', note(m.winRate, p.winRate, (v) => `${v.toFixed(0)} pts`, n ? `${m.wins} won · ${m.losses} lost` : '')],
      ['Profit factor', n && decided ? pf(m.profitFactor) : '—', note(m.profitFactor, p.profitFactor, (v) => v.toFixed(2), n ? name : '')],
      ['Avg R', n ? fR(m.avgR) : '—', note(m.avgR, p.avgR, (v) => `${v.toFixed(2)}R`, n ? (m.rCount ? `${plural(m.rCount, 'trade')} with a stop` : 'no stops logged') : '')],
    ].map(([l, v, e]) => `<div class="stat"><span>${l}</span><b>${v}</b><em>${e}</em></div>`).join('');
    const tips = n >= 3 ? takeaways(list) : [S.trades.length < 3 ? 'Log a few more trades to see patterns here.' : `Too few trades in the ${name} to spot patterns. Switch the range to All to see them.`];
    $('#today-tip').textContent = tips[1] || tips[0];
  }

  /** Empty state: a sentence saying why it's empty and buttons for the next step. btns: [[act, label, tone], ...] */
  function emptyCta(msg, btns = []) {
    return `<div class="empty-cta"><p>${msg}</p>${btns.length ? `<div class="empty-btns">${btns.map(([act, label, tone]) => `<button class="btn ${tone || ''}" type="button" data-act="${act}">${label}</button>`).join('')}</div>` : ''}</div>`;
  }
  /** Insights with no trades in the selected period. */
  function noTradesCta() {
    const when = S.period === 7 ? 'this week' : S.period === 30 ? 'in the last 30 days' : 'yet';
    const second = S.trades.length && S.period ? ['ins-all', 'Show all time'] : ['import', 'Import CSV'];
    return emptyCta(`No trades ${when}.`, [['log', 'Log trade', 'primary'], second]);
  }
  function divRows(rows, label, empty, act) {
    if (!rows.length) return empty || '<p class="muted small">No trades in this period.</p>';
    const max = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
    const lab = (r) => (act
      ? `<button type="button" class="lab lab-btn" data-act="${act}" data-setup="${esc(r.key)}">${esc(label(r))}<small>${r.count}</small></button>`
      : `<span class="lab">${esc(label(r))}<small>${r.count}</small></span>`);
    return rows.map((r) => `<div class="drow">${lab(r)}<span class="dtrack"><span class="dbar ${r.net < 0 ? 'neg' : 'pos'}" style="--w:${((Math.abs(r.net) / max) * 50).toFixed(1)}%"></span></span><span class="val num ${cls(r.net)}">${short(r.net)}</span></div>`).join('');
  }

  // ---------------------------------------------------------------- playbook: one page per setup
  const pb = { name: '', shot: null };
  const playbookOf = (name) => (S.settings.playbook || {})[name] || { rules: '', shot: null };
  function showPlaybook(name) {
    if (!name) return;
    const page = playbookOf(name);
    pb.name = name; pb.shot = page.shot || null;
    const list = S.trades.filter((t) => t.setup === name);
    const s = summary(list);
    const grades = M.groupBy(list.filter((t) => gradeOf(t)), (t) => gradeOf(t).grade, GRADES).filter((r) => r.count);
    const recent = [...list].sort((a, b) => ts(b) - ts(a)).slice(0, 5);
    openSheet('playbook', name, `
      <div class="kpis pb-kpis">${[
        ['Net P&L', `<span class="${cls(s.net)}">${short(s.net)}</span>`, plural(s.count, 'trade')],
        ['Win rate', `${s.winRate.toFixed(0)}%`, `${s.wins} won · ${s.losses} lost`],
        ['Profit factor', s.count ? pf(s.profitFactor) : '—', `avg ${fR(s.avgR)}`],
      ].map(([l, v, e]) => `<div class="stat"><span>${l}</span><b>${v}</b><em>${e}</em></div>`).join('')}</div>
      ${grades.length ? `<div><p class="lbl-s">By grade</p><div class="drows">${divRows(grades, (r) => `Grade ${r.key}`)}</div></div>` : ''}
      <form id="pb-form" class="stack" novalidate>
        <div class="f"><label for="pb-rules">Rules for this setup</label><textarea id="pb-rules" class="field" rows="6" placeholder="When it's valid, where you enter, where the stop goes, how you take profit, when you skip it.">${esc(page.rules || '')}</textarea></div>
        <div class="f"><span class="lbl">Example chart</span>
          <div class="shot-row">
            <label class="drop" id="pb-drop" for="pb-shot"><svg class="icon"><use href="#i-image"/></svg><span id="pb-shot-name">Drop, paste or choose an image</span></label>
            <input type="file" id="pb-shot" accept="image/*" hidden>
            <div class="shot-thumb" id="pb-thumb" ${pb.shot ? '' : 'hidden'}><img id="pb-thumb-img" src="${pb.shot ? esc(pb.shot) : ''}" alt="Example chart for ${esc(name)}"><button type="button" data-act="pb-remove-shot" aria-label="Remove example chart"><svg class="icon"><use href="#i-close"/></svg></button></div>
          </div>
        </div>
      </form>
      ${recent.length ? `<div><p class="lbl-s">Recent ${esc(name)} trades</p><div class="rows">${recent.map((t) => tradeRow(t, true)).join('')}</div></div>` : `<p class="muted small">No ${esc(name)} trades${multiAcct() && !allMode() ? ' in this account' : ''} yet.</p>`}`,
      `<button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary" type="button" data-act="save-playbook">Save page</button>`);
    $('#pb-shot').addEventListener('change', (e) => attachPlaybookImage(e.target.files[0]));
    const drop = $('#pb-drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) attachPlaybookImage(f); });
  }
  async function attachPlaybookImage(file) {
    try {
      pb.shot = await compressImage(file);
      $('#pb-thumb-img').src = pb.shot; $('#pb-thumb').hidden = false;
      $('#pb-shot-name').textContent = file.name || 'Pasted image';
    } catch (e) { toast(e.message, 'warn'); }
  }
  function savePlaybook() {
    const book = { ...(S.settings.playbook || {}) };
    const prev = book[pb.name];
    const rules = $('#pb-rules').value.trim();
    if (rules || pb.shot) book[pb.name] = { rules, shot: pb.shot }; else delete book[pb.name];
    S.settings.playbook = book;
    if (!persistSettings()) {
      if (prev) book[pb.name] = prev; else delete book[pb.name];
      toast('Could not save. Browser storage is full; try a smaller image.', 'warn');
      return;
    }
    if (!S.settings.strategies.includes(pb.name) && pb.name !== 'Unspecified') { S.settings.strategies = [...S.settings.strategies, pb.name]; persistSettings(); }
    closeSheet(); render(); toast(`Saved the ${pb.name} playbook page`);
  }

  // ---------------------------------------------------------------- today
  function limitState() {
    const tl = todayTrades();
    const net = r2(tl.reduce((a, t) => a + t.pnl, 0));
    const limit = M.num(S.settings.dailyLossLimit);
    const used = limit > 0 && net < 0 ? Math.min(100, (-net / limit) * 100) : 0;
    return { tl, net, limit, used };
  }

  // ---------------------------------------------------------------- prop account
  const propRules = () => {
    const p = S.settings.prop || {};
    return { ...p, start: M.num(S.settings.startingBalance) };
  };
  /** Evaluation status for the configured prop rules, or null when off. */
  function propState(extra) {
    const p = S.settings.prop;
    if (!p || !p.on) return null;
    return M.propStatus(extra ? [...S.trades, extra] : S.trades, propRules());
  }
  const PROP_LABEL = { ok: 'On track', warning: 'Close to drawdown', breached: 'Drawdown breached', passed: 'Rules met' };

  function renderProp() {
    const el = $('#prop');
    const ps = propState();
    if (!ps) { el.innerHTML = ''; el.className = ''; el.removeAttribute('data-glass'); el.removeAttribute('data-clip'); return; }
    const p = S.settings.prop;
    const ddPct = p.maxDD > 0 ? Math.max(0, Math.min(1, ps.cushion / p.maxDD)) : 0;
    const mode = { trailing: 'trailing', eod: 'end-of-day trailing', static: 'static' }[p.ddMode || 'trailing'];
    const cons = num(p.consistency) > 0;
    el.className = 'prop';
    el.setAttribute('data-glass', ''); el.setAttribute('data-clip', '');
    el.innerHTML = `
      <div class="prop-h">
        <div><h2>Evaluation</h2><p>${esc(S.settings.accountName || 'Account')} · ${money(M.num(S.settings.startingBalance), false)} · ${esc(mode)} drawdown${p.startDate ? ` · since ${esc(fmtDay(p.startDate, { month: 'short', day: 'numeric' }))}` : ''}</p></div>
        ${(() => {
          // Target hit but a rule (consistency, minimum days) still open: say so instead of "On track".
          const pending = ps.status === 'ok' && ps.target > 0 && ps.profit >= ps.target && !ps.passed;
          return `<span class="pill ${pending ? 'warning' : ps.status}">${pending ? 'Rules pending' : PROP_LABEL[ps.status]}</span>`;
        })()}
      </div>
      ${ps.breached ? `<p class="prop-msg">Balance fell to the drawdown threshold on ${esc(fmtDay(ps.breachDate, { month: 'short', day: 'numeric' }))}. Most firms close the account at this point. Check your firm's dashboard.</p>` : ''}
      <div class="prop-grid">
        <div><span class="k">Profit target</span><b class="${cls(ps.profit)}">${money(ps.profit)}</b>
          <div class="track"><i class="ok" style="width:${(ps.progress * 100).toFixed(1)}%"></i></div>
          <small>${ps.target > 0 ? (ps.targetLeft > 0 ? `${money(ps.targetLeft, false)} to go of ${money(ps.target, false)}` : `Target of ${money(ps.target, false)} reached`) : 'No target set'}</small></div>
        <div><span class="k">Drawdown room</span><b class="${ps.status === 'warning' || ps.breached ? 'loss' : ''}">${money(Math.max(0, ps.cushion), false)}</b>
          <div class="track"><i class="${ddPct < 0.25 ? 'loss' : ddPct < 0.5 ? 'warn' : 'ok'}" style="width:${(ddPct * 100).toFixed(1)}%"></i></div>
          <small>Threshold ${money(ps.threshold, false)}${ps.locked ? ' (no longer trailing)' : ''}</small></div>
        <div><span class="k">Best day share</span><b class="${cons && !ps.consistencyOk ? 'loss' : ''}">${ps.consistencyPct === null ? '—' : `${ps.consistencyPct.toFixed(0)}%`}</b>
          <small>${cons ? (ps.consistencyOk ? `Limit ${num(p.consistency)}% of profit` : `Over ${num(p.consistency)}%: needs ${money(ps.consistencyNeeds, false)} more profit`) : 'No consistency rule set'}</small></div>
        <div><span class="k">Trading days</span><b>${ps.tradingDays}${ps.minDays ? ` / ${ps.minDays}` : ''}</b>
          <small>${ps.minDays ? (ps.daysLeft ? `${plural(ps.daysLeft, 'more day')} needed` : 'Minimum met') : 'No minimum set'}</small></div>
      </div>`;
  }

  function renderToday() {
    const now = new Date();
    $('#today-date').textContent = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    const { tl, net, limit, used } = limitState();
    const s = summary(tl);
    const lk = lockState();
    const plEl = $('#today-pl');
    plEl.textContent = money(net);
    plEl.className = `hero-num num ${cls(net)}`;
    $('#hero').classList.toggle('locked', lk.locked);
    $('#hero-label').innerHTML = lk.locked ? '<svg class="icon"><use href="#i-lock"/></svg>Done for today' : 'Net P&amp;L today';
    $('#today-sub').innerHTML = lk.locked
      ? `${esc(lk.reason)} <button type="button" class="link" data-act="today-journal">Write today's journal</button>`
      : tl.length ? `${esc(`${plural(tl.length, 'trade')} · ${s.wins} won, ${s.losses} lost`)}${recapDue() ? '' : ' <button type="button" class="link" data-act="recap-open">Wrap up the day</button>'}` : 'No trades yet today';
    $$('[data-act="log"]').forEach((b) => b.classList.toggle('locked', lk.locked));
    renderPlan();
    renderProp();
    renderRecap();
    $('#limit-fill').style.width = `${used}%`;
    $('#limit-fill').className = used >= 100 ? 'loss' : used >= 50 ? 'warn' : '';
    $('#limit-bar').setAttribute('aria-valuenow', used.toFixed(0));
    if (limit > 0) {
      $('#limit-text').textContent = `${money(Math.max(0, -net), false)} of ${money(limit, false)}`;
      $('#limit-note').textContent = used >= 100 ? 'Limit reached. Stop trading for today.' : used >= 50 ? 'Over halfway. Cut size or stop.' : `${money(limit - Math.max(0, -net), false)} of room left`;
    } else {
      $('#limit-text').textContent = 'Off';
      $('#limit-note').textContent = 'Set a daily loss limit in Settings.';
    }

    renderEquity();
    renderAllTime();
    renderGoals();

    const wk = summary(weekTrades());
    const done = !!S.reviews[weekStart()];
    const ready = [5, 6, 0].includes(now.getDay());
    $('#review-pill').textContent = done ? 'Done' : ready ? 'Ready' : 'In progress';
    $('#review-pill').className = `pill${ready && !done ? ' ready' : ''}`;
    $('#review-sub').innerHTML = `<span class="num ${cls(wk.net)}">${money(wk.net)}</span> over ${plural(wk.count, 'trade')} this week${ready && !done ? ' · three quick questions to answer' : ''}`;

    const recent = [...S.trades].sort((a, b) => ts(b) - ts(a)).slice(0, 6);
    $('#recent').innerHTML = recent.length ? recent.map((t) => tradeRow(t, true)).join('') : '<p class="empty">No trades yet. Press N or "Log trade" to add your first one.</p>';
  }

  // ---------------------------------------------------------------- journal
  function journalList() {
    const f = S.filters;
    const q = f.q.trim().toLowerCase();
    return S.trades.filter((t) => {
      if (f.res === 'win' && !(t.pnl > 0)) return false;
      if (f.res === 'loss' && !(t.pnl < 0)) return false;
      if (f.res === 'mistake' && !(t.mistakes && t.mistakes.length)) return false;
      if (f.setup && t.setup !== f.setup) return false;
      if (f.side && t.direction !== f.side) return false;
      if (f.from && t.date < f.from) return false;
      if (f.to && t.date > f.to) return false;
      if (f.acct && allMode() && acctOf(t) !== f.acct) return false;
      if (f.grade) {
        const g = gradeOf(t);
        if (f.grade === 'none' ? g : !g) return false;
        if (f.grade === 'auto' && !g.auto) return false;
        if (f.grade === 'mine' && g.auto) return false;
        if (GRADES.includes(f.grade) && g.grade !== f.grade) return false;
      }
      if (q && !`${t.ticker} ${t.setup} ${t.notes || ''} ${t.emotion} ${(t.mistakes || []).join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  /** Hour in New York, so "after the close" means 4pm ET wherever you are. */
  const nyHour = () => { try { return Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/New_York' }).format(new Date())); } catch (e) { return new Date().getHours(); } };
  /** The wrap-up shows once there are trades today and the day is over: after 4pm ET, once locked out, or when asked. */
  const recapDue = () => todayTrades().length > 0 && (!!S.recaps[todayStr()] || S.recapOpen || nyHour() >= 16 || lockState().locked);

  function renderRecap() {
    const el = $('#recap');
    if (!recapDue()) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    const d = todayStr();
    const tl = todayTrades();
    const net = r2(tl.reduce((a, t) => a + t.pnl, 0));
    const s = summary(tl);
    const plan = S.plans[d];
    const broke = tl.filter((t) => t.planStatus === 'broke').length;
    const limit = M.num(S.settings.dailyLossLimit);
    const hitLimit = limit > 0 && net <= -limit;
    const gr = { A: 0, B: 0, C: 0 };
    tl.forEach((t) => { const g = gradeOf(t); if (g) gr[g.grade]++; });
    const graded = gr.A + gr.B + gr.C;
    const st = streaksNow();
    const q = broke || hitLimit ? 'What pulled you off the plan, and what will stop it tomorrow?' : net < 0 ? 'What would have saved this day?' : 'What did you do well that you\'ll repeat tomorrow?';
    const saved = S.recaps[d];
    el.innerHTML = `
      <div class="plan-h"><div><h2>Day wrap-up</h2><p class="muted">${esc(fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' }))} · two minutes before you close the charts.</p></div></div>
      <div class="prop-grid goals-grid">
        <div><span class="k">P&amp;L</span><b class="${cls(net)}">${money(net)}</b><small>${plural(tl.length, 'trade')} · ${s.wins} won, ${s.losses} lost</small></div>
        <div><span class="k">Plan</span><b class="${broke ? 'loss' : ''}">${plan && plan.maxTrades ? `${tl.length} / ${plan.maxTrades}` : plan ? 'Set' : 'No plan'}</b><small>${broke ? `${plural(broke, 'trade')} broke it` : plan ? 'Every trade followed it' : 'Set one tomorrow before the open'}</small></div>
        <div><span class="k">Grades</span><b>${graded ? GRADES.filter((g) => gr[g]).map((g) => `${gr[g]}${g}`).join(' ') : '—'}</b><small>${gr.C ? `${plural(gr.C, 'C trade')} to review` : graded ? 'No C trades' : 'No grades yet'}</small></div>
        <div><span class="k">Rules</span><b class="${hitLimit ? 'loss' : ''}">${hitLimit ? 'Limit hit' : limit > 0 ? 'Under limit' : '—'}</b><small>Plan streak ${plural(st.plan.current, 'day')}</small></div>
      </div>
      ${saved ? `<div class="recap-saved"><p class="lbl-s">${esc(saved.q || 'Your note')}</p><p class="note">${esc(saved.text)}</p><button type="button" class="link" data-act="recap-edit">Edit</button></div>`
        : `<form class="recap-form" id="recap-form" novalidate><label for="rc-text">${esc(q)}</label><textarea id="rc-text" class="field" rows="2" placeholder="One or two sentences. It's saved to today's journal entry."></textarea><div><button class="btn primary" type="button" data-act="recap-save">Save wrap-up</button></div></form>`}`;
    const f = $('#recap-form');
    if (f) { f.dataset.q = q; f.addEventListener('submit', (e) => { e.preventDefault(); saveRecap(); }); }
  }
  function saveRecap() {
    const d = todayStr();
    const text = $('#rc-text').value.trim();
    if (!text) { $('#rc-text').focus(); return; }
    const q = $('#recap-form').dataset.q;
    const prev = S.recaps[d];
    const line = (t) => `Wrap-up: ${t}`;
    let note = S.dayNotes[d] || '';
    note = prev && note.includes(line(prev.text)) ? note.replace(line(prev.text), line(text)) : `${note ? `${note}\n\n` : ''}${line(text)}`;
    S.recaps[d] = { text, q, at: new Date().toISOString() };
    S.dayNotes[d] = note;
    if (!saveRecaps() || !Store.saveDayNotes(S.dayNotes)) { toast('Could not save. Browser storage is full.', 'warn'); return; }
    renderRecap(); toast('Wrap-up saved to today\'s journal');
  }

  /** Plan-kept and green-day streaks for the current account. */
  const streaksNow = () => M.dayStreaks(S.trades, { lossLimit: S.settings.dailyLossLimit, plans: S.plans });

  /** Today: this month's goals and the discipline streaks. */
  function renderGoals() {
    const el = $('#goals');
    const now = new Date();
    const month = todayStr().slice(0, 7);
    const goals = S.settings.goals || {};
    const g = M.monthGoals(S.trades, month, goals, todayStr());
    const st = streaksNow();
    const monthName = now.toLocaleDateString('en-US', { month: 'long' });
    const edit = allMode() ? '' : `<button class="btn quiet" type="button" data-act="goals">${g.target || g.maxRed ? 'Edit goals' : 'Set goals'}</button>`;
    const days = (n) => plural(n, 'day');
    const profit = g.target > 0
      ? `<div><span class="k">Profit goal</span><b class="${cls(g.net)}">${money(g.net)}</b>
          <div class="track" role="progressbar" aria-label="${esc(monthName)} profit goal" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${(g.progress * 100).toFixed(0)}"><i class="${g.reached ? 'ok' : ''}" style="width:${(g.progress * 100).toFixed(1)}%"></i></div>
          <small>${g.reached ? `Goal of ${money(g.target, false)} reached` : `${money(g.toGo, false)} to go of ${money(g.target, false)} · ${plural(g.weekdaysLeft, 'weekday')} left`}</small></div>`
      : `<div><span class="k">${esc(monthName)} P&amp;L</span><b class="${cls(g.net)}">${money(g.net)}</b><small>${allMode() ? 'Set goals per account' : 'No profit goal set'}</small></div>`;
    const red = g.maxRed > 0
      ? `<div><span class="k">Red days</span><b class="${g.overRed ? 'loss' : ''}">${g.red} / ${g.maxRed}</b>
          <div class="pips" aria-hidden="true">${Array.from({ length: Math.max(g.maxRed, g.red) }, (_, i) => `<i class="${i < g.red ? (i < g.maxRed ? 'on' : 'over') : ''}"></i>`).join('')}</div>
          <small>${g.overRed ? `${days(g.red - g.maxRed)} over your limit` : g.redLeft === 0 ? 'No more red days this month' : `${days(g.redLeft)} of room left`}</small></div>`
      : `<div><span class="k">Red days</span><b>${g.red}</b><small>${g.green} green · ${g.days ? `${plural(g.days, 'trading day')}` : 'no trades yet'}</small></div>`;
    const last = st.days[st.days.length - 1];
    const why = { broke: 'a broke-plan trade', limit: 'the loss limit was hit', max: 'too many trades' };
    const planNote = !st.days.length ? 'Starts with your first trading day'
      : st.plan.current ? `Best ${days(st.plan.best)}`
        : `Reset on ${fmtDay(last.date, { month: 'short', day: 'numeric' })}: ${last.reasons.map((r) => why[r]).join(', ')}`;
    el.innerHTML = `
      <div class="plan-h"><div><h2>${esc(monthName)} goals</h2><p class="muted">Monthly targets and the streaks that get you there.</p></div>${edit}</div>
      <div class="prop-grid goals-grid">
        ${profit}
        ${red}
        <div><span class="k">Plan streak</span><b>${days(st.plan.current)}</b><small title="Trading days in a row with no broke-plan trades, under your loss limit and max trades">${esc(planNote)}</small></div>
        <div><span class="k">Green streak</span><b class="${st.green.current ? 'gain' : ''}">${days(st.green.current)}</b><small>Best ${days(st.green.best)}</small></div>
      </div>`;
  }
  function showGoals() {
    if (allMode()) return;
    const g = S.settings.goals || {};
    openSheet('goals', `Goals for ${S.settings.accountName}`, `
      <form id="goals-form" class="stack" novalidate>
        <div class="f-grid">
          <div class="f"><label for="gl-pnl">Profit goal per month ($)</label><input id="gl-pnl" class="field num" inputmode="decimal" placeholder="Off" value="${esc(M.num(g.pnl) || '')}" autofocus></div>
          <div class="f"><label for="gl-red">Max red days a month</label><input id="gl-red" class="field num" inputmode="numeric" placeholder="Off" value="${esc(M.num(g.maxRed) || '')}"></div>
        </div>
        <p class="muted small">A red day is a trading day that closes below $0. Leave a field empty to turn that goal off. Goals apply every month until you change them.</p>
        <button type="submit" hidden></button>
      </form>`,
      `<button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary" type="button" data-act="save-goals">Save goals</button>`);
    $('#goals-form').addEventListener('submit', (e) => { e.preventDefault(); saveGoals(); });
  }
  function saveGoals() {
    const v = (id) => { const n = num($(id).value); return Number.isFinite(n) && n > 0 ? n : 0; };
    S.settings.goals = { pnl: v('#gl-pnl'), maxRed: Math.round(v('#gl-red')) };
    persistSettings(); closeSheet(); render(); toast('Goals saved');
  }

  /** Today: the running total across every trade in the journal. */
  function renderAllTime() {
    const s = summary(S.trades);
    const net = r2(S.trades.reduce((a, t) => a + t.pnl, 0));
    const pl = $('#at-pl');
    pl.textContent = money(net);
    pl.className = `at-num num ${cls(net)}`;
    if (!S.trades.length) {
      $('#at-sub').textContent = 'Log or import trades to see your running total.';
      $('#at-facts').innerHTML = '';
      return;
    }
    const first = S.trades.reduce((a, t) => (t.date < a ? t.date : a), S.trades[0].date);
    const days = Object.entries(M.dailyPnl(S.trades)).map(([d, v]) => [d, v.net]);
    const best = days.reduce((a, b) => (b[1] > a[1] ? b : a));
    const worst = days.reduce((a, b) => (b[1] < a[1] ? b : a));
    const day = (d) => fmtDay(d, { month: 'short', day: 'numeric', year: 'numeric' });
    $('#at-sub').innerHTML = `${plural(s.count, 'trade')} since ${esc(day(first))} · ${s.winRate.toFixed(0)}% win rate <button type="button" class="link" data-act="alltime-insights">All-time insights</button>`;
    const fact = (label, value, note, tone, html) => `<div><dt>${label}</dt><dd><b class="num ${tone || ''}">${value}</b>${note ? `<span>${html ? note : esc(note)}</span>` : ''}</dd></div>`;
    const cash = cashTotals(viewCash());
    const cashFacts = cash.payouts || cash.fees || cash.deposits ? [
      fact('Paid out', money(cash.payouts, false), `<button type="button" class="link" data-act="cash">Payouts and fees</button>`, cash.payouts ? 'gain' : '', true),
      fact('Fees paid', money(cash.fees, false), `net ${money(cash.net)} after fees`, '', false),
    ] : [];
    $('#at-facts').innerHTML = [
      fact('Account balance', money(viewBalance(), false), `from ${money(M.num(S.settings.startingBalance), false)}${cash.payouts ? ` · after ${money(cash.payouts, false)} paid out` : ''}`),
      fact('Best day', money(best[1]), best[1] > 0 ? day(best[0]) : 'No green day yet', cls(best[1])),
      fact('Worst day', money(worst[1]), worst[1] < 0 ? day(worst[0]) : 'No red day yet', cls(worst[1])),
      fact('Max drawdown', s.drawdown.amount ? `−${money(s.drawdown.amount, false)}` : money(0, false), 'peak to trough', s.drawdown.amount ? 'loss' : ''),
      ...cashFacts,
    ].join('');
  }

  function renderJournal() {
    const setups = [...new Set([...S.settings.strategies, ...S.trades.map((t) => t.setup)])].filter(Boolean).sort();
    $('#f-setup').innerHTML = `<option value="">All setups</option>${setups.map((s) => `<option${s === S.filters.setup ? ' selected' : ''}>${esc(s)}</option>`).join('')}`;
    const list = journalList();
    const s = summary(list);
    if (!allMode()) S.filters.acct = '';
    const fa = $('#f-acct');
    fa.hidden = !(allMode() && multiAcct());
    fa.innerHTML = `<option value="">All accounts</option>${accounts().map((a) => `<option value="${esc(a.id)}"${a.id === S.filters.acct ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}`;
    $('#f-grade').value = S.filters.grade;
    const active = ['setup', 'side', 'from', 'to', 'grade', 'acct'].filter((k) => S.filters[k]).length;
    $('#filters-count').textContent = active ? String(active) : '';
    $('#journal-sub').innerHTML = `${plural(list.length, 'trade')} · <span class="num ${cls(s.net)}">${money(s.net)}</span>`;
    const byDay = new Map();
    for (const t of [...list].sort((a, b) => ts(b) - ts(a))) { if (!byDay.has(t.date)) byDay.set(t.date, []); byDay.get(t.date).push(t); }
    const days = [...byDay].slice(0, S.dayLimit);
    // Selection never reaches trades the filters hide, so Delete only removes what you can see.
    if (S.sel) { const shown = new Set(list.map((t) => String(t.id))); S.sel = new Set([...S.sel].filter((id) => shown.has(id))); }
    $('#days').classList.toggle('selecting', !!S.sel);
    $('#days').innerHTML = days.length ? days.map(([d, items]) => {
      const n = r2(items.reduce((a, t) => a + t.pnl, 0));
      const title = S.sel ? esc(fmtDay(d)) : `<button type="button" class="link" data-day="${d}">${esc(fmtDay(d))}</button>`;
      const pickDay = S.sel ? `<button type="button" class="link sel-day" data-act="sel-day" data-d="${d}"></button>` : '';
      return `<div class="day"><div class="day-h"><h2>${title}</h2><span>${pickDay}${plural(items.length, 'trade')} · <span class="num ${cls(n)}">${money(n)}</span></span></div><div class="rows">${items.map((t) => tradeRow(t)).join('')}</div></div>`;
    }).join('') : `<p class="empty">${S.trades.length ? 'No trades match. Clear the search or filters.' : 'Your journal is empty. Log a trade or import a CSV from your broker.'}</p>`;
    $('#more-days').hidden = byDay.size <= S.dayLimit;
    $('#sel-start').hidden = !!S.sel || !S.trades.length;
    syncSelection();
  }

  // ---------------------------------------------------------------- journal: select several trades
  /** Update checkmarks, day buttons and the selection bar without redrawing the list. */
  function syncSelection() {
    const bar = $('#selbar');
    bar.hidden = !S.sel;
    if (!S.sel) return;
    const list = journalList();
    const n = S.sel.size, all = list.length > 0 && n === list.length;
    $('#sel-count').textContent = n ? `${plural(n, 'trade')} selected` : 'Select trades to delete';
    const allBtn = $('#sel-all');
    allBtn.textContent = all ? 'Deselect all' : `Select all ${list.length}`;
    allBtn.disabled = !list.length;
    $('#sel-delete').disabled = !n;
    $('#sel-delete').textContent = n ? `Delete ${n}` : 'Delete';
    $$('#days .row[data-trade]').forEach((r) => {
      const on = S.sel.has(r.dataset.trade);
      r.setAttribute('aria-pressed', on);
      r.classList.toggle('picked', on);
    });
    $$('#days .sel-day').forEach((b) => {
      const ids = list.filter((t) => t.date === b.dataset.d).map((t) => String(t.id));
      const every = ids.length && ids.every((id) => S.sel.has(id));
      b.textContent = every ? 'Deselect day' : 'Select day';
      b.setAttribute('aria-label', `${every ? 'Deselect' : 'Select'} all trades on ${fmtDay(b.dataset.d)}`);
    });
  }
  function startSelecting(selectAll) {
    if (S.view !== 'journal') return;
    S.sel = new Set(selectAll ? journalList().map((t) => String(t.id)) : []);
    renderJournal();
    const f = $('#selbar button:not([disabled])'); if (f && inputMode === 'keyboard') f.focus({ preventScroll: true });
  }
  function stopSelecting() {
    if (!S.sel) return;
    S.sel = null;
    renderJournal();
  }
  function toggleSelected(id) {
    id = String(id);
    if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id);
    syncSelection();
  }
  function confirmDeleteSelected() {
    if (!S.sel || !S.sel.size) return;
    const n = S.sel.size;
    openSheet('confirm-delete', `Delete ${plural(n, 'trade')}?`,
      `<p>They are removed from your journal, calendar and insights. Day journal entries stay. You can undo right after.</p>`,
      `<span class="spacer"></span><button class="btn" type="button" data-act="close">Cancel</button><button class="btn danger-solid" type="button" data-act="sel-delete-ok">Delete ${plural(n, 'trade')}</button>`);
  }
  function deleteSelected() {
    const ids = S.sel;
    if (!ids || !ids.size) return;
    const before = S.trades;
    S.trades = S.trades.filter((t) => !ids.has(String(t.id)));
    const removed = before.length - S.trades.length;
    persistTrades(); closeSheet();
    S.sel = null; render();
    toast(`Deleted ${plural(removed, 'trade')}`, null, { label: 'Undo', run: () => { S.trades = before; persistTrades(); render(); toast(`Restored ${plural(removed, 'trade')}`); } });
  }

  // ---------------------------------------------------------------- calendar
  function renderCalendar() {
    const m = S.cal, y = m.getFullYear(), mo = m.getMonth();
    $('#t-cal').textContent = m.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const daily = M.dailyPnl(S.trades);
    const prefix = `${y}-${pad(mo + 1)}`;
    const md = Object.entries(daily).filter(([d]) => d.startsWith(prefix));
    const net = r2(md.reduce((a, [, v]) => a + v.net, 0));
    $('#cal-net').textContent = money(net); $('#cal-net').className = `num ${cls(net)}`;
    $('#cal-green').textContent = `${md.filter(([, v]) => v.net > 0).length} / ${md.length}`;
    $('#cal-count').textContent = md.reduce((a, [, v]) => a + v.count, 0);
    const goal = M.monthGoals(S.trades, prefix, S.settings.goals || {}, todayStr());
    $('#cal-goal-w').hidden = !(goal.target > 0);
    $('#cal-goal').textContent = goal.target > 0 ? `${Math.round(goal.progress * 100)}% of ${short(goal.target).replace('+', '')}` : '';
    $('#cal-goal').className = goal.reached ? 'num gain' : 'num';
    $('#cal-red-w').hidden = !(goal.maxRed > 0);
    $('#cal-red').textContent = `${goal.red} / ${goal.maxRed}`;
    $('#cal-red').className = goal.overRed ? 'num loss' : 'num';
    const max = Math.max(1, ...md.map(([, v]) => Math.abs(v.net)));
    const first = new Date(y, mo, 1).getDay(), days = new Date(y, mo + 1, 0).getDate(), weeks = Math.ceil((first + days) / 7);
    const today = todayStr();
    let html = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="dow">${d}</div>`).join('') + '<div class="dow w">Week</div>';
    for (let w = 0; w < weeks; w++) {
      let wn = 0, wc = 0;
      for (let i = 0; i < 7; i++) {
        const d = new Date(y, mo, 1 - first + w * 7 + i), k = ds(d), info = daily[k];
        const note = !!(S.dayNotes[k] && S.dayNotes[k].trim());
        let style = '';
        if (info) {
          wn += info.net; wc += info.count;
          const a = (5 + 13 * Math.min(1, Math.abs(info.net) / max)).toFixed(0);
          style = `background: color-mix(in srgb, var(${info.net >= 0 ? '--gain' : '--loss'}) ${a}%, transparent)`;
        }
        html += `<button type="button" class="cell${info ? ' has' : ''}${d.getMonth() !== mo ? ' out' : ''}${k === today ? ' today' : ''}" data-day="${k}" style="${style}" aria-label="${esc(fmtDay(k, { weekday: 'long', month: 'long', day: 'numeric' }))}${info ? `, ${money(info.net)}, ${plural(info.count, 'trade')}` : ''}${note ? ', has journal entry' : ''}">
          <span class="d">${d.getDate()}${note ? '<i class="note-dot" aria-hidden="true"></i>' : ''}</span>${info ? `<b class="${cls(info.net)} amt"><span class="full">${short(info.net)}</span><span class="cmp">${compact(info.net)}</span></b>` : ''}</button>`;
      }
      html += `<div class="wk"><span>Week ${w + 1}</span><b class="${cls(wn)}">${wc ? short(r2(wn)) : '—'}</b></div>`;
    }
    $('#cal').innerHTML = html;
    const monthName = m.toLocaleDateString('en-US', { month: 'long' });
    const latest = S.trades.reduce((a, t) => (t.date > a ? t.date : a), '');
    $('#cal-hint').innerHTML = md.length
      ? '<p class="muted small">Click any day to see its trades and write that day\'s journal entry. A dot marks days with an entry.</p>'
      : emptyCta(`No trades in ${monthName}.`, [['log', 'Log trade', 'primary'],
        latest && !latest.startsWith(prefix) ? ['cal-latest', `Go to ${new Date(latest + 'T12:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`] : ['import', 'Import CSV']]);
  }

  // ---------------------------------------------------------------- share cards (image for Instagram, X, Messages)
  /*
   * The image is a 1080×1920 story: a rounded card (Light or Dark) floated on one of eight backgrounds, clear
   * of a story's header and reply bar. The preview in the sheet is that same canvas, so what you see is the
   * exact image. Nothing is uploaded; the PNG is made here.
   */
  const SHARE_DEFAULTS = { kind: 'day', amt: 'usd', look: 'sky', bg: 'sky', curve: true, stats: true, acct: false, note: true, shot: true, handle: '' };
  // Story backgrounds: a gradient, plus optional soft glows (x, y, radius as fractions of the width) and a grid.
  // `css` is the same design for the picker's swatch.
  const SHARE_BGS = {
    sky: { name: 'Sky', stops: ['#bfe3f5', '#e3f1ec', '#f7efd9'], css: 'linear-gradient(170deg,#bfe3f5,#e3f1ec,#f7efd9)' },
    lime: { name: 'Lime', stops: ['#efffa6', '#d4fd5c', '#a9ee57'], glows: [[0.15, 0.1, 0.8, 'rgba(255,255,240,.7)']], css: 'radial-gradient(circle at 15% 8%,rgba(255,255,240,.75),transparent 55%),linear-gradient(170deg,#efffa6,#d4fd5c,#a9ee57)' },
    peach: { name: 'Peach', stops: ['#ffe1cc', '#ffbfae', '#f5a9c6'], glows: [[0.85, 0.15, 0.7, 'rgba(255,240,200,.6)']], css: 'radial-gradient(circle at 85% 12%,rgba(255,240,200,.65),transparent 55%),linear-gradient(170deg,#ffe1cc,#ffbfae,#f5a9c6)' },
    mint: { name: 'Mint', stops: ['#e2fbef', '#b4ecd5', '#86d6bf'], css: 'linear-gradient(170deg,#e2fbef,#b4ecd5,#86d6bf)' },
    grid: { name: 'Paper', stops: ['#f8f7f2', '#eeede6'], grid: 'rgba(20,30,40,.06)', css: 'linear-gradient(rgba(20,30,40,.08) 1px,transparent 1px) 0 0/8px 8px,linear-gradient(90deg,rgba(20,30,40,.08) 1px,transparent 1px) 0 0/8px 8px,linear-gradient(170deg,#f8f7f2,#eeede6)' },
    midnight: { dark: true, name: 'Midnight', stops: ['#05070a', '#0c1830', '#14284a'], css: 'linear-gradient(170deg,#05070a,#0c1830,#14284a)' },
    aurora: { dark: true, name: 'Aurora', stops: ['#070b14', '#0a1020'], glows: [[0.1, 0.18, 0.9, 'rgba(61,214,140,.42)'], [0.95, 0.5, 0.85, 'rgba(70,110,255,.38)'], [0.3, 0.95, 0.9, 'rgba(160,95,255,.32)']], css: 'radial-gradient(circle at 10% 15%,rgba(61,214,140,.55),transparent 50%),radial-gradient(circle at 95% 50%,rgba(70,110,255,.5),transparent 50%),radial-gradient(circle at 30% 95%,rgba(160,95,255,.45),transparent 50%),#080c16' },
    graphite: { dark: true, name: 'Graphite', stops: ['#1a1d21', '#0e1013'], grid: 'rgba(255,255,255,.05)', css: 'linear-gradient(rgba(255,255,255,.07) 1px,transparent 1px) 0 0/8px 8px,linear-gradient(90deg,rgba(255,255,255,.07) 1px,transparent 1px) 0 0/8px 8px,linear-gradient(170deg,#1a1d21,#0e1013)' },
  };
  function drawShareBg(ctx, W, H, key) {
    const B = SHARE_BGS[key] || SHARE_BGS.sky;
    const g = ctx.createLinearGradient(W * 0.4, 0, W * 0.6, H);
    B.stops.forEach((c, i) => g.addColorStop(i / (B.stops.length - 1), c));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    (B.glows || []).forEach(([x, y, r, c]) => {
      const rg = ctx.createRadialGradient(x * W, y * H, 0, x * W, y * H, r * W);
      rg.addColorStop(0, c); rg.addColorStop(1, c.replace(/[\d.]+\)$/, '0)'));
      ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
    });
    if (B.grid) {
      ctx.strokeStyle = B.grid; ctx.lineWidth = 2; ctx.beginPath();
      for (let x = 60; x < W; x += 60) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
      for (let y = 60; y < H; y += 60) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
      ctx.stroke();
    }
  }
  const SHARE_LOOKS = {
    sky: { bg: ['#bfe3f5', '#e3f1ec', '#f7efd9'], card: '#ffffff', ink: '#0e1316', gain: '#08704a', loss: '#b52f3d', av: '#111417', avInk: '#ffffff', shadow: 'rgba(15,35,55,.30)', line: 'rgba(127,140,150,.26)' },
    night: { bg: ['#05070a', '#0c1830', '#14284a'], card: '#121821', ink: '#eef2f5', gain: '#3dd68c', loss: '#ff6b72', av: '#eef2f5', avInk: '#121821', shadow: 'rgba(0,0,0,.65)', line: 'rgba(160,175,190,.22)' },
    paper: { bg: ['#fbfbf8', '#fbfbf8', '#f4f3ee'], card: '#ffffff', ink: '#0e1316', gain: '#08704a', loss: '#b52f3d', av: '#111417', avInk: '#ffffff', shadow: 'rgba(0,0,0,.16)', line: 'rgba(127,140,150,.26)' },
  };
  // The card is Light or Dark; Paper drew the same white card, so it reads as Light
  const shareOpts = () => { const o = { ...SHARE_DEFAULTS, ...(S.settings.share || {}) }; if (o.look === 'paper') o.look = 'sky'; if (!SHARE_BGS[o.bg]) o.bg = 'sky'; return o; };
  const share = { trade: null, date: null, canvas: null };

  /** The starting balance that % amounts are measured against: the account, or every account added up. */
  const shareBase = () => (allMode() ? accounts().reduce((x, a) => x + M.num(a.startingBalance), 0) : M.num(S.settings.startingBalance));
  const sumR = (list) => { const w = list.filter((t) => Number.isFinite(t.rMultiple)); return w.length ? w.reduce((a, t) => a + t.rMultiple, 0) : null; };
  const lastTradeDay = () => S.trades.reduce((a, t) => (t.date > a ? t.date : a), '');

  /** Everything a card shows, in plain numbers, for one of the three kinds. */
  function shareData(kind, o) {
    const base = shareBase();
    const fmtPct = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${base > 0 ? Math.abs((n / base) * 100).toFixed(2) : '0.00'}%`;
    const fmtR = (r) => `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(1)}R`;
    const canR = (r) => o.amt === 'r' && Number.isFinite(r);
    const amount = (n, r) => (canR(r) ? fmtR(r) : o.amt === 'pct' || (o.amt === 'r' && base > 0) ? fmtPct(n) : money(n));
    const small = (n, r) => (o.amt === 'usd' ? short(n) : amount(n, r));
    const acct = allMode() ? 'All accounts' : S.settings.accountName;
    if (kind === 'trade') {
      const t = share.trade || sorted(S.trades).slice(-1)[0];
      if (!t) return null;
      const g = gradeOf(t);
      const chips = [g ? { text: `Grade ${g.grade}`, tone: g.grade === 'A' ? 'gain' : '' } : null,
        t.planStatus ? { text: t.planStatus === 'broke' ? 'Broke plan' : 'Followed plan', tone: t.planStatus === 'broke' ? 'loss' : '' } : null,
        t.emotion && !['FOMO', 'Anxious', 'Revenge'].includes(t.emotion) ? { text: t.emotion } : null].filter(Boolean);
      const sub = [o.amt !== 'r' && Number.isFinite(t.rMultiple) ? fmtR(t.rMultiple) : '', t.setup || '', Number.isFinite(t.holdMinutes) ? `${t.holdMinutes} min` : ''].filter(Boolean).join(' · ');
      return {
        when: fmtDay(t.date, { month: 'short', day: 'numeric', year: 'numeric' }), acct,
        label: `${t.ticker} · ${sideLabel(t.direction)} · ${plural(M.num(t.units), t.assetClass === 'FUTURES' ? 'contract' : t.assetClass === 'OPTIONS' ? 'contract' : 'share')}`,
        big: amount(t.pnl, t.rMultiple), tone: t.pnl, sub,
        row: [`Entry ${M.num(t.entry).toFixed(2)}`, `Exit ${M.num(t.exit).toFixed(2)}`],
        shot: t.screenshot || null, chips, note: (t.notes || '').trim(),
        rUsed: canR(t.rMultiple), name: `${t.ticker}-${t.date}`,
      };
    }
    if (kind === 'all') {
      const list = sorted(S.trades);
      const s = summary(list);
      const days = Object.values(M.dailyPnl(list));
      const best = days.length ? Math.max(...days.map((d) => d.net)) : 0;
      const pts = [0]; let c = 0; list.forEach((t) => { c += t.pnl; pts.push(r2(c)); });
      const r = sumR(list);
      return {
        when: list.length ? `Since ${fmtDay(list[0].date, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'All time', acct,
        label: 'All-time P&L', big: amount(s.net, r), tone: s.net,
        sub: `${plural(s.count, 'trade')}${list.length ? ` over ${plural(days.length, 'trading day')}` : ''}`,
        curve: pts.length > 2 ? pts : null,
        stats: [['Win rate', `${s.winRate.toFixed(0)}%`], ['Profit factor', s.profitFactor === Infinity ? '∞' : s.profitFactor.toFixed(2)], ['Best day', small(best, null)]],
        rUsed: canR(r), name: 'all-time',
      };
    }
    if (kind === 'week') {
      // Monday to Sunday: the week of the day being shared, else this week, else the last week with trades
      const ws = weekStart(pdate(share.date || (weekTrades().length ? todayStr() : lastTradeDay() || todayStr())));
      const end = pdate(ws); end.setDate(end.getDate() + 6); const we = ds(end);
      const list = sorted(S.trades.filter((t) => t.date >= ws && t.date <= we));
      const s = summary(list);
      const r = sumR(list);
      const pts = [0]; let c = 0; list.forEach((t) => { c += t.pnl; pts.push(r2(c)); });
      const days = Object.entries(M.dailyPnl(list)).map(([date, v]) => ({ date, net: v.net }));
      const best = days.length ? days.reduce((a, x) => (x.net > a.net ? x : a)) : null;
      const green = days.filter((x) => x.net > 0).length;
      const gr = { A: 0, B: 0, C: 0 }; list.forEach((t) => { const g = gradeOf(t); if (g) gr[g.grade]++; });
      const top = GRADES.slice().sort((a, b) => gr[b] - gr[a])[0];
      const limit = M.num(S.settings.dailyLossLimit);
      const hits = limit > 0 ? days.filter((x) => x.net <= -limit).length : 0;
      const chips = [];
      if (gr[top]) chips.push({ text: gr[top] === list.length ? `All ${top} trades` : `Mostly ${top} trades`, tone: top === 'A' ? 'gain' : '' });
      if (limit > 0 && list.length) chips.push(hits ? { text: `Loss limit hit ${hits}×`, tone: 'loss' } : { text: 'Under loss limit all week' });
      if (S.reviews[ws]) chips.push({ text: 'Week reviewed' });
      const md = (x) => fmtDay(x, { month: 'short', day: 'numeric' });
      return {
        when: `${md(ws)} – ${md(we)}`, acct,
        label: ws === weekStart() ? 'P&L this week' : `P&L · Week of ${md(ws)}`,
        big: amount(s.net, r), tone: s.net,
        sub: list.length ? `${plural(s.count, 'trade')} over ${plural(days.length, 'day')}${o.amt === 'usd' && r !== null ? ` · ${fmtR(r)}` : ''}` : 'No trades this week',
        curve: list.length > 1 ? pts : null,
        stats: [['Win rate', list.length ? `${s.winRate.toFixed(0)}%` : '—'], ['Best day', best && best.net > 0 ? `${small(best.net, null)} ${fmtDay(best.date, { weekday: 'short' })}` : '—'], ['Green days', days.length ? `${green} of ${days.length}` : '—']],
        chips, rUsed: canR(r), name: `week-${ws}`,
      };
    }
    const d = share.date || (todayTrades().length ? todayStr() : lastTradeDay() || todayStr());
    const list = sorted(S.trades.filter((t) => t.date === d));
    const s = summary(list);
    const r = sumR(list);
    const pts = [0]; let c = 0; list.forEach((t) => { c += t.pnl; pts.push(r2(c)); });
    const bestT = list.length ? list.reduce((a, t) => (t.pnl > a.pnl ? t : a)) : null;
    const broke = list.filter((t) => t.planStatus === 'broke').length;
    const planned = !!S.plans[d] || list.some((t) => t.planStatus === 'followed');
    const gr = { A: 0, B: 0, C: 0 }; list.forEach((t) => { const g = gradeOf(t); if (g) gr[g.grade]++; });
    const top = GRADES.slice().sort((a, b) => gr[b] - gr[a])[0];
    const limit = M.num(S.settings.dailyLossLimit);
    const chips = [];
    if (gr[top]) chips.push({ text: gr[top] === list.length ? `All ${top} trades` : `Mostly ${top} trades`, tone: top === 'A' ? 'gain' : '' });
    if (limit > 0) chips.push(s.net <= -limit ? { text: 'Loss limit hit', tone: 'loss' } : { text: 'Under loss limit' });
    if (d === todayStr()) { const st = streaksNow(); if (st.plan.current > 1) chips.push({ text: `Plan streak ${st.plan.current}` }); }
    return {
      when: fmtDay(d, { weekday: 'short', month: 'short', day: 'numeric' }), acct,
      label: d === todayStr() ? 'P&L today' : `P&L · ${fmtDay(d, { month: 'long', day: 'numeric' })}`,
      big: amount(s.net, r), tone: s.net,
      sub: list.length ? `${plural(s.count, 'trade')} · ${s.wins} won, ${s.losses} lost${o.amt === 'usd' && r !== null ? ` · ${fmtR(r)}` : ''}` : 'No trades this day',
      curve: list.length > 1 ? pts : null,
      stats: [['Win rate', list.length ? `${s.winRate.toFixed(0)}%` : '—'], ['Best trade', bestT ? `${small(bestT.pnl, bestT.rMultiple)} ${bestT.ticker}` : '—'], ['Plan', broke ? `Broke ${broke}×` : planned ? 'Followed' : '—']],
      chips, rUsed: canR(r), name: `day-${d}`,
    };
  }

  // ---- canvas drawing
  const FONT_UI = 'Geist, "Inter", system-ui, -apple-system, "Segoe UI", sans-serif';
  const FONT_NUM = '"Geist Mono", "JetBrains Mono", ui-monospace, Menlo, monospace';
  function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function fitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let t = text; while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  }
  function wrapLines(ctx, text, maxW, maxLines) {
    const words = text.replace(/\s+/g, ' ').split(' '); const lines = []; let cur = '';
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(next).width > maxW && cur) { lines.push(cur); cur = w; } else cur = next;
      if (lines.length === maxLines) break;
    }
    if (lines.length < maxLines && cur) lines.push(cur);
    if (lines.length === maxLines && lines.join(' ').length < text.replace(/\s+/g, ' ').length) lines[maxLines - 1] = fitText(ctx, `${lines[maxLines - 1]}…`, maxW).replace(/……$/, '…');
    return lines;
  }
  function drawMark(ctx, x, y, size, color) {
    ctx.save(); ctx.translate(x, y); ctx.scale(size / 24, size / 24);
    ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(4, 16); ctx.lineTo(9, 11); ctx.lineTo(13, 14); ctx.lineTo(20, 6); ctx.stroke(); ctx.restore();
  }
  // The app icon (a copy of assets/img/favicon.svg) for the card's avatar. Inlined as a data URL so the
  // canvas stays exportable when the app is opened from a file.
  const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><radialGradient id="z-bg" cx="30.5" cy="30" r="47" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#e0fe51"/><stop offset=".38" stop-color="#d9fd52"/><stop offset=".78" stop-color="#c8fd52"/><stop offset="1" stop-color="#b7fc53"/></radialGradient><radialGradient id="z-tr" cx="64" cy="0" r="30" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#a5fd5b"/><stop offset="1" stop-color="#a5fd5b" stop-opacity="0"/></radialGradient><radialGradient id="z-tl" cx="0" cy="0" r="24" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#adfd50"/><stop offset="1" stop-color="#adfd50" stop-opacity="0"/></radialGradient><filter id="z-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation=".7"/></filter></defs><rect width="64" height="64" rx="15" fill="url(#z-bg)"/><rect width="64" height="64" rx="15" fill="url(#z-tr)"/><rect width="64" height="64" rx="15" fill="url(#z-tl)"/><g fill="none" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 44l11-12 8 7 17-19" stroke="#fbffe0" stroke-opacity=".95" transform="translate(0 1.5)"/><path d="M14 44l11-12 8 7 17-19" stroke="#2f4f05" stroke-opacity=".55" transform="translate(0 -1.1)" filter="url(#z-soft)"/><path d="M14 44l11-12 8 7 17-19" stroke="#a8de34"/><path d="M14 44l11-12 8 7 17-19" stroke="#58800f" stroke-opacity=".35" stroke-width="3.2" transform="translate(0 -1)" filter="url(#z-soft)"/></g></svg>`;
  const ICON_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ICON_SVG)}`;
  function loadImg(src) { return new Promise((res) => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }

  async function drawShareCard(canvas, kind, o) {
    const L = SHARE_LOOKS[o.look] || SHARE_LOOKS.sky;
    const W = 1080, H = 1920;
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    drawShareBg(ctx, W, H, o.bg);
    // the card floats in the story's safe area (clear of its header and reply bar)
    const top = 250, bottom = 290, side = 60, cw = W - 2 * side, pad = 84, inner = cw - 2 * pad;
    const d = shareData(kind, o);
    const img = d && o.curve && d.shot && o.shot ? await loadImg(d.shot) : null;
    const icon = d ? await loadImg(ICON_URL) : null;
    if (!d) return null;
    const tone = (n) => (n > 0 ? L.gain : n < 0 ? L.loss : L.ink);
    const blocks = [];
    // text spacing: header lines, label to number to subline, stat label to value, note line height,
    // and the gaps between groups (scaled by gm)
    const T = { name: 40, meta: 94, headH: 104, lab: 70, sub: 66, subH: 80, g1: 84, statV: 102, statH: 114, lh: 61, gm: 1.2, footT: 78, footH: 82 };
    const gp = (n) => Math.round(n * T.gm);
    // header: avatar, name, handle and date
    blocks.push({ h: T.headH, gap: 0, draw: (x, y0) => {
      const y = y0 + (T.headH - 96) / 2, ty = y0;
      if (icon) {
        // the home-screen icon (lime with the debossed mark), cut to a circle
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
        ctx.beginPath(); ctx.arc(x + 48, y + 48, 48, 0, Math.PI * 2); ctx.fillStyle = '#c8fd52'; ctx.fill(); ctx.restore();
        ctx.save(); ctx.beginPath(); ctx.arc(x + 48, y + 48, 48, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(icon, x, y, 96, 96); ctx.restore();
      } else {
        ctx.fillStyle = L.av; ctx.beginPath(); ctx.arc(x + 48, y + 48, 48, 0, Math.PI * 2); ctx.fill();
        drawMark(ctx, x + 22, y + 22, 52, L.avInk);
      }
      ctx.fillStyle = L.ink; ctx.font = `600 41px ${FONT_UI}`; ctx.textBaseline = 'alphabetic';
      ctx.fillText('Zenith', x + 124, ty + T.name);
      ctx.globalAlpha = 0.58; ctx.font = `400 34px ${FONT_UI}`;
      const h = o.handle.trim().replace(/^@?/, '@');
      ctx.fillText(fitText(ctx, o.handle.trim() ? `${h} · ${d.when}` : d.when, inner - 124), x + 124, ty + T.meta); ctx.globalAlpha = 1;
    } });
    // headline: account, label, the big number, one line under it
    const bigSize0 = 144;
    ctx.font = `500 ${bigSize0}px ${FONT_NUM}`;
    const bigW = ctx.measureText(d.big).width;
    const bigSize = Math.min(bigSize0, Math.floor(bigSize0 * (inner / Math.max(bigW, 1)) * 0.97));
    const headH = (o.acct ? 50 : 0) + T.lab + bigSize * 1.04 + (d.sub ? T.subH : 0);
    blocks.push({ h: headH, gap: T.g1, draw: (x, y) => {
      let yy = y;
      ctx.fillStyle = L.ink; ctx.globalAlpha = 0.7; ctx.font = `500 37px ${FONT_UI}`;
      if (o.acct) { ctx.fillText(fitText(ctx, d.acct, inner), x, yy + 36); yy += 50; }
      ctx.fillText(fitText(ctx, d.label, inner), x, yy + 36); yy += T.lab; ctx.globalAlpha = 1;
      ctx.fillStyle = tone(d.tone); ctx.font = `500 ${bigSize}px ${FONT_NUM}`;
      ctx.fillText(d.big, x - bigSize * 0.04, yy + bigSize * 0.88); yy += bigSize * 1.04;
      if (d.sub) { ctx.fillStyle = L.ink; ctx.globalAlpha = 0.72; ctx.font = `400 36px ${FONT_UI}`; ctx.fillText(fitText(ctx, d.sub, inner), x, yy + T.sub); ctx.globalAlpha = 1; }
    } });
    if (d.row) blocks.push({ h: 44, gap: gp(30), draw: (x, y) => {
      ctx.fillStyle = L.ink; ctx.globalAlpha = 0.85; ctx.font = `400 36px ${FONT_NUM}`;
      ctx.fillText(d.row[0], x, y + 34); ctx.textAlign = 'right'; ctx.fillText(d.row[1], x + inner, y + 34); ctx.textAlign = 'left'; ctx.globalAlpha = 1;
    } });
    // curve or chart screenshot
    if (o.curve && d.curve) {
      const ch0 = 260;
      blocks.push({ h: ch0, gap: gp(56), draw: (x, y, ch) => {
        // keep the line and its end dot inside the content box
        const inset = 14, w = inner - inset;
        const pts = d.curve, mx = Math.max(...pts), mn = Math.min(0, ...pts), sp = mx - mn || 1;
        const X = (i) => x + (i / (pts.length - 1)) * w, Y = (v) => y + inset + (1 - (v - mn) / sp) * (ch - 2 * inset);
        const col = tone(pts[pts.length - 1]);
        const line = new Path2D(); pts.forEach((v, i) => (i ? line.lineTo(X(i), Y(v)) : line.moveTo(X(i), Y(v))));
        ctx.beginPath(); pts.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))));
        ctx.lineTo(x + w, y + ch); ctx.lineTo(x, y + ch); ctx.closePath();
        const fg = ctx.createLinearGradient(0, y, 0, y + ch); fg.addColorStop(0, col + '40'); fg.addColorStop(1, col + '00');
        ctx.fillStyle = fg; ctx.fill();
        if (mn < 0 && mx > 0) { ctx.save(); ctx.setLineDash([10, 10]); ctx.strokeStyle = L.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, Y(0)); ctx.lineTo(x + w, Y(0)); ctx.stroke(); ctx.restore(); }
        ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke(line);
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(pts.length - 1), Y(pts[pts.length - 1]), 11, 0, Math.PI * 2); ctx.fill();
      } });
    } else if (img) {
      const ch0 = Math.min(460, Math.round(inner * (img.height / img.width)));
      blocks.push({ h: ch0, gap: gp(56), draw: (x, y, ch) => {
        ctx.save(); rrect(ctx, x, y, inner, ch, 26); ctx.clip();
        const s = Math.max(inner / img.width, ch / img.height), iw = img.width * s, ih = img.height * s;
        ctx.drawImage(img, x + (inner - iw) / 2, y + (ch - ih) / 2, iw, ih); ctx.restore();
      } });
    }
    // stats with nothing to say (a dash) are left off rather than shown empty
    const stats = (d.stats || []).filter(([, v]) => v && v !== '—');
    if (o.stats && stats.length) blocks.push({ h: T.statH, gap: gp(56), draw: (x, y) => {
      const colW = inner / stats.length; // remaining stats share the full width
      stats.forEach(([k, v], i) => {
        const cx = x + i * colW;
        ctx.fillStyle = L.ink; ctx.globalAlpha = 0.62; ctx.font = `400 31px ${FONT_UI}`; ctx.fillText(fitText(ctx, k, colW - 20), cx, y + 30);
        ctx.globalAlpha = 1; ctx.font = `500 46px ${FONT_NUM}`;
        let fs = 46; while (fs > 28 && ctx.measureText(v).width > colW - 20) { fs -= 2; ctx.font = `500 ${fs}px ${FONT_NUM}`; }
        ctx.fillText(fitText(ctx, v, colW - 20), cx, y + T.statV);
      });
    } });
    if (d.chips && d.chips.length) {
      ctx.font = `500 31px ${FONT_UI}`;
      const rows = []; let row = [], rw = 0;
      d.chips.forEach((c) => { const w = ctx.measureText(c.text).width + 56; if (rw + w > inner && row.length) { rows.push(row); row = []; rw = 0; } row.push({ ...c, w }); rw += w + 16; });
      if (row.length) rows.push(row);
      blocks.push({ h: rows.length * 68 - 12, gap: gp(44), draw: (x, y) => {
        rows.forEach((r, ri) => {
          let cx = x;
          r.forEach((c) => {
            const col = c.tone === 'gain' ? L.gain : c.tone === 'loss' ? L.loss : L.ink;
            ctx.save(); ctx.globalAlpha = c.tone ? 1 : 0.8; ctx.strokeStyle = col; ctx.lineWidth = 2.5; rrect(ctx, cx, y + ri * 68, c.w, 56, 28); ctx.stroke();
            ctx.fillStyle = col; ctx.font = `500 31px ${FONT_UI}`; ctx.fillText(c.text, cx + 28, y + ri * 68 + 39); ctx.restore();
            cx += c.w + 16;
          });
        });
      } });
    }
    if (o.note && d.note) {
      ctx.font = `400 38px ${FONT_UI}`;
      const lines = wrapLines(ctx, `“${d.note}”`, inner, 5);
      blocks.push({ h: lines.length * T.lh, gap: gp(44), draw: (x, y) => {
        ctx.fillStyle = L.ink; ctx.globalAlpha = 0.85; ctx.font = `400 38px ${FONT_UI}`;
        lines.forEach((l, i) => ctx.fillText(l, x, y + 40 + i * T.lh)); ctx.globalAlpha = 1;
      } });
    }
    // footer: a rule, then one quiet line (the logo is already in the header)
    const footTxt = o.amt === 'usd' ? 'Logged in Zenith' : d.rUsed ? 'Amounts shown in R' : 'Amounts shown as % of account';
    blocks.push({ h: T.footH, gap: gp(56), foot: true, draw: (x, y) => {
      ctx.strokeStyle = L.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y + 1); ctx.lineTo(x + inner, y + 1); ctx.stroke();
      ctx.fillStyle = L.ink; ctx.globalAlpha = 0.62; ctx.font = `400 31px ${FONT_UI}`; ctx.fillText(footTxt, x, y + T.footT);
      ctx.globalAlpha = 1;
    } });
    // measure, then fit the card into the safe area, a little above centre
    const natural = blocks.reduce((a, b) => a + b.h + b.gap, 0);
    const avail = H - top - bottom;
    const boxH = natural + pad * 2;
    // the card takes about 60% of the story's width, leaving the background room around it
    const scale = Math.min(0.68, avail / boxH);
    const cy = top + (avail - boxH * scale) / 2.1;
    ctx.save();
    ctx.translate(W / 2, cy); ctx.scale(scale, scale); ctx.translate(-W / 2, 0);
    ctx.save(); ctx.shadowColor = L.shadow; ctx.shadowBlur = 90; ctx.shadowOffsetY = 36;
    ctx.fillStyle = L.card; rrect(ctx, side, 0, cw, boxH, 72); ctx.fill(); ctx.restore();
    if (o.look !== 'night') { ctx.strokeStyle = 'rgba(15,35,55,.07)'; ctx.lineWidth = 2; rrect(ctx, side, 0, cw, boxH, 72); ctx.stroke(); }
    let y = pad;
    blocks.forEach((b) => { y += b.gap; b.draw(side + pad, y, b.h); y += b.h; });
    ctx.restore();
    return d;
  }

  async function shareFontsReady() {
    try { await Promise.all(['600 40px Geist', '400 40px Geist', '500 40px Geist', '500 40px "Geist Mono"', '400 40px "Geist Mono"'].map((f) => document.fonts.load(f))); } catch (e) { /* draw with fallbacks */ }
  }

  function showShare(kind, extra = {}) {
    share.trade = extra.trade || null;
    share.date = extra.date || null;
    const o = shareOpts();
    if (kind) o.kind = kind;
    if (o.kind === 'trade' && !share.trade && !S.trades.length) o.kind = 'day';
    S.settings.share = o;
    const seg = (name, label, opts) => `<div class="f"><span class="lbl" id="sh-${name}-l">${label}</span><div class="seg full" role="group" aria-labelledby="sh-${name}-l">${opts.map(([v, t]) => `<button type="button" data-share-${name}="${v}" aria-pressed="${o[name] === v}">${t}</button>`).join('')}</div></div>`;
    const chk = (k, t, id) => `<label class="sh-chk"${id ? ` id="${id}"` : ''}><input type="checkbox" data-share-opt="${k}"${o[k] ? ' checked' : ''}> ${t}</label>`;
    openSheet('share', 'Share', `
      <div class="share-wrap">
        <div class="share-prev"><canvas id="share-canvas" role="img" aria-label="Share card preview"></canvas></div>
        <div class="stack share-ctl">
          ${seg('kind', 'Card', [['day', (share.date || (todayTrades().length ? todayStr() : lastTradeDay() || todayStr())) === todayStr() ? 'Today' : 'Day'], ['week', 'Week'], ['all', 'All time'], ['trade', 'Trade']])}
          ${seg('amt', 'Amounts', [['usd', 'Dollars'], ['pct', 'Percent'], ['r', 'R']])}
          ${seg('look', 'Look', [['sky', 'Light'], ['night', 'Dark']])}
          <div class="f"><span class="lbl" id="sh-bg-l">Background</span><div class="sh-bgs" role="group" aria-labelledby="sh-bg-l">${Object.entries(SHARE_BGS).map(([k, b]) => `<button type="button" class="sh-bg" data-share-bg="${k}" aria-pressed="${o.bg === k}" aria-label="${b.name}" title="${b.name}" style="background:${b.css}"></button>`).join('')}</div></div>
          <div class="f"><span class="lbl">Show</span><div class="sh-chks">
            ${chk('curve', 'Curve or chart')}${chk('stats', 'Stats')}${chk('acct', 'Account name')}${chk('note', 'Trade note', 'sh-note-w')}
          </div></div>
          <div class="f"><label for="sh-handle">Name on the card</label><input id="sh-handle" class="field" maxlength="30" placeholder="@yourname (optional)" value="${esc(o.handle)}" autocomplete="off"></div>
          <p class="muted small">The image is made on this device; nothing is uploaded. Account names and dollar amounts only show if you choose them.</p>
        </div>
      </div>`,
      `<button class="btn" type="button" data-act="share-save">Save image</button>${navigator.clipboard && window.ClipboardItem ? '<button class="btn" type="button" data-act="share-copy">Copy</button>' : ''}<span class="spacer"></span><button class="btn primary" type="button" data-act="share-go">Share…</button>`);
    share.canvas = $('#share-canvas');
    const body = $('#sheet-body');
    $$('[data-share-kind],[data-share-amt],[data-share-look],[data-share-bg]', body).forEach((b) => b.addEventListener('click', () => {
      const k = ['kind', 'amt', 'look', 'bg'].find((n) => b.dataset[`share${n[0].toUpperCase()}${n.slice(1)}`] !== undefined);
      const o = S.settings.share;
      o[k] = b.dataset[`share${k[0].toUpperCase()}${k.slice(1)}`];
      $$(`[data-share-${k}]`, body).forEach((x) => x.setAttribute('aria-pressed', x === b));
      // the background follows the card: remember the last light and dark background, and switch
      // to the matching one when the card changes Light/Dark
      if (k === 'bg') o[SHARE_BGS[o.bg].dark ? 'bgDark' : 'bgLight'] = o.bg;
      if (k === 'look') {
        const wantDark = o.look === 'night';
        if (!!SHARE_BGS[o.bg].dark !== wantDark) {
          const next = wantDark ? o.bgDark : o.bgLight;
          o.bg = SHARE_BGS[next] && !!SHARE_BGS[next].dark === wantDark ? next : wantDark ? 'midnight' : 'sky';
          $$('[data-share-bg]', body).forEach((x) => x.setAttribute('aria-pressed', x.dataset.shareBg === o.bg));
        }
      }
      redrawShare();
    }));
    $$('[data-share-opt]', body).forEach((c) => c.addEventListener('change', () => { S.settings.share[c.dataset.shareOpt] = c.checked; redrawShare(); }));
    $('#sh-handle').addEventListener('input', (e) => { S.settings.share.handle = e.target.value.slice(0, 30); redrawShare(); });
    shareFontsReady().then(redrawShare);
    redrawShare();
  }
  let shareSeq = 0;
  async function redrawShare() {
    const c = share.canvas; if (!c || !c.isConnected) return;
    const o = S.settings.share;
    const w = $('#sh-note-w'); if (w) w.hidden = o.kind !== 'trade';
    const seq = ++shareSeq;
    const off = document.createElement('canvas');
    const d = await drawShareCard(off, o.kind, o);
    if (seq !== shareSeq || !c.isConnected) return;
    c.width = off.width; c.height = off.height; c.getContext('2d').drawImage(off, 0, 0);
    c.setAttribute('aria-label', d ? `Share card: ${d.label}, ${d.big}, ${d.when}` : 'Share card');
    share.name = `zenith-${d ? d.name : 'card'}.png`;
    persistSettings();
  }
  const shareBlob = () => new Promise((res) => share.canvas.toBlob(res, 'image/png'));
  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  async function shareGo(mode) {
    const blob = await shareBlob(); if (!blob) return;
    const name = share.name || 'zenith-card.png';
    if (mode === 'copy') {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Image copied. Paste it into a post or message.'); } catch (e) { toast('Could not copy here. Use Save image instead.', 'warn'); }
      return;
    }
    if (mode === 'share') {
      let file = null; try { file = new File([blob], name, { type: 'image/png' }); } catch (e) { /* old browser */ }
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      saveBlob(blob, name);
      toast('Image saved. This browser can\'t open the share sheet, so post it from your downloads.');
      return;
    }
    saveBlob(blob, name);
    toast('Image saved');
  }

  // ---------------------------------------------------------------- monthly report (print / PDF)
  /** A self-contained report for one month: no glass, no theme variables, so it prints the same in light and dark. */
  function reportHTML(ym) {
    const [y, mo] = ym.split('-').map(Number);
    const monthName = new Date(y, mo - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const list = sorted(S.trades.filter((t) => t.date.startsWith(ym)));
    const who = allMode() ? 'All accounts' : S.settings.accountName;
    const head = `<header class="rp-head"><div><p class="rp-eyebrow">Zenith · monthly report</p><h1>${esc(monthName)}</h1><p class="rp-sub">${esc(who)} · printed ${esc(fmtDay(todayStr(), { month: 'short', day: 'numeric', year: 'numeric' }))}</p></div></header>`;
    if (!list.length) return `<article class="report">${head}<p class="rp-empty">No trades in ${esc(monthName)}.</p></article>`;
    const s = summary(list);
    const tone = (n) => (n > 0 ? 'rp-gain' : n < 0 ? 'rp-loss' : '');
    const pf = s.profitFactor === Infinity ? '∞' : s.profitFactor.toFixed(2);
    const daily = M.dailyPnl(list);
    const days = Object.entries(daily);
    const green = days.filter(([, v]) => v.net > 0).length;
    const kpi = (l, v, e, t) => `<div class="rp-kpi"><span>${l}</span><b class="${t || ''}">${v}</b><em>${e}</em></div>`;
    const kpis = [
      kpi('Net P&amp;L', money(s.net), `${plural(s.count, 'trade')} · fees ${money(s.fees, false)}`, tone(s.net)),
      kpi('Win rate', `${s.winRate.toFixed(0)}%`, `${s.wins} won · ${s.losses} lost`),
      kpi('Profit factor', pf, `avg win ${money(s.wins ? s.grossWin / s.wins : 0, false)}`),
      kpi('Green days', `${green} / ${days.length}`, `best ${money(Math.max(...days.map(([, v]) => v.net)))}`),
      kpi('Avg R', s.avgR === null ? '—' : `${s.avgR >= 0 ? '+' : '−'}${Math.abs(s.avgR).toFixed(2)}R`, s.rCount ? `${s.rCount} with a stop` : 'no stops logged'),
      kpi('Max drawdown', s.drawdown.amount ? `−${money(s.drawdown.amount, false)}` : money(0, false), 'peak to trough', s.drawdown.amount ? 'rp-loss' : ''),
    ].join('');
    // calendar
    const first = new Date(y, mo - 1, 1).getDay(), dim = new Date(y, mo, 0).getDate();
    let cal = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<div class="rp-dow">${d}</div>`).join('');
    for (let i = 0; i < first; i++) cal += '<div></div>';
    for (let d = 1; d <= dim; d++) {
      const k = `${ym}-${pad(d)}`, v = daily[k];
      cal += `<div class="rp-cell${v ? ` ${v.net >= 0 ? 'rp-g' : 'rp-r'}` : ''}"><span>${d}</span>${v ? `<b>${short(v.net)}</b>` : ''}</div>`;
    }
    // equity
    const pts = [0]; let cum = 0; list.forEach((t) => { cum += t.pnl; pts.push(r2(cum)); });
    const W = 640, H = 150, mn = Math.min(0, ...pts), mx = Math.max(0, ...pts), sp = mx - mn || 1;
    const X = (i) => (i / Math.max(1, pts.length - 1)) * W, Y = (v) => 8 + (1 - (v - mn) / sp) * (H - 16);
    const eq = `<svg class="rp-eq" viewBox="-6 0 ${W + 12} ${H}" role="img" aria-label="Equity curve for ${esc(monthName)}, ending at ${money(s.net)}"><line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke="#c9ced6" stroke-dasharray="3 4"/><path d="${pts.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('')}" fill="none" stroke="${s.net >= 0 ? '#14804a' : '#c02a2a'}" stroke-width="2" stroke-linejoin="round"/></svg>`;
    // setups and grades
    const rows = (arr) => arr.map(([a, b, c, t]) => `<tr><td>${a}</td><td class="n">${b}</td><td class="n ${t || ''}">${c}</td></tr>`).join('');
    const setups = M.groupBy(list, (t) => t.setup || 'No setup').sort((a, b) => b.net - a.net).slice(0, 6)
      .map((r) => [esc(r.key), `${r.count} · ${Math.round(r.winRate)}%`, money(r.net), tone(r.net)]);
    const gr = GRADES.map((g) => { const l = list.filter((t) => { const x = gradeOf(t); return x && x.grade === g; }); return [`Grade ${g}`, plural(l.length, 'trade'), money(r2(l.reduce((a, t) => a + t.pnl, 0))), tone(l.reduce((a, t) => a + t.pnl, 0))]; }).filter((r) => r[1] !== '0 trades');
    const byPnl = [...list].sort((a, b) => b.pnl - a.pnl);
    const tr = (t) => [`${esc(fmtDay(t.date, { month: 'short', day: 'numeric' }))} · ${esc(t.ticker)} ${t.direction === 'LONG' ? 'long' : 'short'}`, esc(t.setup || '—'), money(t.pnl), tone(t.pnl)];
    const best = byPnl.slice(0, 3).filter((t) => t.pnl > 0).map(tr), worst = byPnl.slice(-3).reverse().filter((t) => t.pnl < 0).map(tr);
    // goals, streaks, cash, exits
    const goal = M.monthGoals(S.trades, ym, S.settings.goals || {}, todayStr());
    const cash = cashTotals(viewCash().filter((c) => c.date.startsWith(ym)));
    const ex = M.exitQuality(list);
    const facts = [
      goal.target > 0 ? ['Profit goal', `${Math.round(goal.progress * 100)}% of ${money(goal.target, false)}`, goal.reached ? 'rp-gain' : ''] : null,
      goal.maxRed > 0 ? ['Red days', `${goal.red} of ${goal.maxRed} allowed`, goal.overRed ? 'rp-loss' : ''] : null,
      ['Broke plan', plural(list.filter((t) => t.planStatus === 'broke').length, 'trade'), ''],
      ['Mistakes tagged', plural(list.filter((t) => (t.mistakes || []).length).length, 'trade'), ''],
      cash.payouts ? ['Paid out', money(cash.payouts, false), 'rp-gain'] : null,
      cash.fees ? ['Fees paid', money(cash.fees, false), ''] : null,
      ex.tracked && ex.winners.captured !== null ? ['Move kept on winners', `${Math.round(ex.winners.captured * 100)}%`, ''] : null,
    ].filter(Boolean).map(([l, v, t]) => `<div><dt>${l}</dt><dd class="${t}">${v}</dd></div>`).join('');
    const tbl = (title, cols, body) => body.length ? `<section class="rp-block"><h2>${title}</h2><table><thead><tr>${cols.map((c, i) => `<th${i ? ' class="n"' : ''}>${c}</th>`).join('')}</tr></thead><tbody>${rows(body)}</tbody></table></section>` : '';
    return `<article class="report">${head}
      <div class="rp-kpis">${kpis}</div>
      <div class="rp-two">
        <section class="rp-block"><h2>Calendar</h2><div class="rp-cal">${cal}</div></section>
        <section class="rp-block"><h2>Equity</h2>${eq}<dl class="rp-facts">${facts}</dl></section>
      </div>
      <div class="rp-two">
        ${tbl('Setups', ['Setup', 'Trades · win', 'Net'], setups)}
        ${tbl('Grades', ['Grade', 'Trades', 'Net'], gr)}
      </div>
      <div class="rp-two">
        ${tbl('Best trades', ['Trade', 'Setup', 'P&amp;L'], best)}
        ${tbl('Worst trades', ['Trade', 'Setup', 'P&amp;L'], worst)}
      </div>
      <p class="rp-foot">Win rate ${S.settings.breakeven === 'win' ? 'counts $0 trades as wins' : S.settings.breakeven === 'loss' ? 'counts $0 trades as losses' : 'leaves $0 trades out'}. Generated by Zenith from data stored in this browser.</p>
    </article>`;
  }
  function showReport(ym) {
    const m = ym || `${S.cal.getFullYear()}-${pad(S.cal.getMonth() + 1)}`;
    openSheet('report', 'Monthly report', `
      <div class="report-bar"><label for="rp-month" class="lbl">Month</label><input id="rp-month" class="field num" type="month" value="${m}" max="${todayStr().slice(0, 7)}"></div>
      <div class="report-preview" id="rp-preview">${reportHTML(m)}</div>`,
      '<button class="btn" type="button" data-act="close">Close</button><button class="btn primary" type="button" data-act="report-print">Print or save as PDF</button>');
    $('#rp-month').addEventListener('change', (e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) $('#rp-preview').innerHTML = reportHTML(e.target.value); });
  }
  function printReport() {
    const m = $('#rp-month') ? $('#rp-month').value : `${S.cal.getFullYear()}-${pad(S.cal.getMonth() + 1)}`;
    let root = $('#print-root');
    if (!root) { root = document.createElement('div'); root.id = 'print-root'; document.body.appendChild(root); }
    root.innerHTML = reportHTML(m);
    const html = document.documentElement;
    const done = () => { html.classList.remove('print-report'); root.innerHTML = ''; window.removeEventListener('afterprint', done); };
    html.classList.add('print-report');
    window.addEventListener('afterprint', done);
    window.print();
  }

  // ---------------------------------------------------------------- insights
  function renderInsights() {
    const list = S.period === 7 ? weekTrades() : since(S.period);
    const s = summary(list);
    $('#ins-title').textContent = S.period === 7 ? `Weekly review · week of ${fmtDay(weekStart(), { month: 'short', day: 'numeric' })}` : S.period === 30 ? 'Last 30 days' : 'All time';
    renderReviewForm();
    const planRows = M.groupBy(list.filter((t) => t.planStatus), (t) => t.planStatus, ['followed', 'broke']).filter((r) => r.count);
    $('#ins-plan').innerHTML = divRows(planRows, (r) => (r.key === 'followed' ? 'Followed plan' : 'Broke plan'),
      list.length ? emptyCta('No trades in this period were logged against a plan.', [['plan', 'Plan today']]) : null);
    const broke = planRows.find((r) => r.key === 'broke'), kept = planRows.find((r) => r.key === 'followed');
    $('#ins-plan-lede').innerHTML = planRows.length
      ? `${kept ? `Following your plan: <b class="num ${cls(kept.net)}">${short(kept.net)}</b>.` : ''}${broke ? ` Breaking it: <b class="num ${cls(broke.net)}">${short(broke.net)}</b>.` : ''}`
      : 'Set a daily plan on Today. Each trade you log is then marked as following or breaking it.';
    $('#ins-kpis').innerHTML = [
      ['Net P&L', `<span class="${cls(s.net)}">${short(s.net)}</span>`, plural(s.count, 'trade')],
      ['Win rate', `${s.winRate.toFixed(0)}%`, `${s.wins} won · ${s.losses} lost`],
      ['Profit factor', pf(s.profitFactor), `avg ${fR(s.avgR)}`],
      ['Max drawdown', `<span class="${s.drawdown.amount ? 'loss' : ''}">${s.drawdown.amount ? '−' : ''}${short(s.drawdown.amount).replace('+', '')}</span>`, 'peak to trough'],
    ].map(([l, v, e]) => `<div class="stat"><span>${l}</span><b>${v}</b><em>${e}</em></div>`).join('');
    $('#ins-takeaways').innerHTML = list.length ? takeaways(list).map((t) => `<li>${esc(t)}</li>`).join('') : `<li class="cta-li">${noTradesCta()}</li>`;

    const setups = M.groupBy(list, (t) => t.setup);
    $('#ins-setups').innerHTML = divRows(setups, (r) => r.key, null, 'playbook');
    $('#ins-setup-lede').innerHTML = setups.length ? `<b>${esc(setups[0].key)}</b> carries your P&amp;L.${setups.length > 1 && setups[setups.length - 1].net < 0 ? ` <b>${esc(setups[setups.length - 1].key)}</b> gives it back.` : ''} Pick a setup to open its playbook page.` : '';

    const graded = list.filter((t) => gradeOf(t));
    const grades = M.groupBy(graded, (t) => gradeOf(t).grade, GRADES).filter((r) => r.count);
    const mine = list.filter((t) => t.grade && gradeMap().get(t.id));
    const rank = { A: 3, B: 2, C: 1 };
    const harsher = mine.filter((t) => rank[t.grade] < rank[gradeMap().get(t.id).grade]).length;
    const kinder = mine.filter((t) => rank[t.grade] > rank[gradeMap().get(t.id).grade]).length;
    const autoCount = graded.filter((t) => !t.grade).length;
    $('#ins-grades').innerHTML = divRows(grades, (r) => `Grade ${r.key}`,
      list.length ? emptyCta('Grade trades A, B or C when you log them to see whether good process pays.', [['log', 'Log trade']]) : null);
    const ga = grades.find((r) => r.key === 'A'), gc = grades.find((r) => r.key === 'C');
    $('#ins-grade-lede').innerHTML = grades.length
      ? `${ga ? `A trades: <b class="num ${cls(ga.net)}">${short(ga.net)}</b> at ${ga.winRate.toFixed(0)}% wins.` : ''}${gc ? ` C trades: <b class="num ${cls(gc.net)}">${short(gc.net)}</b>.` : ''} ${autoOn() ? `${plural(graded.length - autoCount, 'trade')} graded by you, ${autoCount} automatically.` : `${plural(graded.length, 'trade')} of ${list.length} graded.`}${autoOn() && mine.length ? ` Of the ${plural(mine.length, 'trade')} you graded, ${harsher || kinder ? [harsher ? `${harsher} ${harsher === 1 ? 'was' : 'were'} graded lower than the rules` : '', kinder ? `${kinder} ${kinder === 1 ? 'was' : 'were'} graded higher${harsher ? '' : ' than the rules'}` : ''].filter(Boolean).join(' and ') : 'all match the rules'}.` : ''}`
      : '';

    const hours = M.groupBy(list, hourOf).sort((a, b) => a.key - b.key);
    $('#ins-hours').innerHTML = divRows(hours, (r) => `${hourLabel(r.key)}–${hourLabel(r.key + 1)}`);
    const am = r2(hours.filter((h) => h.key < 11).reduce((a, h) => a + h.net, 0)), pm = r2(hours.filter((h) => h.key >= 11).reduce((a, h) => a + h.net, 0));
    $('#ins-hour-lede').innerHTML = hours.length ? `Before 11am: <b class="num ${cls(am)}">${short(am)}</b>. After: <b class="num ${cls(pm)}">${short(pm)}</b>.` : '';

    const moods = M.groupBy(list, (t) => t.emotion, [...MOODS, ...new Set(list.map((t) => t.emotion).filter((e) => !MOODS.includes(e)))]).filter((r) => r.count);
    $('#ins-moods').innerHTML = divRows(moods, (r) => r.key,
      list.length ? emptyCta('Pick a mindset when you log a trade to see what each one costs.') : null);
    const bad = r2(moods.filter((r) => BAD.includes(r.key)).reduce((a, r) => a + r.net, 0));
    $('#ins-mood-lede').innerHTML = moods.length ? (bad < 0 ? `Emotional trades cost <b class="num loss">${short(bad)}</b>.` : 'No measurable cost from emotional trades in this period.') : '';

    const B = M.rDistribution(list);
    const cmax = Math.max(1, ...B.map((b) => b.count));
    $('#ins-r').innerHTML = B.map((b, i) => `<div><b>${b.count}</b><i class="${i < 3 ? 'neg' : i > 3 ? 'pos' : ''}" style="height:${Math.max(3, (b.count / cmax) * 100)}%"></i><span>${esc(b.label.replace('-', '−'))}</span></div>`).join('');
    const rs = list.map((t) => t.rMultiple).filter(Number.isFinite);
    const big = rs.filter((r) => r >= 2).length, losers = rs.filter((r) => r < 0), cut = losers.filter((r) => r > -1.1).length;
    $('#ins-r-lede').innerHTML = rs.length ? `<b>${plural(big, 'trade')}</b> paid 2R or more. <b>${losers.length ? Math.round((cut / losers.length) * 100) : 0}%</b> of losers were cut at about 1R or less.` : 'Add stops to your trades to see R multiples.';

    const syms = M.groupBy(list, (t) => t.ticker);
    const symRows = syms.length > 8 ? [...syms.slice(0, 5), ...syms.slice(-3)] : syms;
    $('#ins-syms').innerHTML = divRows(symRows, (r) => r.key);
    $('#ins-sym-lede').innerHTML = syms.length ? `Best: <b>${esc(syms[0].key)}</b>. Worst: <b>${esc(syms[syms.length - 1].key)}</b>.` : '';

    renderExits(list);
    const mis = M.groupBy(list, (t) => t.mistakes || []).sort((a, b) => a.net - b.net);
    $('#ins-mis').innerHTML = divRows(mis, (r) => r.key,
      list.length ? emptyCta('No mistakes tagged in this period. Tag them when you log or edit a trade.') : null);
    $('#ins-mis-lede').innerHTML = mis.length ? `<b>${esc(mis[0].key)}</b> is your most expensive habit.` : '';
  }

  /** Insights: how well exits use the move, from MAE/MFE. */
  function renderExits(list) {
    const q = M.exitQuality(list);
    const lede = $('#ins-exit-lede'), el = $('#ins-exits');
    if (!q.tracked) {
      lede.textContent = '';
      el.innerHTML = list.length ? emptyCta('Add "most against" and "most in favour" (in points) when you log a trade, or type "mae 4 mfe 12" in quick entry.', [['log', 'Log trade']]) : '<p class="muted small">No trades in this period.</p>';
      return;
    }
    const pctTxt = (v) => (v === null ? '—' : `${Math.round(v * 100)}%`);
    lede.innerHTML = q.winners.captured !== null ? `Winners kept <b>${pctTxt(q.winners.captured)}</b> of their best move.` : '';
    const row = (label, value, note, tone) => `<div class="xrow"><span>${label}</span><b class="num ${tone || ''}">${value}</b><small>${note}</small></div>`;
    el.innerHTML = [
      row('Move kept on winners', pctTxt(q.winners.captured), q.winners.count ? `average of ${plural(q.winners.count, 'winner')}; under 50% means exits are early` : 'no winners tracked', q.winners.captured !== null && q.winners.captured < 0.5 ? 'loss' : ''),
      row('Green, then closed red', String(q.gaveBack.count), q.gaveBack.count ? `trades that were 1R up and still lost · ${money(q.gaveBack.net)}` : 'none: good trade management', q.gaveBack.count ? 'loss' : ''),
      row('Heat on losers', q.losers.maeR === null ? '—' : `${q.losers.maeR.toFixed(2)}R`, q.losers.count ? `${plural(q.losers.beyond, 'loser')} went past the stop` : 'needs a stop on losing trades', q.losers.beyond ? 'loss' : ''),
    ].join('') + `<p class="muted small">${plural(q.tracked, 'trade')} of ${list.length} have MAE and MFE.</p>`;
  }

  // ---------------------------------------------------------------- plan, lockout, weekly review
  function renderPlan() {
    const el = $('#plan');
    const d = todayStr();
    const plan = S.plans[d];
    const rule = S.reviews[prevWeekStart()] && S.reviews[prevWeekStart()].rule ? S.reviews[prevWeekStart()].rule.trim() : '';
    const ruleLine = rule ? `<p class="week-rule"><span>This week's rule</span>${esc(rule)}</p>` : '';
    if (!plan) {
      el.innerHTML = `<div class="plan-h"><div><h2>Plan for today</h2><p class="muted">Before the open: set your max trades, the setups you'll take and check your rules.</p></div><button class="btn primary" type="button" data-act="plan">Set today's plan</button></div>${ruleLine}`;
      return;
    }
    const n = todayTrades().length;
    const rules = (S.settings.rules || []).length ? S.settings.rules : Object.keys(plan.rules || {});
    const checked = rules.filter((r) => plan.rules && plan.rules[r]).length;
    const max = plan.maxTrades || 0;
    const pips = max ? Array.from({ length: Math.max(max, n) }, (_, i) => `<i class="${i < n ? (i < max ? 'on' : 'over') : ''}"></i>`).join('') : '';
    el.innerHTML = `
      <div class="plan-h"><h2>Plan for today</h2><button class="btn quiet" type="button" data-act="plan">Edit plan</button></div>
      ${ruleLine}
      <div class="plan-grid">
        <div><span>Trades</span><b class="num ${max && n >= max ? 'warn-t' : ''}">${n} / ${max || '∞'}</b>${pips ? `<div class="pips" aria-hidden="true">${pips}</div>` : ''}</div>
        <div><span>Allowed setups</span><p>${plan.setups && plan.setups.length ? plan.setups.map(esc).join(', ') : 'Any setup'}</p></div>
        <div><span>Rules checked</span><b class="num">${checked} / ${rules.length}</b></div>
      </div>
      ${plan.note ? `<p class="plan-note">${esc(plan.note)}</p>` : ''}
      ${rules.length ? `<ul class="checklist">${rules.map((r, i) => `<li><label for="rule-${i}"><input type="checkbox" id="rule-${i}" data-rule="${esc(r)}" ${plan.rules && plan.rules[r] ? 'checked' : ''}><span>${esc(r)}</span></label></li>`).join('')}</ul>` : ''}`;
  }

  function showPlanSheet() {
    const d = todayStr();
    const plan = S.plans[d] || { maxTrades: 3, setups: [], rules: {}, note: '' };
    const setups = [...new Set([...S.settings.strategies])];
    const rules = S.settings.rules || [];
    openSheet('plan', `Plan for ${fmtDay(d, { weekday: 'long', month: 'short', day: 'numeric' })}`, `
      <form id="plan-form" class="stack" novalidate>
        <div class="f-grid"><div class="f"><label for="pl-max">Max trades today</label><input id="pl-max" class="field num" inputmode="numeric" value="${esc(plan.maxTrades || '')}" placeholder="No limit" autofocus></div>
        <div class="f"><span class="lbl">Daily loss limit</span><p class="num" style="padding:10px 0">${M.num(S.settings.dailyLossLimit) > 0 ? money(S.settings.dailyLossLimit, false) : 'Off (set in Settings)'}</p></div></div>
        <div class="f"><span class="lbl">Setups you'll take today</span><div class="chips">${setups.map((x) => `<button type="button" class="chip" data-plan-setup="${esc(x)}" aria-pressed="${(plan.setups || []).includes(x)}">${esc(x)}</button>`).join('')}</div><small class="hint">Leave all off to allow any setup. Trades outside this list are marked as breaking the plan.</small></div>
        <div class="f"><span class="lbl">Rules check</span>${rules.length ? `<ul class="checklist">${rules.map((r, i) => `<li><label for="pl-rule-${i}"><input type="checkbox" id="pl-rule-${i}" data-plan-rule="${esc(r)}" ${plan.rules && plan.rules[r] ? 'checked' : ''}><span>${esc(r)}</span></label></li>`).join('')}</ul>` : '<p class="muted small">Add your trading rules in Settings.</p>'}</div>
        <div class="f"><label for="pl-note">Bias and key levels</label><textarea id="pl-note" class="field" rows="3" placeholder="e.g. Above overnight high = long bias. Levels: 21,040 / 20,980">${esc(plan.note || '')}</textarea></div>
      </form>`,
      `${S.plans[d] ? '<button class="btn danger" type="button" data-act="clear-plan">Remove plan</button><span class="spacer"></span>' : ''}<button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary" type="button" data-act="save-plan">Save plan</button>`);
  }
  function savePlanSheet() {
    const max = parseInt($('#pl-max').value, 10);
    const rules = {};
    $$('[data-plan-rule]').forEach((c) => { rules[c.dataset.planRule] = c.checked; });
    S.plans[todayStr()] = {
      maxTrades: Number.isFinite(max) && max > 0 ? max : 0,
      setups: $$('[data-plan-setup][aria-pressed="true"]').map((b) => b.dataset.planSetup),
      rules, note: $('#pl-note').value.trim(), savedAt: new Date().toISOString(),
    };
    savePlans(); closeSheet(); render(); toast('Plan saved. Trade it, not your feelings.');
  }

  function showGate(lk) {
    openSheet('gate', 'Done for today', `
      <div class="gate"><svg class="icon"><use href="#i-lock"/></svg><p>${esc(lk.reason)}</p></div>
      <p class="muted">Your rules say stop here. Close the platform and review today instead.</p>
      <p class="muted">If you already took a trade, log it so your journal stays honest. It will be marked as breaking your plan.</p>`,
      `<button class="btn" type="button" data-act="today-journal">Write today's journal</button><span class="spacer"></span><button class="btn danger" type="button" data-act="log-anyway">I already took it, log it</button>`);
  }

  function renderReviewForm() {
    const el = $('#ins-review');
    if (S.period !== 7) {
      const past = Object.entries(S.reviews).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 8);
      el.innerHTML = past.length ? `<div class="past-reviews"><p class="lbl-s">Your weekly rules</p><ul class="hist-list">${past.map(([wk, r]) => `<li><span class="num">${esc(fmtDay(wk, { month: 'short', day: 'numeric' }))}</span>${esc(r.rule || r.cut || r.worked || '')}</li>`).join('')}</ul></div>` : '';
      return;
    }
    const wk = weekStart();
    const r = S.reviews[wk] || {};
    el.innerHTML = `
      <form class="review-form" id="rv-form" novalidate>
        <div class="f"><label for="rv-worked">What worked this week?</label><textarea id="rv-worked" class="field" rows="2" placeholder="Setups, times or habits to keep">${esc(r.worked || '')}</textarea></div>
        <div class="f"><label for="rv-cut">What should you cut?</label><textarea id="rv-cut" class="field" rows="2" placeholder="The setup, time or behaviour that cost you">${esc(r.cut || '')}</textarea></div>
        <div class="f"><label for="rv-rule">One rule for next week</label><input id="rv-rule" class="field" maxlength="140" placeholder="It shows on Today all next week" value="${esc(r.rule || '')}"></div>
        <div class="btn-row"><button class="btn primary" type="button" data-act="save-review">Save review</button><span class="muted small">${r.savedAt ? `Saved ${esc(fmtStamp(r.savedAt))}` : ''}</span></div>
      </form>`;
  }
  function saveReview() {
    const r = { worked: $('#rv-worked').value.trim(), cut: $('#rv-cut').value.trim(), rule: $('#rv-rule').value.trim(), savedAt: new Date().toISOString() };
    if (!r.worked && !r.cut && !r.rule) { toast('Answer at least one question first.'); return; }
    S.reviews[weekStart()] = r;
    if (!saveReviews()) { toast('Could not save. Browser storage is full.', 'warn'); return; }
    renderInsights();
    toast(r.rule ? 'Review saved. Your rule shows on Today next week.' : 'Review saved');
  }

  // ---------------------------------------------------------------- routing
  const VIEWS = ['today', 'journal', 'calendar', 'insights'];
  function render() {
    $('#acct-name').textContent = S.settings.accountName || 'Main account';
    $('#acct-bal').textContent = money(viewBalance(), false);
    $('#acct-chip-name').textContent = S.settings.accountName || 'Main account';
    $$('[data-act="accounts"]').forEach((b) => b.setAttribute('aria-label', `Account: ${S.settings.accountName}. Switch or add accounts`));
    renderSampleNote();
    if (S.view === 'today') renderToday();
    else if (S.view === 'journal') renderJournal();
    else if (S.view === 'calendar') renderCalendar();
    else if (S.view === 'insights') renderInsights();
  }
  function setView(v) {
    if (!VIEWS.includes(v)) v = 'today';
    if (v !== 'journal') S.sel = null;
    S.view = v;
    $$('.view').forEach((s) => s.classList.toggle('on', s.dataset.view === v));
    $$('[data-nav]').forEach((a) => (a.dataset.nav === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    $('#pane').scrollTop = 0;
    placeNavPill();
    render();
  }

  /** Slide the sidebar's selection pill (and the phone tab bar's) under the current item. */
  let pillPlaced = false, tabPlaced = false;
  function placeNavPill() {
    placeTabPill();
    const pill = $('.nav-pill');
    const item = $('.nav a[aria-current="page"]');
    if (!pill || !item || !item.offsetParent) return;
    if (!pillPlaced) pill.classList.add('instant');
    pill.style.setProperty('--pill-y', `${item.offsetTop}px`);
    pill.style.height = `${item.offsetHeight}px`;
    pill.classList.add('ready');
    if (!pillPlaced) { void pill.offsetHeight; pill.classList.remove('instant'); pillPlaced = true; }
  }

  function placeTabPill() {
    const pill = $('.tab-pill');
    const item = $('.tabbar a[aria-current="page"]');
    if (!pill || !item || !item.offsetParent) { tabPlaced = false; return; }
    if (!tabPlaced) pill.classList.add('instant');
    pill.style.setProperty('--pill-x', `${item.offsetLeft}px`);
    pill.style.top = `${item.offsetTop}px`;
    pill.style.width = `${item.offsetWidth}px`;
    pill.style.height = `${item.offsetHeight}px`;
    pill.classList.add('ready');
    if (!tabPlaced) { void pill.offsetHeight; pill.classList.remove('instant'); tabPlaced = true; }
  }

  // ---------------------------------------------------------------- sheet
  let lastFocus = null;
  function openSheet(name, title, body, foot) {
    S.sheet = name;
    $('#sheet-title').textContent = title;
    $('#sheet-body').innerHTML = body;
    $('#sheet-foot').innerHTML = foot || '';
    $('#sheet-body').scrollTop = 0;
    if (!$('#sheet').classList.contains('open')) lastFocus = document.activeElement;
    $('#sheet').classList.add('open'); $('#sheet').setAttribute('aria-hidden', 'false'); $('#sheet').inert = false;
    ['#pane', '.dock', '.rail'].forEach((s) => $(s).classList.add('dimmed'));
    $('#scrim').classList.add('on');
    Glass.setSheet(true);
    // Snapshot after the opener finishes filling the form (it sets defaults synchronously).
    sheetSnapshot = null;
    setTimeout(() => { sheetSnapshot = sheetState(); }, 0);
    // Focus goes into the panel. Without a field to type in, mouse and shortcut users get the
    // panel itself (no ring on the close button); Tab users land on the close button.
    setTimeout(() => {
      const f = $('#sheet-body [autofocus]') || (inputMode === 'keyboard' ? $('#sheet [data-act="close"]') : $('#sheet'));
      if (f) f.focus({ preventScroll: true });
    }, 60);
  }

  /** What the person has entered in the panel: field values plus toggled chips. */
  let sheetSnapshot = null;
  function sheetState() {
    const body = $('#sheet-body');
    const fields = $$('input, textarea, select', body).map((el) => (el.type === 'checkbox' ? el.checked : el.type === 'file' ? '' : el.value));
    const toggles = $$('[aria-pressed]', body).map((el) => el.getAttribute('aria-pressed'));
    return JSON.stringify([fields, toggles, S.sheet === 'log' ? form.shot : S.sheet === 'playbook' ? pb.shot : null]);
  }
  /** Close from outside the panel (backdrop click or Esc). Asks first if there are unsaved edits. */
  function requestCloseSheet() {
    if (!$('#sheet').classList.contains('open')) return;
    if ($('#cf-ok')) { closeSheet(); return; }   // already asking: a second outside click closes
    const dirty = sheetSnapshot !== null && sheetState() !== sheetSnapshot && ['log', 'plan', 'settings', 'day', 'import', 'goals', 'playbook', 'accounts'].includes(S.sheet);
    if (!dirty) { closeSheet(); return; }
    confirmInSheet('Discard your changes?', 'Discard', closeSheet);
  }
  function closeSheet() {
    if (!$('#sheet').classList.contains('open')) return;
    S.sheet = null;
    if ($('#sheet').contains(document.activeElement)) document.activeElement.blur();
    $('#sheet').classList.remove('open'); $('#sheet').setAttribute('aria-hidden', 'true'); $('#sheet').inert = true;
    $('#scrim').classList.remove('on');
    sheetSnapshot = null;
    ['#pane', '.dock', '.rail'].forEach((s) => $(s).classList.remove('dimmed'));
    Glass.setSheet(false);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  /** Inline confirmation in the sheet footer (the viewer blocks window.confirm). */
  function confirmInSheet(message, okLabel, onOk) {
    const foot = $('#sheet-foot');
    const prev = foot.innerHTML;
    foot.innerHTML = `<span class="confirm-msg">${esc(message)}</span><button class="btn" type="button" id="cf-cancel">Cancel</button><button class="btn danger-solid" type="button" id="cf-ok">${esc(okLabel)}</button>`;
    $('#cf-cancel').onclick = () => { foot.innerHTML = prev; };
    $('#cf-ok').onclick = onOk;
    $('#cf-cancel').focus();
  }

  let toastTimer;
  function toast(msg, tone, action) {
    const el = $('#toast');
    $('#toast-msg').textContent = msg;
    const btn = $('#toast-action');
    btn.hidden = !action;
    btn.onclick = null;
    btn.textContent = '';
    if (action) {
      btn.textContent = action.label;
      btn.onclick = () => { el.classList.remove('show', 'has-action'); action.run(); };
    }
    el.className = `toast show${tone ? ` ${tone}` : ''}${action ? ' has-action' : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show', 'has-action'), action ? 6500 : tone === 'warn' ? 5200 : 2800);
  }
  /** "+$2.1k" style for tight spaces (calendar cells on phones). */
  function compact(n) {
    const a = Math.abs(n);
    const body = a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : a.toFixed(0);
    return `${n > 0 ? '+' : n < 0 ? '−' : ''}$${body}`;
  }
  /** Show the sample-data notice while any sample trades remain. */
  /**
   * First-visit checklist on Today. It replaces the bare sample-trade notice
   * there, ticks itself off as the person uses the app, and disappears when
   * every step is done or they hide it. Other pages keep the short notice.
   */
  function onboardSteps() {
    const hasSamples = S.trades.some((t) => String(t.id).startsWith('demo-'));
    const ob = S.settings.onboard || {};
    return [
      { done: S.trades.some((t) => !String(t.id).startsWith('demo-')), title: 'Log your first trade', sub: 'Or bring in your history from a broker CSV.',
        btns: [['log', 'Log trade', 'primary', 'N'], ['import', 'Import CSV', '', 'I']] },
      { done: !!ob.rules, title: 'Set your loss limit and rules', sub: 'Daily loss limit, risk per trade and prop firm rules.', btns: [['settings', 'Open Settings', '', ',']] },
      { done: Object.keys(S.plans).length > 0, title: 'Plan your day', sub: 'Max trades, the setups you allow and a rules checklist.', btns: [['plan', 'Plan today', '', 'P']] },
      { done: !hasSamples, title: 'Clear the sample trades', sub: 'They show how the journal works. Remove them when you are ready.', btns: [['remove-samples', 'Remove samples', '', '']] },
    ];
  }
  const realTrades = () => S._all.filter((t) => !String(t.id).startsWith('demo-'));

  /**
   * Everything lives in this browser, so remind people to export a backup:
   * once they have 5+ real trades, when 30 days or 50 trades have passed since
   * the last backup (or since their first trade). At most one reminder a day.
   */
  function backupDue() {
    const real = realTrades();
    if (real.length < 5) return null;
    const last = S.settings.backup;
    const fresh = last ? real.length - last.count : real.length;
    const from = last ? last.at : real.reduce((a, t) => (t.date < a ? t.date : a), todayStr());
    const days = Math.round((pdate(todayStr()) - pdate(from)) / 864e5);
    if (fresh <= 0 || (days < 30 && fresh < 50)) return null;
    return { fresh, days, never: !last };
  }
  function maybeRemindBackup() {
    const due = backupDue();
    if (!due || S.settings.backupNudged === todayStr()) return;
    S.settings.backupNudged = todayStr(); persistSettings();
    const msg = due.never
      ? `Your journal lives only in this browser. Export a backup of your ${plural(due.fresh, 'trade')}.`
      : `${plural(due.fresh, 'trade')} since your last backup, ${due.days} days ago.`;
    setTimeout(() => toast(msg, null, { label: 'Export backup', run: () => actions.backup() }), 1600);
  }
  function backupStatus() {
    const last = S.settings.backup;
    if (!last) return 'No backup yet.';
    return `Last backup: ${fmtDay(last.at, { month: 'short', day: 'numeric', year: 'numeric' })}${realTrades().length > last.count ? ` · ${plural(realTrades().length - last.count, 'trade')} since` : ''}.`;
  }

  function renderSampleNote() {
    const hasSamples = S.trades.some((t) => String(t.id).startsWith('demo-'));
    const steps = onboardSteps();
    const left = steps.filter((s) => !s.done).length;
    const showWelcome = !(S.settings.onboard || {}).hidden && left > 0;
    const w = $('#welcome');
    w.hidden = !showWelcome;
    if (showWelcome) {
      $('#w-count').textContent = `${steps.length - left} of ${steps.length} done.`;
      $('#w-steps').innerHTML = steps.map((s) => `<li class="${s.done ? 'done' : ''}">
        <span class="step-mark" aria-hidden="true">${s.done ? '<svg class="icon"><use href="#i-check"/></svg>' : ''}</span>
        <div class="step-text"><b>${s.title}</b><span>${s.done ? 'Done' : s.sub}</span></div>
        ${s.done ? '' : `<div class="step-btns">${s.btns.map(([act, label, tone, key]) => `<button class="btn ${tone}" type="button" data-act="${act}"${key ? ` aria-keyshortcuts="${key === ',' ? 'Comma' : key}"` : ''}>${label}</button>`).join('')}</div>`}
      </li>`).join('');
    }
    // The short notice stays for the other pages, and on Today once the checklist is hidden.
    $('#sample-note').hidden = !hasSamples || (showWelcome && S.view === 'today');
  }

  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // ---------------------------------------------------------------- trade detail
  function findTrade(id) { return S.trades.find((t) => String(t.id) === String(id)); }

  function showTrade(id) {
    const t = findTrade(id); if (!t) return;
    const pts = M.pointDiff(t.direction, t.entry, t.exit);
    const stop = t.riskMode === 'price' && Number.isFinite(t.riskValue) ? t.riskValue.toFixed(2) : '—';
    openSheet('trade', `${t.ticker} · ${sideLabel(t.direction)}`, `
      <div><p class="muted">${esc(fmtDay(t.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))} at ${esc(t.time)}</p>
      <div class="big-pl ${cls(t.pnl)}">${money(t.pnl)}</div><p class="num muted">${fR(t.rMultiple)}${t.riskDollars ? ` · risked ${money(t.riskDollars, false)}` : ''}</p></div>
      <div class="chips">${multiAcct() ? `<span class="chip static">${esc(acctName(acctOf(t)))}</span>` : ''}${(() => { const g = gradeOf(t); return g ? `<span class="chip static">Grade ${esc(g.grade)}${g.auto ? ' · auto' : ''}</span>` : ''; })()}<button type="button" class="chip" data-act="playbook" data-setup="${esc(t.setup)}" aria-label="${esc(t.setup)}: open playbook page">${esc(t.setup)}</button><span class="chip static">${esc(t.emotion)}</span>${t.planStatus ? `<span class="chip static${t.planStatus === 'broke' ? ' bad' : ''}">${t.planStatus === 'broke' ? 'Broke plan' : 'Followed plan'}</span>` : ''}${(t.mistakes || []).map((m) => `<span class="chip static bad">${esc(m)}</span>`).join('')}</div>
      ${(() => {
        const g = gradeOf(t);
        if (!g || !g.info) return '';
        const i = g.info;
        const head = g.auto ? `Automatic grade ${i.grade} · ${i.score}/100` : i.grade === t.grade ? `You graded ${t.grade}; the rules agree (${i.score}/100)` : `You graded ${t.grade}; the rules say ${i.grade} (${i.score}/100)`;
        return `<div class="auto-why"><p class="lbl-s">${esc(head)}</p>${i.reasons.length ? `<ul>${i.reasons.map((r) => `<li><span>${esc(r.text)}</span><b class="num">−${r.pts}</b></li>`).join('')}</ul>` : `<p class="muted small">${i.partial ? 'No problems found in what an import can show: plan, loss limit, size and mistakes.' : 'Followed the plan, sized normally, stop in place, no mistakes tagged.'}</p>`}${i.partial ? '<p class="muted small">Imported trade: stop, setup and mindset weren\'t checked. Edit it to add them.</p>' : ''}</div>`;
      })()}
      <div class="dl">
        <div><span>Entry</span><b>${M.num(t.entry).toFixed(2)}</b></div><div><span>Exit</span><b>${M.num(t.exit).toFixed(2)}</b></div><div><span>Stop</span><b>${stop}</b></div>
        <div><span>Size</span><b>${esc(t.units)}${t.multiplier > 1 ? ` × ${esc(t.multiplier)}` : ''}</b></div><div><span>Points</span><b>${pts >= 0 ? '+' : ''}${r2(pts)}</b></div><div><span>Fees</span><b>${money(M.num(t.fees), false)}</b></div>
        <div><span>Hold</span><b>${Number.isFinite(t.holdMinutes) ? `${t.holdMinutes}m` : '—'}</b></div>${Number.isFinite(t.mae) || Number.isFinite(t.mfe) ? `<div><span>Most against</span><b>${Number.isFinite(t.mae) ? `−${esc(t.mae)} pts` : '—'}</b></div><div><span>Most in favour</span><b>${Number.isFinite(t.mfe) ? `+${esc(t.mfe)} pts` : '—'}</b></div>` : ''}<div><span>Type</span><b>${esc((t.assetClass || 'STOCK').toLowerCase())}</b></div>
      </div>
      ${t.notes ? `<div><p class="lbl-s">Notes</p><p class="note">${esc(t.notes)}</p></div>` : ''}
      ${t.screenshot ? `<div><p class="lbl-s">Chart</p><button type="button" class="shot-full" data-act="zoom" aria-label="Enlarge chart screenshot"><img src="${esc(t.screenshot)}" alt="Chart screenshot for this ${esc(t.ticker)} trade"></button></div>` : ''}
      ${t.createdAt || (t.history && t.history.length) ? `<div><p class="lbl-s">History${t.history && t.history.length ? ` · edited ${plural(t.history.length, 'time')}` : ''}</p><ul class="hist-list">
        ${t.createdAt ? `<li><span class="num">${esc(fmtStamp(t.createdAt))}</span>Logged</li>` : ''}
        ${(t.history || []).map((h) => `<li><span class="num">${esc(fmtStamp(h.at))}</span>${h.changes.map((c) => esc(describeChange(c))).join(' · ')}</li>`).join('')}
      </ul></div>` : ''}`,
      `<button class="btn danger" type="button" data-act="delete" data-id="${esc(t.id)}">Delete</button><span class="spacer"></span><button class="btn" type="button" data-act="share" data-kind="trade" data-id="${esc(t.id)}">Share</button><button class="btn" type="button" data-act="duplicate" data-id="${esc(t.id)}">Duplicate</button><button class="btn primary" type="button" data-act="edit" data-id="${esc(t.id)}">Edit</button>`);
  }

  // ---------------------------------------------------------------- log / edit form
  const form = { side: 'LONG', asset: 'STOCK', assetAuto: false, mood: 'Focused', mistakes: new Set(), shot: null, riskMode: 'price' };

  function showLog(trade, opts = {}) {
    const editing = !!trade && !opts.duplicate;
    form.side = trade ? trade.direction : 'LONG';
    form.asset = trade ? trade.assetClass || (trade.multiplier > 1 ? 'FUTURES' : 'STOCK') : 'STOCK';
    form.assetAuto = false;
    form.mood = trade ? trade.emotion : 'Focused';
    form.mistakes = new Set(trade && !opts.duplicate ? trade.mistakes || [] : []);
    form.shot = trade && !opts.duplicate ? trade.screenshot || null : null;
    form.riskMode = trade && trade.riskMode ? trade.riskMode : 'price';
    form.plan = editing ? trade.planStatus || null : opts.forceBroke ? 'broke' : null;
    form.planTouched = editing ? !!trade.planStatus : !!opts.forceBroke;
    form.forceBroke = !!opts.forceBroke;
    form.editingId = editing ? trade.id : null;
    form.grade = editing ? trade.grade || null : null;
    form.touched = new Set();
    const now = new Date();
    const v = (x) => (x === null || x === undefined || Number.isNaN(x) ? '' : esc(x));
    const date = editing ? trade.date : opts.date || todayStr();
    const time = trade ? trade.time : `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const mult = trade && trade.multiplier > 1 ? trade.multiplier : S.settings.defaultMultiplier;
    const setups = [...new Set([...S.settings.strategies, ...S.trades.map((t) => t.setup)])].filter(Boolean);
    const moods = [...new Set([...MOODS, form.mood])];
    const tags = [...new Set([...S.settings.mistakeTags, ...form.mistakes])];

    openSheet('log', editing ? `Edit ${trade.ticker} trade` : opts.duplicate ? `Duplicate ${trade.ticker} trade` : 'Log trade', `
      <form id="log-form" class="stack" novalidate>
        <input type="hidden" id="lf-id" value="${editing ? esc(trade.id) : ''}">
        ${trade ? '' : `<div class="f quick"><label for="lf-quick">Quick entry</label><input id="lf-quick" class="field num" autocomplete="off" spellcheck="false" placeholder="NQ short 21040 21010 2 stop 21050" autofocus><small class="hint" id="lf-quick-hint">Type the whole trade on one line and press Enter, or use the fields below.</small></div>`}
        <div class="f-grid">
          <div class="f"><label for="lf-sym">Symbol</label><input id="lf-sym" class="field num upper" autocomplete="off" placeholder="NQ" value="${trade ? esc(trade.ticker) : ''}"></div>
          <div class="f"><span class="lbl" id="lf-side-l">Side</span><div class="seg full" role="group" aria-labelledby="lf-side-l"><button type="button" data-side="LONG" aria-pressed="${form.side === 'LONG'}">Long</button><button type="button" data-side="SHORT" aria-pressed="${form.side === 'SHORT'}">Short</button></div></div>
        </div>
        <div class="f-grid three">
          <div class="f"><label for="lf-entry">Entry</label><input id="lf-entry" class="field num" inputmode="decimal" placeholder="0.00" value="${trade ? v(trade.entry) : ''}" ${trade ? 'autofocus' : ''}></div>
          <div class="f"><label for="lf-exit">Exit</label><input id="lf-exit" class="field num" inputmode="decimal" placeholder="0.00" value="${trade ? v(trade.exit) : ''}"></div>
          <div class="f"><label for="lf-size">Size</label><input id="lf-size" class="field num" inputmode="decimal" placeholder="100" value="${trade ? v(trade.units) : ''}"><button type="button" class="size-link" data-act="calc-from-log">Size calculator</button></div>
        </div>
        <div class="preview"><div><span>Estimated P&amp;L</span><small id="lf-hint"></small></div><b id="lf-prev">$0.00</b></div>
        <p class="lf-warn" id="lf-warn" role="status" hidden></p>
        <div class="f"><span class="lbl" id="lf-plan-l">Plan</span>
          <div class="seg full" role="group" aria-labelledby="lf-plan-l"><button type="button" data-plan="followed" aria-pressed="false">Followed plan</button><button type="button" data-plan="broke" aria-pressed="false">Broke plan</button></div>
          <small class="hint" id="lf-plan-hint"></small></div>
        <div class="f-grid">
          <div class="f"><span class="lbl" id="lf-grade-l">Grade</span>
            <div class="seg full grades" role="group" aria-labelledby="lf-grade-l" aria-describedby="lf-grade-hint">${GRADES.map((g) => `<button type="button" data-grade="${g}" aria-pressed="${form.grade === g}" aria-label="Grade ${g}: ${GRADE_HELP[g]}">${g}</button>`).join('')}</div>
            <small class="hint" id="lf-grade-hint">${form.grade ? GRADE_HELP[form.grade] : `${GRADE_NOTE} Optional.`}</small></div>
          ${multiAcct() ? `<div class="f"><label for="lf-acct">Account</label><select id="lf-acct" class="field">${accounts().map((a) => `<option value="${esc(a.id)}"${a.id === (trade && !opts.duplicate ? acctOf(trade) : trade ? acctOf(trade) : newTradeAcct()) ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>` : ''}
        </div>
        <details class="more" id="lf-more" ${editing ? 'open' : ''}><summary><svg class="icon"><use href="#i-chev"/></svg>More details</summary>
          <div>
            <div class="f"><span class="lbl" id="lf-type-l">Type</span>
              <div class="seg full" role="group" aria-labelledby="lf-type-l">
                <button type="button" data-asset="STOCK" aria-pressed="${form.asset === 'STOCK'}">Stock / ETF</button>
                <button type="button" data-asset="FUTURES" aria-pressed="${form.asset === 'FUTURES'}">Futures</button>
                <button type="button" data-asset="OPTIONS" aria-pressed="${form.asset === 'OPTIONS'}">Options ×100</button>
              </div>
            </div>
            <div class="f-grid">
              <div class="f" id="lf-mult-f"><label for="lf-mult">$ per point</label><input id="lf-mult" class="field num" inputmode="decimal" value="${esc(mult)}"></div>
              <div class="f"><label for="lf-riskmode">Risk input</label><select id="lf-riskmode" class="field">${Object.entries(RISK_LABEL).map(([k, l]) => `<option value="${k}"${k === form.riskMode ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
              <div class="f"><label for="lf-risk" id="lf-risk-l">${RISK_LABEL[form.riskMode]}</label><input id="lf-risk" class="field num" inputmode="decimal" placeholder="Optional" value="${trade ? v(trade.riskValue) : ''}"></div>
              <div class="f"><label for="lf-fees">Fees</label><input id="lf-fees" class="field num" inputmode="decimal" value="${trade ? v(trade.fees) : esc(S.settings.defaultFees || 0)}"></div>
              <div class="f"><label for="lf-mae">Most against (pts)</label><input id="lf-mae" class="field num" inputmode="decimal" placeholder="Optional" value="${trade && Number.isFinite(trade.mae) ? esc(trade.mae) : ''}"></div>
              <div class="f"><label for="lf-mfe">Most in favour (pts)</label><input id="lf-mfe" class="field num" inputmode="decimal" placeholder="Optional" value="${trade && Number.isFinite(trade.mfe) ? esc(trade.mfe) : ''}"></div>
              <div class="f"><label for="lf-hold">Hold (min)</label><input id="lf-hold" class="field num" inputmode="numeric" placeholder="15" value="${trade ? v(trade.holdMinutes) : ''}"></div>
              <div class="f"><label for="lf-setup">Setup</label><input id="lf-setup" class="field" list="lf-setups" placeholder="Choose or type" value="${esc(trade ? trade.setup : setups[0] || '')}"><datalist id="lf-setups">${setups.map((s) => `<option value="${esc(s)}"></option>`).join('')}</datalist></div>
              <div class="f"><label for="lf-date">Date</label><input id="lf-date" class="field num" type="date" value="${esc(date)}"></div>
              <div class="f"><label for="lf-time">Time</label><input id="lf-time" class="field num" type="time" value="${esc(time)}"></div>
            </div>
            <div class="f"><span class="lbl">Mindset</span><div class="chips">${moods.map((m) => `<button type="button" class="chip" data-mood="${esc(m)}" aria-pressed="${m === form.mood}">${esc(m)}</button>`).join('')}</div></div>
            <div class="f"><span class="lbl">Mistakes</span><div class="chips">${tags.map((m) => `<button type="button" class="chip bad" data-mistake="${esc(m)}" aria-pressed="${form.mistakes.has(m)}">${esc(m)}</button>`).join('')}</div></div>
            <div class="f"><span class="lbl">Chart screenshot</span>
              <div class="shot-row">
                <label class="drop" id="lf-drop" for="lf-shot"><svg class="icon"><use href="#i-image"/></svg><span id="lf-shot-name">Drop, paste or choose an image</span></label>
                <input type="file" id="lf-shot" accept="image/*" hidden>
                <div class="shot-thumb" id="lf-thumb" ${form.shot ? '' : 'hidden'}><img id="lf-thumb-img" src="${form.shot ? esc(form.shot) : ''}" alt="Attached chart screenshot"><button type="button" data-act="remove-shot" aria-label="Remove screenshot"><svg class="icon"><use href="#i-close"/></svg></button></div>
              </div>
            </div>
            <div class="f"><label for="lf-notes">Notes</label><textarea id="lf-notes" class="field" rows="3" placeholder="Why you took it, what you'd repeat">${trade && !opts.duplicate ? esc(trade.notes || '') : ''}</textarea></div>
          </div>
        </details>
        <p class="err" id="lf-err" role="alert" hidden></p>
        <button type="submit" hidden></button>
      </form>`,
      `<button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary" type="button" data-act="save">${editing ? 'Update trade' : 'Save trade'}</button>`);

    const f = $('#log-form');
    f.addEventListener('input', (e) => {
      if (e.target.id === 'lf-quick') { applyQuick(); return; }
      if (e.target.id) form.touched.add(e.target.id);
      if (e.target.id === 'lf-sym') { autoAsset(); applyPrefs(); }
      preview(); syncPlan();
    });
    f.addEventListener('submit', (e) => { e.preventDefault(); saveTrade(); });
    $('#lf-riskmode').addEventListener('change', (e) => { form.riskMode = e.target.value; $('#lf-risk-l').textContent = RISK_LABEL[form.riskMode]; preview(); syncAutoGrade(); });
    $('#lf-shot').addEventListener('change', (e) => attachImage(e.target.files[0]));
    const drop = $('#lf-drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => { const file = e.dataTransfer.files[0]; if (file) attachImage(file); });
    syncAsset();
    if (opts.prefill) applyPrefill(opts.prefill);
    preview();
    syncPlan();
  }

  /** Fill a new trade from the size calculator. */
  function applyPrefill(pre) {
    $('#lf-sym').value = pre.ticker || '';
    $('#lf-entry').value = pre.entry || '';
    $('#lf-size').value = pre.units || '';
    form.touched.add('lf-size');
    if (pre.direction) { form.side = pre.direction; $$('[data-side]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.side === pre.direction)); }
    if (pre.multiplier > 1) { form.asset = pre.multiplier === 100 && !Csv.futuresRoot(pre.ticker) ? 'OPTIONS' : 'FUTURES'; $('#lf-mult').value = pre.multiplier; syncAsset(); }
    if (pre.stop) { form.riskMode = 'price'; $('#lf-riskmode').value = 'price'; $('#lf-risk-l').textContent = RISK_LABEL.price; $('#lf-risk').value = pre.stop; $('#lf-more').open = true; }
    const q = $('#lf-quick'); if (q) q.value = '';
    $('#lf-quick-hint') && ($('#lf-quick-hint').textContent = 'Filled in from the size calculator. Add the exit price when you close the trade.');
    setTimeout(() => $('#lf-exit').focus(), 70);
  }

  // ---------- release 2: plan status, quick entry, per-symbol memory ----------
  /** Grade the trade being typed against the same rules, and show it next to the A/B/C buttons. */
  function syncAutoGrade() {
    const hint = $('#lf-grade-hint');
    if (!hint) return;
    const base = draft();
    const ok = [base.entry, base.exit, base.units].every((x) => x > 0);
    let info = null;
    if (autoOn() && ok) {
      const net = M.netPnl(base);
      const { risk, r } = riskFor(base, net);
      const d = {
        id: '__draft', date: $('#lf-date').value || todayStr(), time: $('#lf-time').value || '23:59', ticker: $('#lf-sym').value.trim().toUpperCase(),
        units: base.units, pnl: net, riskDollars: risk ? risk.dollarRisk : null, rMultiple: r, planStatus: form.plan || null,
        mistakes: [...form.mistakes], emotion: form.mood, setup: $('#lf-setup').value.trim() || 'Unspecified',
      };
      info = M.autoGrades([...S.trades.filter((t) => t.id !== form.editingId), d], gradeOpts()).get('__draft');
    }
    $$('[data-grade]').forEach((x) => x.classList.toggle('suggested', !form.grade && !!info && x.dataset.grade === info.grade));
    const why = info ? (info.reasons.length ? info.reasons.map((x) => x.text).join(', ') : 'no problems found') : '';
    if (form.grade) hint.textContent = info && info.grade !== form.grade ? `Your grade. The rules say ${info.grade}: ${why}.` : GRADE_HELP[form.grade];
    else hint.textContent = info ? `Auto: ${info.grade} (${info.score}/100), ${why}. Tap a grade to set your own.` : autoOn() ? `${GRADE_NOTE} Graded automatically once entry, exit and size are in.` : `${GRADE_NOTE} Optional.`;
  }

  function syncPlan() {
    const date = $('#lf-date').value || todayStr();
    const sug = suggestPlan(date, $('#lf-setup').value.trim(), form.editingId);
    if (!form.planTouched) form.plan = sug.status;
    $$('[data-plan]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.plan === form.plan));
    $('#lf-plan-hint').textContent = form.forceBroke ? 'Logged after you were done for the day.' : form.planTouched ? (sug.status && sug.status !== form.plan ? `Suggestion was "${sug.status === 'broke' ? 'Broke plan' : 'Followed plan'}": ${sug.why}` : '') : sug.why;
    syncAutoGrade();
  }

  /** "NQ short 21040 21010 2 stop 21050 fees 4.12" -> fields. Order of numbers: entry, exit, size. */
  function parseQuick(text) {
    const toks = String(text).trim().split(/\s+/).filter(Boolean);
    if (!toks.length) return null;
    const out = { sym: toks[0].toUpperCase() };
    const nums = [];
    for (let i = 1; i < toks.length; i++) {
      const t = toks[i].toLowerCase();
      if (/^(long|l|buy|b|bot)$/.test(t)) out.side = 'LONG';
      else if (/^(short|s|sell|sh|sld)$/.test(t)) out.side = 'SHORT';
      else if (/^(stop|sl|stp)$/.test(t) && toks[i + 1]) out.stop = num(toks[++i]);
      else if (/^(fee|fees|comm)$/.test(t) && toks[i + 1]) out.fees = num(toks[++i]);
      else if (/^x\d/.test(t)) out.size = num(t.slice(1));
      else if (/^mae$/.test(t) && toks[i + 1]) out.mae = num(toks[++i]);
      else if (/^mfe$/.test(t) && toks[i + 1]) out.mfe = num(toks[++i]);
      else if (Number.isFinite(num(t))) nums.push(num(t));
    }
    if (nums.length > 0) out.entry = nums[0];
    if (nums.length > 1) out.exit = nums[1];
    if (nums.length > 2 && out.size === undefined) out.size = nums[2];
    return out;
  }
  function applyQuick() {
    const q = parseQuick($('#lf-quick').value);
    const hint = $('#lf-quick-hint');
    if (!q) { hint.textContent = 'Type the whole trade on one line and press Enter, or use the fields below.'; return; }
    $('#lf-sym').value = q.sym;
    if (q.side) { form.side = q.side; $$('[data-side]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.side === q.side)); }
    $('#lf-entry').value = q.entry ?? '';
    $('#lf-exit').value = q.exit ?? '';
    if (q.size !== undefined) { $('#lf-size').value = q.size; form.touched.add('lf-size'); } else if (!form.touched.has('lf-size')) $('#lf-size').value = '';
    if (Number.isFinite(q.stop)) { form.riskMode = 'price'; $('#lf-riskmode').value = 'price'; $('#lf-risk-l').textContent = RISK_LABEL.price; $('#lf-risk').value = q.stop; }
    if (Number.isFinite(q.fees)) $('#lf-fees').value = q.fees;
    if (Number.isFinite(q.mae)) $('#lf-mae').value = q.mae;
    if (Number.isFinite(q.mfe)) $('#lf-mfe').value = q.mfe;
    autoAsset(); applyPrefs(); preview(); syncPlan();
    const parts = [q.sym, q.side ? sideLabel(q.side) : 'side?', q.entry ?? 'entry?', q.exit ?? 'exit?', `size ${$('#lf-size').value || '?'}`];
    if (Number.isFinite(q.stop)) parts.push(`stop ${q.stop}`);
    hint.textContent = `Read as: ${parts.join(' · ')}`;
  }
  /** Re-use the last size, setup and contract settings for a symbol you've traded before. */
  function applyPrefs() {
    if (form.editingId) return;
    const sym = $('#lf-sym').value.trim().toUpperCase();
    const pref = S.prefs[sym];
    if (!pref) return;
    const used = [];
    if (!form.touched.has('lf-size') && !$('#lf-size').value && pref.units) { $('#lf-size').value = pref.units; used.push('size'); }
    if (!form.touched.has('lf-setup') && pref.setup) { $('#lf-setup').value = pref.setup; used.push('setup'); }
    if (pref.asset && !form.assetAuto && form.asset !== pref.asset) { form.asset = pref.asset; syncAsset(); }
    if (pref.asset === 'FUTURES' && pref.multiplier && !form.touched.has('lf-mult')) $('#lf-mult').value = pref.multiplier;
    if (used.length) $('#lf-hint').textContent = `${$('#lf-hint').textContent ? `${$('#lf-hint').textContent} · ` : ''}Using your last ${sym} ${used.join(' and ')}`;
  }

  const TRACKED = [['ticker', 'Symbol'], ['direction', 'Side'], ['date', 'Date'], ['time', 'Time'], ['entry', 'Entry'], ['exit', 'Exit'], ['units', 'Size'],
    ['multiplier', '$/point'], ['fees', 'Fees'], ['riskValue', 'Stop/risk'], ['holdMinutes', 'Hold'], ['mae', 'MAE'], ['mfe', 'MFE'], ['setup', 'Setup'], ['emotion', 'Mindset'],
    ['mistakes', 'Mistakes'], ['planStatus', 'Plan'], ['grade', 'Grade'], ['account', 'Account'], ['notes', 'Notes'], ['screenshot', 'Screenshot'], ['pnl', 'P&L']];
  function diffTrade(a, b) {
    const out = [];
    for (const [k, label] of TRACKED) {
      let x = a[k], y = b[k];
      if (k === 'mistakes') { x = (x || []).join(', '); y = (y || []).join(', '); }
      if (k === 'screenshot') { x = x ? 'attached' : 'none'; y = y ? 'attached' : 'none'; }
      if (String(x ?? '') !== String(y ?? '')) out.push({ field: k, label, from: x ?? '', to: y ?? '' });
    }
    return out;
  }
  function describeChange(c) {
    if (c.field === 'notes') return 'Notes edited';
    if (c.field === 'pnl') return `P&L ${money(+c.from || 0)} → ${money(+c.to || 0)}`;
    if (c.field === 'account') return `Moved from ${acctName(c.from)} to ${acctName(c.to)}`;
    if (c.field === 'grade') return `Grade ${c.from || 'unset'} → ${c.to || 'unset'}`;
    if (c.field === 'planStatus') return `Plan ${c.from || 'unset'} → ${c.to || 'unset'}`;
    return `${c.label} ${c.from === '' ? '—' : c.from} → ${c.to === '' ? '—' : c.to}`;
  }

  /** Typing a known futures root (NQ, MES, CLZ5...) switches the form to futures with the right $/point. */
  function autoAsset() {
    const sym = $('#lf-sym').value.trim();
    const root = Csv.futuresRoot(sym);
    if (root && (form.asset !== 'FUTURES' || form.assetAuto)) {
      form.asset = 'FUTURES'; form.assetAuto = true;
      $('#lf-mult').value = Csv.FUTURES_POINT_VALUE[root];
      syncAsset();
    } else if (!root && form.assetAuto) {
      form.asset = 'STOCK'; form.assetAuto = false; syncAsset();
    }
  }
  function syncAsset() {
    $$('[data-asset]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.asset === form.asset));
    $('#lf-mult-f').hidden = form.asset !== 'FUTURES';
  }
  function multiplier() {
    if (form.asset === 'OPTIONS') return 100;
    if (form.asset === 'FUTURES') { const m = num($('#lf-mult').value); return m > 0 ? m : 1; }
    return 1;
  }
  function draft() {
    return { direction: form.side, entry: num($('#lf-entry').value), exit: num($('#lf-exit').value), units: num($('#lf-size').value), multiplier: multiplier(), fees: num($('#lf-fees').value) || 0 };
  }
  function riskFor(base, net) {
    const rv = num($('#lf-risk').value);
    const risk = M.computeRisk(form.riskMode, rv, base);
    let r = M.computeR(net, risk);
    if (form.riskMode === 'rr' && risk) r = r2(Math.sign(net || 1) * Math.abs(rv));
    return { risk, r, rv };
  }
  function preview() {
    const base = draft(); const el = $('#lf-prev'); const hint = $('#lf-hint');
    hint.textContent = form.asset === 'FUTURES' ? `Futures · $${multiplier()} per point` : form.asset === 'OPTIONS' ? 'Options · ×100 per contract' : '';
    if (![base.entry, base.exit, base.units].every((x) => x > 0)) { el.textContent = '$0.00'; el.className = 'num'; return; }
    const net = M.netPnl(base);
    const { r } = riskFor(base, net);
    el.textContent = `${money(net)}${Number.isFinite(r) ? `  ·  ${fR(r)}` : ''}`;
    el.className = `num ${cls(net)}`;
    ruleWarning(net);
  }

  /** Warn in the log form when this trade would break the daily limit or the prop drawdown. */
  function ruleWarning(net) {
    const w = $('#lf-warn');
    if (!w) return;
    const date = $('#lf-date') ? $('#lf-date').value || todayStr() : todayStr();
    const others = S.trades.filter((t) => t.id !== form.editingId);
    const msgs = [];
    const limit = M.num(S.settings.dailyLossLimit);
    if (limit > 0 && date === todayStr()) {
      const dayNet = others.filter((t) => t.date === date).reduce((a, t) => a + t.pnl, 0) + net;
      if (dayNet <= -limit) msgs.push(`This trade puts today at ${money(r2(dayNet))}, past your ${money(limit, false)} daily loss limit.`);
    }
    if (S.settings.prop && S.settings.prop.on) {
      const before = M.propStatus(others, propRules());
      const after = M.propStatus([...others, { id: '__draft', date, time: $('#lf-time') ? $('#lf-time').value || '23:59' : '23:59', pnl: net }], propRules());
      if (after.breached && !before.breached) msgs.push(`This trade would breach your drawdown threshold of ${money(after.threshold, false)}.`);
      else if (after.status === 'warning' && before.status !== 'warning' && !after.breached) msgs.push(`This trade leaves ${money(after.cushion, false)} of drawdown room.`);
    }
    w.hidden = !msgs.length;
    w.className = `lf-warn${msgs.length && !/breach|past/.test(msgs[0]) ? ' soft' : ''}`;
    w.textContent = msgs.join(' ');
  }

  // ---------------------------------------------------------------- size calculator
  const calc = { unit: 'dollars' };
  function showCalc(pre = {}) {
    calc.unit = S.settings.riskUnit || 'dollars';
    const riskVal = calc.unit === 'percent' ? (S.settings.riskPct || 0.5) : (S.settings.riskPerTrade || 250);
    openSheet('calc', 'Size calculator', `
      <form id="calc-form" class="stack" novalidate>
        <div class="f-grid">
          <div class="f"><label for="cc-sym">Symbol</label><input id="cc-sym" class="field num upper" autocomplete="off" placeholder="NQ" value="${esc(pre.ticker || '')}" ${pre.ticker ? '' : 'autofocus'}></div>
          <div class="f"><label for="cc-mult">$ per point</label><input id="cc-mult" class="field num" inputmode="decimal" value="${esc(pre.multiplier || 1)}"></div>
          <div class="f"><label for="cc-entry">Entry</label><input id="cc-entry" class="field num" inputmode="decimal" placeholder="0.00" value="${esc(pre.entry || '')}" ${pre.ticker ? 'autofocus' : ''}></div>
          <div class="f"><label for="cc-stop">Stop</label><input id="cc-stop" class="field num" inputmode="decimal" placeholder="0.00" value="${esc(pre.stop || '')}"></div>
        </div>
        <div class="f"><span class="lbl" id="cc-unit-l">Risk per trade</span>
          <div class="f-grid">
            <div class="seg full" role="group" aria-labelledby="cc-unit-l"><button type="button" data-cc-unit="dollars" aria-pressed="${calc.unit === 'dollars'}">Dollars</button><button type="button" data-cc-unit="percent" aria-pressed="${calc.unit === 'percent'}">Percent</button></div>
            <input id="cc-risk" class="field num" inputmode="decimal" aria-label="Risk amount" value="${esc(riskVal)}">
          </div>
        </div>
        <div class="calc-out" aria-live="polite"><b id="cc-units">—</b><span id="cc-detail">Enter an entry and a stop.</span></div>
        <div class="calc-room" id="cc-room"></div>
        <p class="lf-warn" id="cc-warn" hidden></p>
      </form>`,
      `<button class="btn" type="button" data-act="close">Close</button><span class="spacer"></span><button class="btn primary" type="button" data-act="calc-log" id="cc-go" disabled>Log this trade</button>`);
    const f = $('#calc-form');
    f.addEventListener('input', (e) => {
      if (e.target.id === 'cc-sym') {
        const root = Csv.futuresRoot(e.target.value);
        $('#cc-mult').value = root ? Csv.FUTURES_POINT_VALUE[root] : (S.prefs[e.target.value.trim().toUpperCase()] || {}).multiplier || 1;
      }
      updateCalc();
    });
    f.addEventListener('submit', (e) => e.preventDefault());
    if (pre.ticker && !pre.multiplier) { const root = Csv.futuresRoot(pre.ticker); if (root) $('#cc-mult').value = Csv.FUTURES_POINT_VALUE[root]; }
    updateCalc();
  }
  function balanceNow() { return M.num(S.settings.startingBalance) + S.trades.reduce((a, t) => a + t.pnl, 0); }
  function riskDollars() {
    const v = num($('#cc-risk').value);
    if (!(v > 0)) return NaN;
    return calc.unit === 'percent' ? r2(balanceNow() * v / 100) : v;
  }
  function updateCalc() {
    const risk = riskDollars();
    const mult = num($('#cc-mult').value) || 1;
    const res = M.positionSize({ risk, entry: num($('#cc-entry').value), stop: num($('#cc-stop').value), multiplier: mult });
    const unitWord = mult > 1 ? 'contract' : 'share';
    const out = $('#cc-units'), det = $('#cc-detail'), go = $('#cc-go');
    calc.result = res;
    if (!res) { out.textContent = '—'; det.textContent = Number.isFinite(risk) ? 'Enter an entry and a stop.' : 'Enter how much you want to risk.'; go.disabled = true; }
    else if (res.units === 0) { out.textContent = `0 ${unitWord}s`; det.textContent = `One ${unitWord} risks ${money(res.perUnit, false)} (${res.points} pts), more than your ${money(risk, false)}. Tighten the stop or raise the risk.`; go.disabled = true; }
    else {
      out.textContent = plural(res.units, unitWord).replace(/^(\d+)/, (n) => Number(n).toLocaleString('en-US'));
      det.textContent = `${res.direction === 'LONG' ? 'Long' : 'Short'} · risking ${money(res.actualRisk, false)} of ${money(risk, false)} · ${money(res.perUnit, false)} per ${unitWord} · ${res.points} pts to the stop`;
      go.disabled = false;
    }
    // Room left today and on the account
    const room = [];
    const limit = M.num(S.settings.dailyLossLimit);
    const todayNet = todayTrades().reduce((a, t) => a + t.pnl, 0);
    let dayRoom = null, ddRoom = null;
    if (limit > 0) { dayRoom = r2(limit + Math.min(0, todayNet)); room.push(`<span>Daily loss room <b>${money(Math.max(0, dayRoom), false)}</b></span>`); }
    const ps = propState();
    if (ps) { ddRoom = Math.max(0, ps.cushion); room.push(`<span>Drawdown room <b>${money(ddRoom, false)}</b></span>`); }
    if (calc.unit === 'percent' && Number.isFinite(risk)) room.push(`<span>${num($('#cc-risk').value)}% of ${money(r2(balanceNow()), false)} = <b>${money(risk, false)}</b></span>`);
    $('#cc-room').innerHTML = room.join('');
    const warn = $('#cc-warn');
    const actual = res && res.units ? res.actualRisk : 0;
    const over = (dayRoom !== null && actual > dayRoom) ? 'daily loss room' : (ddRoom !== null && actual > ddRoom) ? 'drawdown room' : '';
    warn.hidden = !over;
    warn.textContent = over ? `A full stop-out (${money(actual, false)}) would exceed your ${over}.` : '';
  }

  function compressImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type)) { reject(new Error('Choose an image file.')); return; }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read that image.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('That image format is not supported.'));
        img.onload = () => {
          const scale = Math.min(1, 1400 / img.width);
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
          const ctx = c.getContext('2d'); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL('image/jpeg', 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  async function attachImage(file) {
    try {
      form.shot = await compressImage(file);
      $('#lf-thumb-img').src = form.shot; $('#lf-thumb').hidden = false;
      $('#lf-shot-name').textContent = file.name || 'Pasted image';
    } catch (e) { toast(e.message, 'warn'); }
  }

  function saveTrade() {
    const base = draft();
    const sym = $('#lf-sym').value.trim().toUpperCase();
    const err = $('#lf-err');
    const fail = (m, sel) => { err.textContent = m; err.hidden = false; const el = $(sel); if (el.closest('details')) el.closest('details').open = true; el.focus(); };
    if (!sym) return fail('Add a symbol.', '#lf-sym');
    if (!(base.entry > 0)) return fail('Entry price must be above 0.', '#lf-entry');
    if (!(base.exit > 0)) return fail('Exit price must be above 0.', '#lf-exit');
    if (!(base.units > 0)) return fail('Size must be above 0.', '#lf-size');
    const date = $('#lf-date').value || todayStr();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Choose a valid date.', '#lf-date');
    const net = M.netPnl(base);
    const { risk, r, rv } = riskFor(base, net);
    const hold = num($('#lf-hold').value);
    const id = $('#lf-id').value;
    const existing = id ? findTrade(id) : null;
    const setup = $('#lf-setup').value.trim() || 'Unspecified';

    const trade = {
      ...(existing || {}),
      id: existing ? existing.id : `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date, time: $('#lf-time').value || '09:30', ticker: sym, direction: form.side, assetClass: form.asset,
      entry: base.entry, exit: base.exit, units: base.units, multiplier: base.multiplier, fees: base.fees, pnl: net,
      riskMode: risk ? form.riskMode : null, riskValue: risk ? rv : null, riskDollars: risk ? risk.dollarRisk : null, rMultiple: r,
      holdMinutes: Number.isFinite(hold) && hold >= 0 ? hold : null,
      mae: (() => { const v = num($('#lf-mae').value); return Number.isFinite(v) && v >= 0 ? v : null; })(),
      mfe: (() => { const v = num($('#lf-mfe').value); return Number.isFinite(v) && v >= 0 ? v : null; })(),
      setup, emotion: form.mood, mistakes: [...form.mistakes], notes: $('#lf-notes').value.trim(), screenshot: form.shot,
      planStatus: form.plan || null,
      grade: form.grade || null,
      account: $('#lf-acct') ? $('#lf-acct').value : existing ? acctOf(existing) : newTradeAcct(),
    };
    const stamp = new Date().toISOString();
    if (existing) {
      const changes = diffTrade(existing, trade);
      trade.history = [...(existing.history || []), ...(changes.length ? [{ at: stamp, changes }] : [])].slice(-30);
      trade.createdAt = existing.createdAt || null;
    } else {
      trade.createdAt = stamp;
      trade.history = [];
    }

    const prev = S.trades;
    S.trades = existing ? S.trades.map((t) => (t.id === existing.id ? trade : t)) : [trade, ...S.trades];
    if (!persistTrades()) {
      if (!trade.screenshot) { S.trades = prev; return; }
      trade.screenshot = null;
      S.trades = existing ? prev.map((t) => (t.id === existing.id ? trade : t)) : [trade, ...prev];
      if (!persistTrades()) { S.trades = prev; return; }
      toast('Saved without the screenshot because browser storage is full.', 'warn');
    } else {
      const firstReal = !existing && realTrades().length === 1;
      if (firstReal && installPrompt && !isStandalone()) {
        toast(`Saved your first trade. Install Zenith to open it from your ${matchMedia('(pointer: coarse)').matches ? 'home screen' : 'dock'}, even offline.`, null, { label: 'Install', run: installApp });
      } else {
        toast(`${existing ? 'Updated' : 'Saved'} ${sym} ${sideLabel(form.side).toLowerCase()} · ${money(net)}`);
      }
    }
    if (!S.settings.strategies.includes(setup) && setup !== 'Unspecified') { S.settings.strategies = [...S.settings.strategies, setup]; persistSettings(); }
    S.prefs[sym] = { units: base.units, setup, asset: form.asset, multiplier: base.multiplier };
    savePrefs();
    closeSheet();
    render();
    afterSave(trade);
  }

  function afterSave(trade) {
    if (trade.date !== todayStr()) return;
    const lk = lockState();
    if (lk.locked) setTimeout(() => toast(`Done for today. ${lk.reason}`, 'warn'), 400);
  }

  // ---------------------------------------------------------------- day sheet
  function showDay(d) {
    const list = sorted(S.trades.filter((t) => t.date === d));
    const s = summary(list);
    openSheet('day', fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' }), `
      <div><div class="big-pl ${cls(s.net)}">${money(s.net)}</div><p class="muted">${list.length ? `${plural(s.count, 'trade')} · ${s.wins} won, ${s.losses} lost · fees ${money(s.fees, false)}` : 'No trades on this day'}</p></div>
      ${list.length ? `<div class="rows">${list.map((t) => tradeRow(t)).join('')}</div>` : ''}
      <div class="f"><label for="day-note">Daily journal</label><textarea id="day-note" class="field" rows="6" placeholder="Market context, your plan, what to repeat, what to fix">${esc(S.dayNotes[d] || '')}</textarea></div>`,
      `<button class="btn" type="button" data-act="log-on-day" data-day="${d}">Log trade on this day</button>${list.length ? `<button class="btn" type="button" data-act="share" data-kind="day" data-day="${d}">Share</button>` : ''}<span class="spacer"></span><button class="btn primary" type="button" data-act="save-day" data-day="${d}">Save entry</button>`);
  }

  // ---------------------------------------------------------------- settings
  function showSettings() {
    const s = S.settings;
    const pill = (name, attr) => `<span class="chip static removable">${esc(name)}<button type="button" ${attr}="${esc(name)}" aria-label="Remove ${esc(name)}"><svg class="icon"><use href="#i-close"/></svg></button></span>`;
    openSheet('settings', 'Settings', `
      <form id="settings-form" class="stack" novalidate>
        <div class="f"><span class="lbl">Account</span>
          <div class="acct-note"><p>${allMode() ? `You're viewing <b>all ${accounts().length} accounts</b> together. Pick one account to change its name, balance, loss limit, goals and prop rules.` : multiAcct() ? `These settings are for <b>${esc(s.accountName)}</b>, one of your ${accounts().length} accounts.` : 'Trade more than one account? Add another to keep evaluations, funded and paper accounts apart.'}</p>
          <button class="btn" type="button" data-act="accounts">${multiAcct() ? 'Switch or add accounts' : 'Add an account'}</button></div></div>
        ${allMode() ? '' : `<div class="f-grid">
          <div class="f"><label for="st-name">Account name</label><input id="st-name" class="field" maxlength="40" value="${esc(s.accountName)}"></div>
          <div class="f"><label for="st-bal">Starting balance</label><input id="st-bal" class="field num" inputmode="decimal" value="${esc(s.startingBalance)}"></div>
          <div class="f"><label for="st-limit">Daily loss limit</label><input id="st-limit" class="field num" inputmode="decimal" value="${esc(s.dailyLossLimit)}"></div>
        </div>
        <div class="f" id="st-goals"><span class="lbl">Monthly goals</span>
          <div class="f-grid">
            <div class="f"><label for="st-goal">Profit goal per month ($)</label><input id="st-goal" class="field num" inputmode="decimal" placeholder="Off" value="${esc(M.num((s.goals || {}).pnl) || '')}"></div>
            <div class="f"><label for="st-red">Max red days a month</label><input id="st-red" class="field num" inputmode="numeric" placeholder="Off" value="${esc(M.num((s.goals || {}).maxRed) || '')}"></div>
          </div>
          <small class="hint">Shown on Today and the Calendar. A red day is a trading day that closes below $0.</small></div>`}
        <div class="f-grid">
          <div class="f"><label for="st-fees">Default fees per trade</label><input id="st-fees" class="field num" inputmode="decimal" value="${esc(s.defaultFees)}"></div>
          <div class="f"><label for="st-mult">Default futures $/point</label><input id="st-mult" class="field num" inputmode="decimal" value="${esc(s.defaultMultiplier)}"></div>
        </div>
        <div class="f"><span class="lbl" id="st-appear-l">Appearance</span>
          <div class="seg full" role="group" aria-labelledby="st-appear-l">${['system', 'light', 'dark'].map((m) => `<button type="button" data-appearance="${m}" aria-pressed="${currentAppearance() === m}">${m === 'system' ? 'Match system' : m === 'light' ? 'Light' : 'Dark'}</button>`).join('')}</div>
          <label class="check"><input type="checkbox" id="st-opaque" ${S.settings.opaque ? 'checked' : ''}> <span>Reduce transparency (solid panels instead of glass)</span></label></div>
        <div class="f"><span class="lbl" id="st-bg-l">Background</span>
          <div class="bg-swatches" role="group" aria-labelledby="st-bg-l">${Patterns.PRESETS.map((pr) => {
            const ids = pr[effectiveMode()];
            const layers = ids ? Patterns.layerCss(ids, effectiveMode()).map((css) => `<i style="${esc(css)}"></i>`).join('') : '';
            return `<button type="button" class="bg-swatch" data-bg="${pr.id}" aria-pressed="${currentBg() === pr.id}"><span class="sw${ids ? '' : ' ambient'}">${layers}</span>${esc(pr.label)}</button>`;
          }).join('')}</div>
          <small class="hint">Lime is Zenith's own; the patterns are from Pattern Craft. The glass panels refract the background you pick.</small></div>
        <div class="f"><span class="lbl">Playbook setups</span><div class="chips" id="st-setups">${s.strategies.map((x) => pill(x, 'data-rm-setup')).join('')}</div>
          <div class="add-row"><input id="st-new-setup" class="field" placeholder="Add a setup" maxlength="40" aria-label="New setup"><button class="btn" type="button" data-act="add-setup">Add</button></div></div>
        <div class="f"><span class="lbl">Trading rules (your daily checklist)</span><div class="chips" id="st-rules">${(s.rules || []).map((x) => pill(x, 'data-rm-rule')).join('')}</div>
          <div class="add-row"><input id="st-new-rule" class="field" placeholder="Add a rule" maxlength="80" aria-label="New trading rule"><button class="btn" type="button" data-act="add-rule">Add</button></div></div>
        <div class="f"><span class="lbl">Mistake tags</span><div class="chips" id="st-mistakes">${s.mistakeTags.map((x) => pill(x, 'data-rm-mistake')).join('')}</div>
          <div class="add-row"><input id="st-new-mistake" class="field" placeholder="Add a mistake tag" maxlength="30" aria-label="New mistake tag"><button class="btn" type="button" data-act="add-mistake">Add</button></div></div>
        ${allMode() ? '' : `<div class="f" id="st-prop"><span class="lbl">Prop account rules</span>
          <label class="check"><input type="checkbox" id="pr-on" ${(s.prop || {}).on ? 'checked' : ''}> <span>Track an evaluation or funded account on Today. Starting balance above is the account size.</span></label>
          <div class="f-grid" id="pr-fields">
            <div class="f"><label for="pr-target">Profit target ($)</label><input id="pr-target" class="field num" inputmode="decimal" value="${esc((s.prop || {}).target ?? '')}"></div>
            <div class="f"><label for="pr-dd">Max drawdown ($)</label><input id="pr-dd" class="field num" inputmode="decimal" value="${esc((s.prop || {}).maxDD ?? '')}"></div>
            <div class="f"><label for="pr-mode">Drawdown type</label><select id="pr-mode" class="field">${[['trailing', 'Trailing (after each trade)'], ['eod', 'Trailing (end of day)'], ['static', 'Static']].map(([k, l]) => `<option value="${k}"${((s.prop || {}).ddMode || 'trailing') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>
            <div class="f"><label for="pr-lock">Stops trailing at balance</label><input id="pr-lock" class="field num" inputmode="decimal" placeholder="Never" value="${esc((s.prop || {}).lockAt ?? '')}"></div>
            <div class="f"><label for="pr-cons">Consistency rule (% of profit)</label><input id="pr-cons" class="field num" inputmode="decimal" placeholder="Off" value="${esc((s.prop || {}).consistency || '')}"></div>
            <div class="f"><label for="pr-days">Minimum trading days</label><input id="pr-days" class="field num" inputmode="numeric" placeholder="None" value="${esc((s.prop || {}).minDays || '')}"></div>
            <div class="f"><label for="pr-start">Evaluation started</label><input id="pr-start" class="field num" type="date" value="${esc((s.prop || {}).startDate || '')}"></div>
          </div>
          <p class="muted small">Enter your firm's current rules. Drawdown is tracked on closed trades only, so open-trade swings your firm may count aren't included.</p>
        </div>`}
        <div class="f"><span class="lbl">Default risk per trade</span>
          <div class="f-grid"><div class="f"><label for="st-risk">Dollars</label><input id="st-risk" class="field num" inputmode="decimal" value="${esc(s.riskPerTrade ?? 250)}"></div>
          <div class="f"><label for="st-riskpct">Percent of balance</label><input id="st-riskpct" class="field num" inputmode="decimal" value="${esc(s.riskPct ?? 0.5)}"></div></div>
        </div>
        <div class="f"><label for="st-be">Breakeven trades in win rate</label>
          <select id="st-be" class="field">${[['exclude', 'Leave them out (wins ÷ wins and losses)'], ['win', 'Count them as wins'], ['loss', 'Count them as losses']].map(([k, l]) => `<option value="${k}"${(s.breakeven || 'exclude') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
          <small class="hint">A breakeven trade closes at exactly $0 after fees.${(() => { const n = S.trades.filter((t) => t.pnl === 0).length; return n ? ` You have ${plural(n, 'one')} here.` : ''; })()}</small></div>
        <div class="f" id="st-auto"><span class="lbl">Automatic grades</span>
          <label class="check"><input type="checkbox" id="st-autograde" ${autoOn() ? 'checked' : ''}> <span>Grade trades you haven't graded yourself. Your own grade always wins.</span></label>
          <div class="f-grid">
            <div class="f"><label for="st-ga">A from score</label><input id="st-ga" class="field num" inputmode="numeric" value="${esc(gradeCuts().a)}"></div>
            <div class="f"><label for="st-gb">B from score</label><input id="st-gb" class="field num" inputmode="numeric" value="${esc(gradeCuts().b)}"></div>
          </div>
          <small class="hint">Every trade starts at 100; profit doesn't count. Points off: broke the plan or traded after the loss limit 30, lost more than 1.2R 30, each mistake tag 15, size 1.5× your usual 15, FOMO, anxious or revenge 10, no stop 5, setup not in your playbook 5. Imported trades skip the stop, setup and mindset checks.</small></div>
        <div class="f st-keys" id="st-keys"><span class="lbl">Keyboard shortcuts</span>
          <label class="check"><input type="checkbox" id="st-shortcuts" ${S.settings.shortcuts !== false ? 'checked' : ''}> <span>Single-key shortcuts (W A S D, numbers, N, T…). Arrow keys, Esc and ? always work.</span></label>
          ${shortcutLegend()}
          <p class="muted small">Shortcuts don't fire while you're typing in a field or holding Ctrl or ⌘.</p>
        </div>
      </form>
      <div class="rule"></div>
      <div class="f" id="st-app"><span class="lbl">App</span><div class="app-row" id="app-row">${appRowHtml()}</div></div>
      <div class="rule"></div>
      <div class="f"><span class="lbl">Your data</span>
        <p class="muted small">Everything is stored in this browser only. Export a backup regularly. <span id="st-backup">${backupStatus()}</span></p>
        <p class="muted small"><b>Phone and computer:</b> export a backup on one (on a phone, Export opens the share sheet: AirDrop, Files, Drive or email it to yourself), then Restore → Merge on the other. Both keep everything.</p>
        <div class="btn-row">
          <button class="btn" type="button" data-act="backup">Export backup</button>
          <button class="btn" type="button" data-act="restore">Restore or merge</button>
          <input type="file" id="backup-input" accept=".json,application/json" hidden>
          <button class="btn" type="button" data-act="demo">Load sample trades</button>
          <button class="btn danger" type="button" data-act="wipe">Delete all trades</button>
        </div>
        <p class="muted small" id="st-usage"></p>
        <p class="muted small">Prefer the previous layout? <a href="classic/" class="link">Open the classic version</a>. It uses the same saved data.</p>
      </div>`,
      `<button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary" type="button" data-act="save-settings">Save settings</button>`);
    let bytes = 0;
    try { Object.keys(localStorage).filter((k) => k.startsWith('zenith')).forEach((k) => { bytes += (localStorage.getItem(k) || '').length * 2; }); } catch (e) { /* storage blocked */ }
    $('#st-usage').textContent = `${plural(S._all.length, 'trade')} stored · about ${(bytes / 1048576).toFixed(2)} MB used of the ~5 MB browsers allow.`;
    $('#backup-input').addEventListener('change', (e) => { restoreBackup(e.target.files[0]); e.target.value = ''; });
    [['#st-new-setup', 'strategies'], ['#st-new-mistake', 'mistakeTags'], ['#st-new-rule', 'rules']].forEach(([sel, key]) => $(sel).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(key, sel); } }));
  }
  function addTag(key, sel) {
    const input = $(sel); const v = input.value.trim(); if (!v) return;
    const cur = S.settings[key] || [];
    if (!cur.includes(v)) S.settings[key] = [...cur, v];
    persistSettings(); input.value = '';
    const scroll = $('#sheet-body').scrollTop; showSettings(); $('#sheet-body').scrollTop = scroll;
  }
  function saveSettings() {
    const s = S.settings;
    const optNum = (id) => { const v = num($(id).value); return Number.isFinite(v) && v > 0 ? v : null; };
    if (!allMode()) {
      s.accountName = $('#st-name').value.trim() || 'Main account';
      s.startingBalance = Math.max(0, num($('#st-bal').value) || 0);
      s.dailyLossLimit = Math.max(0, num($('#st-limit').value) || 0);
      s.goals = { pnl: optNum('#st-goal') || 0, maxRed: Math.round(optNum('#st-red') || 0) };
      s.prop = {
        on: $('#pr-on').checked,
        target: optNum('#pr-target') || 0, maxDD: optNum('#pr-dd') || 0, ddMode: $('#pr-mode').value,
        lockAt: optNum('#pr-lock'), consistency: optNum('#pr-cons') || 0, minDays: optNum('#pr-days') || 0, startDate: $('#pr-start').value,
      };
    }
    s.breakeven = $('#st-be').value;
    s.autoGrade = $('#st-autograde').checked;
    const ga = Math.round(num($('#st-ga').value)), gb = Math.round(num($('#st-gb').value));
    const a = Number.isFinite(ga) ? Math.min(100, Math.max(1, ga)) : M.AUTO_GRADE.a;
    s.gradeCutoffs = { a, b: Number.isFinite(gb) ? Math.min(a - 1, Math.max(0, gb)) : Math.min(a - 1, M.AUTO_GRADE.b) };
    M.setBreakeven(s.breakeven);
    s.defaultFees = Math.max(0, num($('#st-fees').value) || 0);
    s.defaultMultiplier = Math.max(0, num($('#st-mult').value) || 1);
    s.opaque = $('#st-opaque').checked;
    s.shortcuts = $('#st-shortcuts').checked;
    s.riskPerTrade = optNum('#st-risk') || 250;
    s.riskPct = optNum('#st-riskpct') || 0.5;
    s.onboard = { ...(s.onboard || {}), rules: true };
    document.documentElement.classList.toggle('no-shortcuts', !s.shortcuts);
    applyOpaque();
    persistSettings(); closeSheet(); render(); toast('Settings saved');
  }
  function restoreBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try { data = Store.parseBackup(reader.result); } catch (e) { toast(`Restore failed: ${e.message}`, 'warn'); return; }
      showRestore(data, file.name);
    };
    reader.readAsText(file);
  }

  /** Restore a backup: merge it in (to sync two devices) or replace everything. */
  let pendingBackup = null;
  function showRestore(data, name) {
    pendingBackup = data;
    const ids = new Set(S._all.map((t) => String(t.id)));
    const fresh = data.trades.filter((t) => !ids.has(String(t.id))).length;
    openSheet('restore', 'Restore a backup', `
      <p><b>${esc(name || 'Backup')}</b> has ${plural(data.trades.length, 'trade')}${fresh ? `, ${fresh} of them not in this journal` : ', all already in this journal'}.</p>
      <div class="choice">
        <button type="button" class="choice-btn" data-act="restore-merge"><b>Merge into this journal</b><span>Adds trades, accounts, payouts, notes and plans you don't have here. When the same trade is in both, the more recently edited copy is kept. Use this to sync your phone and computer.</span></button>
        <button type="button" class="choice-btn danger" data-act="restore-replace"><b>Replace this journal</b><span>Deletes the ${plural(S._all.length, 'trade')} here and loads the backup exactly as it was.</span></button>
      </div>`,
      '<button class="btn" type="button" data-act="close">Cancel</button>');
  }
  function applyRestore(mode) {
    const data = pendingBackup; if (!data) return;
    if (mode === 'replace') {
      S.settings = { ...Store.DEFAULT_SETTINGS, ...data.settings, accounts: data.settings.accounts || null }; ensureAccounts();
      S._all = data.trades; stampAccounts(); S.dayNotes = data.dayNotes;
      S.plans = data.plans; S.reviews = data.reviews; S.prefs = data.prefs; S.recaps = data.recaps || {};
    } else {
      syncAccountBack(); stampAccounts();
      const m = M.mergeJournal({ trades: S._all, settings: S.settings, dayNotes: S.dayNotes, plans: S.plans, reviews: S.reviews, prefs: S.prefs, recaps: S.recaps }, data);
      S.settings = { ...S.settings, ...m.settings }; ensureAccounts();
      S._all = m.trades; stampAccounts(); S.dayNotes = m.dayNotes;
      S.plans = m.plans; S.reviews = m.reviews; S.prefs = m.prefs; S.recaps = m.recaps;
      data.merged = m;
    }
    persistTrades(); persistSettings(); Store.saveDayNotes(S.dayNotes); savePlans(); saveReviews(); savePrefs(); saveRecaps();
    pendingBackup = null;
    closeSheet(); render();
    toast(mode === 'replace' ? `Backup restored · ${plural(data.trades.length, 'trade')}` : `Merged · ${plural(data.merged.added, 'new trade')}${data.merged.updated ? `, ${data.merged.updated} updated` : ''}`);
  }

  // ---------------------------------------------------------------- accounts sheet
  function showAccounts() {
    const row = (id, name, note, bal) => `<button type="button" class="acct-row" data-act="switch-acct" data-id="${esc(id)}" aria-pressed="${S.settings.activeAccount === id}">
      <span class="acct-tick" aria-hidden="true"><svg class="icon"><use href="#i-check"/></svg></span>
      <span class="acct-txt"><b>${esc(name)}</b><small>${esc(note)}</small></span><span class="num acct-bal">${money(bal, false)}</span></button>`;
    const total = accounts().reduce((x, a) => x + acctBalance(a), 0);
    const rows = [
      ...(multiAcct() ? [row(ALL, 'All accounts', `${plural(S._all.length, 'trade')} · combined`, total)] : []),
      ...accounts().map((a) => row(a.id, a.name, [plural(acctTrades(a.id).length, 'trade'), a.prop && a.prop.on ? 'Prop rules on' : '', a.number].filter(Boolean).join(' · '), acctBalance(a))),
    ].join('');
    const cur = activeAcct();
    openSheet('accounts', 'Accounts', `
      <div class="acct-list" role="group" aria-label="Choose an account">${rows}</div>
      <p class="muted small">Today, Journal, Calendar and Insights show the account you pick. Each account keeps its own balance, loss limit, prop rules and monthly goals; change them in Settings.</p>
      <div class="rule"></div>
      <form class="stack" id="acct-form" novalidate>
        <span class="lbl">Add an account</span>
        <div class="f-grid">
          <div class="f"><label for="ac-name">Name</label><input id="ac-name" class="field" maxlength="40" placeholder="e.g. Apex 50K"></div>
          <div class="f"><label for="ac-bal">Starting balance</label><input id="ac-bal" class="field num" inputmode="decimal" placeholder="50000"></div>
        </div>
        <p class="err" id="ac-err" role="alert" hidden></p>
        <div><button class="btn" type="button" data-act="add-acct">Add account</button></div>
      </form>
      <div class="rule"></div>
      <div class="f"><span class="lbl">Payouts and fees</span><p class="muted small">Record withdrawals from funded accounts and the evaluation, reset and activation fees you pay. Payouts lower the account balance; fees are tracked separately.</p><div><button class="btn" type="button" data-act="cash">Payouts and fees${viewCash().length ? ` (${viewCash().length})` : ''}</button></div></div>
      ${cur && multiAcct() ? `<div class="rule"></div><div class="f"><span class="lbl">Remove ${esc(cur.name)}</span><p class="muted small">Deletes the account and its ${plural(acctTrades(cur.id).length, 'trade')}. Export a backup first if you might want them back.</p><div><button class="btn danger" type="button" data-act="del-acct">Delete ${esc(cur.name)}</button></div></div>` : ''}`,
      `<button class="btn" type="button" data-act="close">Done</button><span class="spacer"></span><button class="btn" type="button" data-act="settings">Account settings</button>`);
    $('#acct-form').addEventListener('submit', (e) => { e.preventDefault(); actions['add-acct'](); });
  }
  function addAccount() {
    const name = $('#ac-name').value.trim();
    const bal = num($('#ac-bal').value);
    const err = $('#ac-err');
    if (!name) { err.textContent = 'Give the account a name.'; err.hidden = false; $('#ac-name').focus(); return; }
    if (accounts().some((a) => a.name.toLowerCase() === name.toLowerCase())) { err.textContent = 'You already have an account with that name.'; err.hidden = false; $('#ac-name').focus(); return; }
    stampAccounts();
    const base = activeAcct() || accounts()[0];
    const a = { id: `a-${Date.now().toString(36)}`, name, number: '', startingBalance: Number.isFinite(bal) && bal > 0 ? bal : 0,
      dailyLossLimit: M.num(base.dailyLossLimit), prop: { ...(base.prop || {}), on: false }, goals: { pnl: 0, maxRed: 0 } };
    syncAccountBack();
    accounts().push(a);
    persistTrades();
    switchAccount(a.id);
    closeSheet();
    toast(`Added ${name}. You're now in this account.`);
  }
  function deleteAccount() {
    const a = activeAcct();
    if (!a || !multiAcct()) return;
    const n = acctTrades(a.id).length;
    confirmInSheet(`Delete ${a.name} and its ${plural(n, 'trade')}?`, 'Delete account', () => {
      stampAccounts();
      S._all = S._all.filter((t) => t.account !== a.id);
      S.settings.accounts = accounts().filter((x) => x.id !== a.id);
      S.settings.activeAccount = accounts()[0].id;
      mirrorAccount();
      persistTrades(); Store.saveSettings(S.settings);
      closeSheet(); render(); toast(`Deleted ${a.name}`);
    });
  }

  // ---------------------------------------------------------------- payouts and fees sheet
  const CASH_TYPES = { payout: 'Payout', fee: 'Fee', deposit: 'Deposit' };
  function showCash() {
    const list = viewCash().sort((a, b) => (a.date < b.date ? 1 : -1));
    const c = cashTotals(list);
    const rows = list.map((x) => `<div class="cash-row"><span class="num">${esc(fmtDay(x.date, { month: 'short', day: 'numeric', year: 'numeric' }))}</span>
      <span class="cash-t"><b>${CASH_TYPES[x.type] || 'Entry'}</b><small>${esc([allMode() ? acctName(x.acct) : '', x.note].filter(Boolean).join(' · '))}</small></span>
      <b class="num ${x.type === 'payout' ? 'gain' : x.type === 'fee' ? 'loss' : ''}">${x.type === 'fee' ? '−' : x.type === 'payout' ? '+' : ''}${money(M.num(x.amount), false)}</b>
      <button type="button" class="tool" data-act="cash-del" data-acct="${esc(x.acct)}" data-id="${esc(x.id)}" aria-label="Delete this ${esc((CASH_TYPES[x.type] || 'entry').toLowerCase())}"><svg class="icon"><use href="#i-close"/></svg></button></div>`).join('');
    openSheet('cash', `Payouts and fees${allMode() ? '' : ` · ${S.settings.accountName}`}`, `
      <div class="kpis pb-kpis cash-kpis">${[
        ['Paid out', `<span class="${c.payouts ? 'gain' : ''}">${money(c.payouts, false)}</span>`, plural(list.filter((x) => x.type === 'payout').length, 'payout')],
        ['Fees', money(c.fees, false), plural(list.filter((x) => x.type === 'fee').length, 'fee')],
        ['Net', `<span class="${cls(c.net)}">${money(c.net)}</span>`, c.fees ? `${(c.payouts / c.fees).toFixed(1)}× your fees` : 'payouts minus fees'],
      ].map(([l, v, e]) => `<div class="stat"><span>${l}</span><b>${v}</b><em>${e}</em></div>`).join('')}</div>
      <form id="cash-form" class="stack" novalidate>
        <span class="lbl">Add an entry</span>
        <div class="f-grid">
          ${allMode() ? `<div class="f"><label for="cs-acct">Account</label><select id="cs-acct" class="field">${accounts().map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></div>` : ''}
          <div class="f"><label for="cs-type">Type</label><select id="cs-type" class="field"><option value="payout">Payout</option><option value="fee">Fee</option><option value="deposit">Deposit</option></select></div>
          <div class="f"><label for="cs-amt">Amount</label><input id="cs-amt" class="field num" inputmode="decimal" placeholder="1500"></div>
          <div class="f"><label for="cs-date">Date</label><input id="cs-date" class="field num" type="date" value="${todayStr()}"></div>
          <div class="f"><label for="cs-note">Note</label><input id="cs-note" class="field" maxlength="60" placeholder="e.g. First payout"></div>
        </div>
        <p class="err" id="cs-err" role="alert" hidden></p>
        <div><button class="btn primary" type="button" data-act="cash-add">Add entry</button></div>
      </form>
      ${list.length ? `<div class="cash-list">${rows}</div>` : '<p class="muted small">No payouts or fees yet.</p>'}`,
      '<button class="btn" type="button" data-act="close">Done</button>');
    $('#cash-form').addEventListener('submit', (e) => { e.preventDefault(); addCash(); });
  }
  function addCash() {
    const amt = num($('#cs-amt').value);
    const err = $('#cs-err');
    if (!(amt > 0)) { err.textContent = 'Enter an amount above 0.'; err.hidden = false; $('#cs-amt').focus(); return; }
    const a = allMode() ? acctById($('#cs-acct').value) : activeAcct();
    if (!a) return;
    a.cash = [...cashOf(a), { id: `c-${Date.now().toString(36)}`, date: $('#cs-date').value || todayStr(), type: $('#cs-type').value, amount: r2(amt), note: $('#cs-note').value.trim() }];
    persistSettings(); render(); showCash();
    toast(`Added ${CASH_TYPES[a.cash[a.cash.length - 1].type].toLowerCase()} of ${money(amt, false)}`);
  }
  function deleteCash(acctId, id) {
    const a = acctById(acctId); if (!a) return;
    const before = cashOf(a);
    a.cash = before.filter((c) => c.id !== id);
    persistSettings(); render(); showCash();
    toast('Entry deleted', null, { label: 'Undo', run: () => { a.cash = before; persistSettings(); render(); if (S.sheet === 'cash') showCash(); } });
  }

  // ---------------------------------------------------------------- CSV
  const IMPORT_HELP = [
    'Zenith recognises Tradovate, TradingView, NinjaTrader and fill-by-fill broker files, and falls back to one row per trade.',
    'Use the Performance report export, which has one row per round trip with buy and sell prices.',
    'In the Trading Panel, open History, then Order History, and export it. Filled orders are joined into trades; futures like CME_MINI:ES1! use their contract value ($50 a point for ES, $5 for MES). Times are read as shown in TradingView.',
    'Export the Trades list from Trade Performance. Commission and entry and exit times are read too.',
    'Export the account statement. Zenith finds the trade history section and joins partial fills into trades.',
    'Use a Trades report or Flex query with Symbol, Date/Time, Quantity, T. Price and Comm/Fee.',
    'Export your filled orders. Cancelled and unfilled orders are skipped.',
    'One row per execution: symbol, time, side or signed quantity, quantity and price. Partial fills are joined into trades.',
    'One row per finished trade: symbol, entry, exit and size, or a P&L column. Zenith\'s own export uses this layout.',
  ];
  const imp = { text: null, name: '', result: null, fresh: [] };
  function showImport() {
    imp.text = null; imp.result = null; imp.fresh = [];
    openSheet('import', 'Import trades', `
      <div class="f"><label for="im-format">File type</label><select id="im-format" class="field">${Csv.FORMATS.map((f, i) => `<option value="${i}">${esc(f.label)}</option>`).join('')}</select><small class="hint" id="im-help">${esc(IMPORT_HELP[0])}</small></div>
      ${multiAcct() ? `<div class="f"><label for="im-acct">Import into</label><select id="im-acct" class="field">${accounts().map((a) => `<option value="${esc(a.id)}"${a.id === newTradeAcct() ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>` : ''}
      <div class="f"><span class="lbl">CSV file</span><label class="drop" for="im-file" id="im-drop"><svg class="icon"><use href="#i-up"/></svg><span id="im-name">Choose or drop a .csv file</span></label><input type="file" id="im-file" accept=".csv,text/csv,text/plain" hidden></div>
      <div id="im-result" class="stack"></div>`,
      `<button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary" type="button" data-act="do-import" id="im-go" disabled>Import</button>`);
    $('#im-format').addEventListener('change', (e) => { $('#im-help').textContent = IMPORT_HELP[+e.target.value] || ''; parseImport(); });
    $('#im-file').addEventListener('change', (e) => readImport(e.target.files[0]));
    if ($('#im-acct')) $('#im-acct').addEventListener('change', parseImport);
    const drop = $('#im-drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) readImport(f); });
  }
  function readImport(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { imp.text = reader.result; imp.name = file.name; $('#im-name').textContent = file.name; parseImport(); };
    reader.readAsText(file);
  }
  const tradeSig = (t) => [t.date, t.time, t.ticker, t.direction, t.entry, t.exit, t.units].join('|');
  const importAcct = () => ($('#im-acct') ? $('#im-acct').value : newTradeAcct());
  function parseImport() {
    if (!imp.text) return;
    const fmt = Csv.FORMATS[+$('#im-format').value] || Csv.FORMATS[0];
    const res = Csv.importTrades(imp.text, { format: fmt.id });
    imp.acct = importAcct();
    const have = new Set(acctTrades(imp.acct).map(tradeSig));
    imp.fresh = res.trades.filter((t) => !have.has(tradeSig(t)));
    imp.result = res;
    const dupes = res.trades.length - imp.fresh.length;
    const notes = [];
    if (dupes) notes.push(`${plural(dupes, 'trade')} already in ${multiAcct() ? esc(acctName(imp.acct)) : 'your journal'} will be skipped.`);
    if (res.skipped) notes.push(`${plural(res.skipped, 'row')} couldn't be read${res.errors[0] ? `, for example: ${res.errors[0]}` : '.'}`);
    if (res.open && res.open.length) notes.push(`Still open at the end of the file, not imported: ${res.open.map((o) => `${o.symbol} ${o.qty > 0 ? '+' : ''}${o.qty}`).join(', ')}.`);
    const net = r2(imp.fresh.reduce((a, t) => a + t.pnl, 0));
    $('#im-result').innerHTML = res.trades.length ? `
      <div class="preview"><div><span>Read as a ${esc(Csv.FORMAT_NAMES[res.format] || res.format)} file</span><small>${plural(imp.fresh.length, 'new trade')}</small></div><b class="num ${cls(net)}">${money(net)}</b></div>
      ${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <div class="rows">${imp.fresh.slice(0, 6).map((t) => tradeRow(t, true)).join('')}</div>
      ${imp.fresh.length > 6 ? `<p class="muted small">and ${plural(imp.fresh.length - 6, 'more trade')}</p>` : ''}`
      : `<p class="err">No trades found. ${esc(res.errors[0] || 'Try choosing the file type above.')}</p>${notes.length ? `<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}`;
    $$('#im-result .row').forEach((r) => r.removeAttribute('data-trade'));
    const go = $('#im-go');
    go.disabled = !imp.fresh.length;
    go.textContent = imp.fresh.length ? `Import ${plural(imp.fresh.length, 'trade')}` : 'Import';
  }
  function mergeImported(trades, skipped = 0, acct = newTradeAcct()) {
    const have = new Set(acctTrades(acct).map(tradeSig));
    const stamp = new Date().toISOString();
    const fresh = trades.filter((t) => !have.has(tradeSig(t))).map((t) => ({ ...t, account: acct, createdAt: stamp, history: [], notes: t.notes || 'Imported from CSV.' }));
    const dupes = trades.length - fresh.length;
    fresh.forEach((t) => { if (t.setup && !S.settings.strategies.includes(t.setup)) S.settings.strategies.push(t.setup); });
    S._all = [...fresh, ...S._all];
    persistTrades(); persistSettings(); render();
    toast(`Imported ${plural(fresh.length, 'trade')}${multiAcct() ? ` into ${acctName(acct)}` : ''}${dupes ? ` · ${dupes} duplicates skipped` : ''}${skipped ? ` · ${skipped} rows skipped` : ''}`);
    return fresh.length;
  }

  // ---------------------------------------------------------------- theme
  function applySavedTheme() {
    let t = null;
    try { t = localStorage.getItem(Store.KEYS.theme); } catch (e) { /* storage blocked */ }
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  }
  function currentAppearance() {
    let t = null;
    try { t = localStorage.getItem(Store.KEYS.theme); } catch (e) { /* storage blocked */ }
    return t === 'light' || t === 'dark' ? t : 'system';
  }
  function setAppearance(mode) {
    const root = document.documentElement;
    if (mode === 'system') { delete root.dataset.theme; Store.setTheme('system'); }
    else { root.dataset.theme = mode; Store.setTheme(mode); }
    Glass.refresh(); applyBackground(); render();
  }
  function applyOpaque() {
    const sys = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)').matches;
    document.documentElement.classList.toggle('opaque-ui', !!S.settings.opaque || sys);
  }
  // ---------- Pattern Craft background ----------
  const effectiveMode = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };
  const currentBg = () => S.settings.background || Patterns.DEFAULT_PRESET;
  let bgToken = 0;
  function applyBackground() {
    const pr = Patterns.preset(currentBg());
    const mode = effectiveMode();
    const ids = pr[mode];
    const host = $('#pattern-bg');
    // CSS copy: shown whenever the WebGL scene is off (no WebGL, reduced transparency, refused image).
    host.innerHTML = ids ? Patterns.layerCss(ids, mode).map((css) => `<div style="${esc(css)}"></div>`).join('') : '';
    if (!ids) { Glass.setPattern(null); document.documentElement.classList.remove('pattern-css'); return; }
    const token = ++bgToken;
    const scale = Math.min(window.devicePixelRatio || 1, 1.75);
    const img = new Image();
    img.onload = () => {
      if (token !== bgToken) return;
      const ok = Glass.setPattern(img);
      document.documentElement.classList.toggle('pattern-css', !ok);
    };
    img.onerror = () => { if (token === bgToken) { Glass.setPattern(null); document.documentElement.classList.add('pattern-css'); } };
    img.src = Patterns.svgDataUrl(ids, mode, window.innerWidth, parseFloat(document.documentElement.style.getPropertyValue('--app-h')) || window.innerHeight, scale);
  }

  function toggleTheme() {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    Store.setTheme(root.dataset.theme);
    Glass.refresh(); applyBackground(); render();
  }

  // ---------------------------------------------------------------- events
  const actions = {
    shortcuts: () => showShortcuts(),
    accounts: () => showAccounts(),
    'switch-acct': (el) => {
      const id = el.dataset.id;
      closeSheet();
      if (id !== S.settings.activeAccount) { switchAccount(id); toast(id === ALL ? 'Showing all accounts' : `Switched to ${acctName(id)}`); }
    },
    'add-acct': () => addAccount(),
    'del-acct': () => deleteAccount(),
    install: () => installApp(),
    'app-reload': () => applyUpdate(),
    calc: () => showCalc(),
    'calc-from-log': () => {
      const pre = { ticker: $('#lf-sym').value.trim().toUpperCase(), entry: $('#lf-entry').value, multiplier: form.asset === 'FUTURES' ? $('#lf-mult').value : form.asset === 'OPTIONS' ? 100 : 1 };
      if (form.riskMode === 'price') pre.stop = $('#lf-risk').value;
      showCalc(pre);
    },
    'calc-log': () => {
      const res = calc.result; if (!res || !res.units) return;
      S.settings.riskUnit = calc.unit;
      if (calc.unit === 'percent') S.settings.riskPct = num($('#cc-risk').value); else S.settings.riskPerTrade = num($('#cc-risk').value);
      persistSettings();
      const pre = { ticker: $('#cc-sym').value.trim().toUpperCase(), entry: $('#cc-entry').value, stop: $('#cc-stop').value, units: res.units, multiplier: num($('#cc-mult').value) || 1, direction: res.direction };
      const lk = lockState();
      if (lk.locked) { showGate(lk); return; }
      showLog(null, { prefill: pre });
    },
    log: () => { const lk = lockState(); if (lk.locked) showGate(lk); else showLog(null); },
    'log-anyway': () => showLog(null, { forceBroke: true }),
    plan: () => showPlanSheet(),
    'save-plan': () => savePlanSheet(),
    'clear-plan': () => confirmInSheet("Remove today's plan?", 'Remove', () => { delete S.plans[todayStr()]; savePlans(); closeSheet(); render(); toast('Plan removed'); }),
    'today-journal': () => showDay(todayStr()),
    'save-review': () => saveReview(),
    'do-import': () => { if (!imp.fresh.length) return; closeSheet(); mergeImported(imp.fresh, imp.result ? imp.result.skipped : 0, imp.acct); },
    'add-rule': () => addTag('rules', '#st-new-rule'),
    close: closeSheet,
    save: saveTrade,
    theme: toggleTheme,
    settings: showSettings,
    'save-settings': saveSettings,
    edit: (el) => { const t = findTrade(el.dataset.id); if (t) showLog(t); },
    duplicate: (el) => { const t = findTrade(el.dataset.id); if (t) showLog(t, { duplicate: true }); },
    delete: (el) => {
      const t = findTrade(el.dataset.id); if (!t) return;
      const before = S.trades;
      S.trades = S.trades.filter((x) => x.id !== t.id); persistTrades(); closeSheet(); render();
      toast(`Deleted ${t.ticker} trade`, null, { label: 'Undo', run: () => { S.trades = before; persistTrades(); render(); toast('Trade restored'); } });
    },
    zoom: (el) => el.classList.toggle('zoomed'),
    'remove-shot': () => { form.shot = null; $('#lf-thumb').hidden = true; $('#lf-shot').value = ''; $('#lf-shot-name').textContent = 'Drop, paste or choose an image'; },
    goals: () => showGoals(),
    cash: () => showCash(),
    'cash-add': () => addCash(),
    'cash-del': (el) => deleteCash(el.dataset.acct, el.dataset.id),
    'recap-open': () => { S.recapOpen = true; renderToday(); const r = $('#recap'); if (r) { r.scrollIntoView({ block: 'center', behavior: 'smooth' }); setTimeout(() => { const t = $('#rc-text'); if (t) t.focus({ preventScroll: true }); }, 300); } },
    'recap-save': () => saveRecap(),
    'recap-edit': () => { const prev = S.recaps[todayStr()]; const el = $('#recap'); const saved = el.querySelector('.recap-saved'); if (!prev || !saved) return;
      saved.outerHTML = `<form class="recap-form" id="recap-form" novalidate><label for="rc-text">${esc(prev.q || 'Your note')}</label><textarea id="rc-text" class="field" rows="2">${esc(prev.text)}</textarea><div><button class="btn primary" type="button" data-act="recap-save">Save wrap-up</button></div></form>`;
      $('#recap-form').dataset.q = prev.q || 'Your note'; $('#recap-form').addEventListener('submit', (e) => { e.preventDefault(); saveRecap(); }); $('#rc-text').focus(); },
    'restore-merge': () => applyRestore('merge'),
    'restore-replace': () => confirmInSheet(`Delete the ${plural(S._all.length, 'trade')} here and load the backup?`, 'Replace', () => applyRestore('replace')),
    report: () => showReport(),
    'range-all': () => { S.range = 0; $$('[data-range]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.range === '0')); renderEquity(); },
    share: (el) => showShare(el.dataset.kind, { trade: el.dataset.id ? findTrade(el.dataset.id) : null, date: el.dataset.day || null }),
    'share-go': () => shareGo('share'),
    'share-save': () => shareGo('save'),
    'share-copy': () => shareGo('copy'),
    'report-print': () => printReport(),
    'save-goals': () => saveGoals(),
    playbook: (el) => showPlaybook(el.dataset.setup),
    'save-playbook': () => savePlaybook(),
    'pb-remove-shot': () => { pb.shot = null; $('#pb-thumb').hidden = true; $('#pb-shot').value = ''; $('#pb-shot-name').textContent = 'Drop, paste or choose an image'; },
    'alltime-insights': () => {
      S.period = 0;
      $$('[data-period]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.period === '0'));
      location.hash = 'insights';
    },
    'sel-start': () => startSelecting(false),
    'sel-done': () => stopSelecting(),
    'sel-all': () => {
      const list = journalList();
      S.sel = S.sel && S.sel.size === list.length ? new Set() : new Set(list.map((t) => String(t.id)));
      syncSelection();
    },
    'sel-day': (el) => {
      const ids = journalList().filter((t) => t.date === el.dataset.d).map((t) => String(t.id));
      const every = ids.every((id) => S.sel.has(id));
      ids.forEach((id) => (every ? S.sel.delete(id) : S.sel.add(id)));
      syncSelection();
    },
    'sel-delete': () => confirmDeleteSelected(),
    'sel-delete-ok': () => deleteSelected(),
    'cal-latest': () => {
      const latest = S.trades.reduce((a, t) => (t.date > a ? t.date : a), '');
      if (latest) { const [yy, mm] = latest.split('-').map(Number); S.cal = new Date(yy, mm - 1, 1); renderCalendar(); }
    },
    'ins-all': () => { const b = $('[data-period="0"]'); if (b) b.click(); },
    'cal-prev': () => { S.cal = new Date(S.cal.getFullYear(), S.cal.getMonth() - 1, 1); renderCalendar(); },
    'cal-next': () => { S.cal = new Date(S.cal.getFullYear(), S.cal.getMonth() + 1, 1); renderCalendar(); },
    'save-day': (el) => {
      const v = $('#day-note').value;
      if (v.trim()) S.dayNotes[el.dataset.day] = v; else delete S.dayNotes[el.dataset.day];
      if (!Store.saveDayNotes(S.dayNotes)) { toast('Could not save. Browser storage is full.', 'warn'); return; }
      closeSheet(); render(); toast('Journal entry saved');
    },
    'log-on-day': (el) => (el.dataset.day === todayStr() ? actions.log() : showLog(null, { date: el.dataset.day })),
    import: () => showImport(),
    'export-csv': () => {
      const list = journalList();
      if (!list.length) { toast('No trades match the current filters.'); return; }
      download(`zenith-trades-${todayStr()}.csv`, Csv.exportTrades(list), 'text/csv;charset=utf-8');
      toast(`Exported ${plural(list.length, 'trade')}`);
    },
    'clear-filters': () => {
      S.filters = { res: 'all', q: '', setup: '', side: '', from: '', to: '', grade: '', acct: '' };
      $('#q').value = ''; $('#f-side').value = ''; $('#f-from').value = ''; $('#f-to').value = ''; $('#f-grade').value = ''; $('#f-acct').value = '';
      $$('[data-res]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.res === 'all'));
      S.dayLimit = 20; renderJournal();
    },
    'more-days': () => { S.dayLimit += 20; renderJournal(); },
    'toggle-filters': (el) => {
      const open = $('#more-filters').classList.toggle('open');
      el.setAttribute('aria-expanded', open);
    },
    'hide-welcome': () => {
      S.settings.onboard = { ...(S.settings.onboard || {}), hidden: true }; persistSettings(); renderSampleNote();
      toast('Get started hidden', null, { label: 'Undo', run: () => { S.settings.onboard.hidden = false; persistSettings(); renderSampleNote(); } });
    },
    'remove-samples': () => {
      const before = S._all;
      const kept = S._all.filter((t) => !String(t.id).startsWith('demo-'));
      const removed = before.length - kept.length;
      S._all = kept; persistTrades(); render();
      toast(`Removed ${plural(removed, 'sample trade')}`, null, { label: 'Undo', run: () => { S._all = before; persistTrades(); render(); } });
    },
    'add-setup': () => addTag('strategies', '#st-new-setup'),
    'add-mistake': () => addTag('mistakeTags', '#st-new-mistake'),
    backup: async () => {
      const name = `zenith-backup-${todayStr()}.json`, text = backupText();
      const done = (how) => {
        S.settings.backup = { at: todayStr(), count: realTrades().length }; persistSettings();
        const st = $('#st-backup'); if (st) st.textContent = backupStatus();
        toast(how);
      };
      // Phones: hand the file to the share sheet (AirDrop, Files, Drive, email) so it can reach another device.
      let file = null;
      try { file = new File([text], name, { type: 'application/json' }); } catch (e) { /* old browser */ }
      if (file && matchMedia('(pointer: coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'Zenith backup' }); done('Backup shared'); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      download(name, text, 'application/json');
      done('Backup downloaded');
    },
    restore: () => $('#backup-input').click(),
    demo: () => confirmInSheet('Add sample trades from the last 6 weeks?', 'Add samples', () => {
      const demo = Store.generateDemoTrades().filter((d) => !S._all.some((t) => t.id === d.id));
      S.trades = [...demo, ...S.trades]; persistTrades(); closeSheet(); render(); toast(`Added ${plural(demo.length, 'sample trade')}`);
    }),
    wipe: () => confirmInSheet(`Permanently delete all ${plural(S._all.length, 'trade')}${multiAcct() ? ' in every account' : ''}, journal entries, plans and reviews?`, 'Delete everything', () => {
      S._all = []; S.dayNotes = {}; S.plans = {}; S.reviews = {}; S.recaps = {};
      persistTrades(); Store.saveDayNotes(S.dayNotes); savePlans(); saveReviews(); saveRecaps(); closeSheet(); render(); toast('Journal cleared');
    }),
  };
  const backupText = () => { syncAccountBack(); return Store.backup(S._all, S.settings, S.dayNotes, { plans: S.plans, reviews: S.reviews, prefs: S.prefs, recaps: S.recaps }); };

  const pressHandlers = [
    ['[data-range]', (b) => { S.range = +b.dataset.range; $$('[data-range]').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderEquity(); }],
    ['[data-period]', (b) => { S.period = +b.dataset.period; $$('[data-period]').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderInsights(); }],
    ['[data-res]', (b) => { S.filters.res = b.dataset.res; S.dayLimit = 20; $$('[data-res]').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderJournal(); }],
    ['[data-side]', (b) => { form.side = b.dataset.side; $$('[data-side]').forEach((x) => x.setAttribute('aria-pressed', x === b)); preview(); }],
    ['[data-asset]', (b) => { form.asset = b.dataset.asset; form.assetAuto = false; syncAsset(); preview(); }],
    ['[data-mood]', (b) => { form.mood = b.dataset.mood; $$('[data-mood]').forEach((x) => x.setAttribute('aria-pressed', x === b)); syncAutoGrade(); }],
    ['[data-mistake]', (b) => { const k = b.dataset.mistake; if (form.mistakes.has(k)) form.mistakes.delete(k); else form.mistakes.add(k); b.setAttribute('aria-pressed', form.mistakes.has(k)); syncAutoGrade(); }],
    ['[data-rm-setup]', (b) => { S.settings.strategies = S.settings.strategies.filter((x) => x !== b.dataset.rmSetup); persistSettings(); b.closest('.chip').remove(); }],
    ['[data-cc-unit]', (b) => {
      calc.unit = b.dataset.ccUnit;
      $$('[data-cc-unit]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      $('#cc-risk').value = calc.unit === 'percent' ? (S.settings.riskPct || 0.5) : (S.settings.riskPerTrade || 250);
      updateCalc();
    }],
    ['[data-bg]', (b) => {
      S.settings.background = b.dataset.bg; persistSettings(); applyBackground();
      $$('[data-bg]').forEach((x) => x.setAttribute('aria-pressed', x === b));
    }],
    ['[data-appearance]', (b) => {
      setAppearance(b.dataset.appearance);
      $$('[data-appearance]').forEach((x) => x.setAttribute('aria-pressed', x === b));
      const scroll = $('#sheet-body').scrollTop; showSettings(); $('#sheet-body').scrollTop = scroll;
    }],
    ['[data-grade]', (b) => {
      form.grade = form.grade === b.dataset.grade ? null : b.dataset.grade;
      $$('[data-grade]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.grade === form.grade));
      syncAutoGrade();
    }],
    ['[data-plan]', (b) => { form.plan = form.plan === b.dataset.plan ? null : b.dataset.plan; form.planTouched = true; syncPlan(); }],
    ['[data-plan-setup]', (b) => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true')],
    ['[data-rm-rule]', (b) => { S.settings.rules = (S.settings.rules || []).filter((x) => x !== b.dataset.rmRule); persistSettings(); b.closest('.chip').remove(); }],
    ['[data-rm-mistake]', (b) => { S.settings.mistakeTags = S.settings.mistakeTags.filter((x) => x !== b.dataset.rmMistake); persistSettings(); b.closest('.chip').remove(); }],
    ['[data-trade]', (b) => (S.sel && b.closest('#days') ? toggleSelected(b.dataset.trade) : showTrade(b.dataset.trade))],
    ['[data-day]', (b) => showDay(b.dataset.day)],
  ];

  $('#scrim').addEventListener('click', requestCloseSheet);

  document.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act && actions[act.dataset.act]) { actions[act.dataset.act](act, e); return; }
    for (const [sel, fn] of pressHandlers) { const el = e.target.closest(sel); if (el) { fn(el, e); return; } }
  });

  document.addEventListener('keydown', (e) => {
    const open = $('#sheet').classList.contains('open');
    if (e.key === 'Escape' && open) { e.preventDefault(); requestCloseSheet(); return; }
    if (open && e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.closest('#log-form') && e.target.type !== 'file') { e.preventDefault(); saveTrade(); return; }
    if (open && e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.closest('#plan-form')) { e.preventDefault(); savePlanSheet(); return; }
    if (open && e.key === 'Tab') {
      const f = $$('#sheet button, #sheet input:not([type="hidden"]), #sheet select, #sheet textarea, #sheet summary, #sheet label.drop').filter((n) => n.offsetParent !== null && !n.hidden);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'S' || e.key === 's')) { e.preventDefault(); if (S.sheet !== 'share') showShare(); return; }
    if (!open && handleSelectionKeys(e)) return;
    if (!open) handleShortcut(e);
  });

  function handleSelectionKeys(e) {
    if (S.view !== 'journal') return false;
    const el = document.activeElement;
    if (el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable)) return false;
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      if (!S.sel) startSelecting(true);
      else { S.sel = new Set(journalList().map((t) => String(t.id))); syncSelection(); }
      return true;
    }
    if (!S.sel) return false;
    if (e.key === 'Escape') { e.preventDefault(); stopSelecting(); return true; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel.size) { e.preventDefault(); confirmDeleteSelected(); return true; }
    return false;
  }

  // ---------------------------------------------------------------- keyboard shortcuts
  let inputMode = 'pointer';
  document.addEventListener('pointerdown', () => { inputMode = 'pointer'; }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Tab') inputMode = 'keyboard'; }, true);
  const SHORTCUTS = [
    ['Move around', [
      [['W', '↑'], 'Previous section in the menu'],
      [['S', '↓'], 'Next section in the menu'],
      [['A', '←'], 'Step back on this page (month, period, range or filter)'],
      [['D', '→'], 'Step forward on this page'],
      [['1'], 'Today'], [['2'], 'Journal'], [['3'], 'Calendar'], [['4'], 'Insights'],
    ]],
    ['Do things', [
      [['N'], 'Log a trade'],
      [['/'], 'Search the journal'],
      [['P'], "Today's plan"],
      [['C'], 'Size calculator'],
      [['I'], 'Import a CSV'],
      [['Ctrl', 'A'], 'Journal: select all trades (⌘A on Mac)'],
      [['Ctrl', 'Shift', 'S'], 'Share a P&L card (⌘⇧S on Mac)'],
      [['Delete'], 'Journal: delete the selected trades'],
      [['T'], 'Switch light or dark'],
      [[','], 'Settings'],
      [['?'], 'Show these shortcuts'],
      [['Esc'], 'Close a panel or stop selecting'],
    ]],
  ];
  const shortcutsOn = () => S.settings.shortcuts !== false;

  /** The shortcut legend shown in Settings. */
  function shortcutLegend() {
    return `<div class="keys">${SHORTCUTS.map(([title, rows]) => `<section><h3>${esc(title)}</h3><dl>${rows.map(([keys, label]) =>
      `<dt>${keys.map((k) => `<kbd>${esc(k)}</kbd>`).join('')}</dt><dd>${esc(label)}</dd>`).join('')}</dl></section>`).join('')}</div>`;
  }
  /** Open Settings scrolled to the keyboard shortcuts section. */
  function showShortcuts() {
    showSettings();
    setTimeout(() => {
      const sec = $('#st-keys');
      const body = $('#sheet-body');
      if (sec) { body.scrollTop += sec.getBoundingClientRect().top - body.getBoundingClientRect().top - 8; $('#st-shortcuts').focus({ preventScroll: true }); }
    }, 80);
  }

  /** Step the selected button in a segmented group (used by A / D). */
  function stepSeg(selector, dir) {
    const btns = $$(selector).filter((b) => b.offsetParent !== null);
    if (!btns.length) return;
    const i = btns.findIndex((b) => b.getAttribute('aria-pressed') === 'true');
    const next = btns[Math.max(0, Math.min(btns.length - 1, (i < 0 ? 0 : i) + dir))];
    if (next && next !== btns[i]) {
      const hadFocus = btns.includes(document.activeElement);
      next.click();
      if (hadFocus && inputMode === 'keyboard') next.focus({ preventScroll: true });
    }
  }
  function stepPage(dir) {
    if (S.view === 'calendar') actions[dir < 0 ? 'cal-prev' : 'cal-next']();
    else if (S.view === 'insights') stepSeg('[data-period]', dir);
    else if (S.view === 'today') stepSeg('[data-range]', dir);
    else if (S.view === 'journal') stepSeg('[data-res]', dir);
  }
  function goSection(i) {
    const v = VIEWS[(i + VIEWS.length) % VIEWS.length];
    const group = document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-navgroup]');
    if (location.hash !== `#${v}`) location.hash = v; else setView(v);
    if (group && inputMode === 'keyboard') {
      const target = group.querySelector(`[data-nav="${v}"]`);
      if (target) target.focus({ preventScroll: true });
    }
    document.documentElement.classList.add('kbd-active');
    clearTimeout(goSection.t); goSection.t = setTimeout(() => document.documentElement.classList.remove('kbd-active'), 1200);
  }

  function handleShortcut(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const el = document.activeElement;
    if (el && (/INPUT|TEXTAREA|SELECT/.test(el.tagName) || el.isContentEditable)) return;
    const k = e.key;
    const here = VIEWS.indexOf(S.view);
    // Arrow keys and ? always work (they don't type characters by accident).
    const always = {
      ArrowUp: () => goSection(here - 1), ArrowDown: () => goSection(here + 1),
      ArrowLeft: () => stepPage(-1), ArrowRight: () => stepPage(1),
      '?': () => showShortcuts(),
    };
    // Arrow keys keep their normal job on buttons and links (and scroll when nothing is focused).
    const arrowsFree = !el || el === document.body || el.closest('.nav, .tabbar');
    if (always[k] && (k === '?' || arrowsFree)) { e.preventDefault(); releaseClickFocus(); always[k](); return; }
    if (!shortcutsOn()) return;
    const single = {
      w: () => goSection(here - 1), s: () => goSection(here + 1),
      a: () => stepPage(-1), d: () => stepPage(1),
      1: () => goSection(0), 2: () => goSection(1), 3: () => goSection(2), 4: () => goSection(3),
      n: () => actions.log(),
      '/': () => { goSection(1); setTimeout(() => { setView('journal'); $('#q').focus(); }, 30); },
      p: () => { if (S.view !== 'today') goSection(0); showPlanSheet(); },
      i: () => showImport(),
      c: () => showCalc(),
      t: () => toggleTheme(),
      ',': () => showSettings(),
    };
    const fn = single[k.toLowerCase()];
    if (fn) { e.preventDefault(); releaseClickFocus(); fn(); }
  }

  /**
   * Shortcuts move the selection, not focus. If focus is still sitting on a
   * control the person clicked with the mouse, release it: otherwise the first
   * key press makes the browser draw a focus ring on that stale control.
   * Keyboard (Tab) users keep focus, and goSection/stepSeg move it along.
   */
  function releaseClickFocus() {
    const a = document.activeElement;
    if (inputMode === 'pointer' && a && a !== document.body && !/INPUT|TEXTAREA|SELECT/.test(a.tagName)) a.blur();
  }
  document.addEventListener('paste', (e) => {
    if (S.sheet !== 'log' && S.sheet !== 'playbook') return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (!item) return;
    e.preventDefault();
    if (S.sheet === 'playbook') { attachPlaybookImage(item.getAsFile()); return; }
    $('#lf-more').open = true; attachImage(item.getAsFile());
  });

  let qt;
  $('#q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => { S.filters.q = e.target.value; S.dayLimit = 20; renderJournal(); }, 120); });
  $('#f-setup').addEventListener('change', (e) => { S.filters.setup = e.target.value; renderJournal(); });
  $('#f-side').addEventListener('change', (e) => { S.filters.side = e.target.value; renderJournal(); });
  $('#f-from').addEventListener('change', (e) => { S.filters.from = e.target.value; renderJournal(); });
  $('#f-to').addEventListener('change', (e) => { S.filters.to = e.target.value; renderJournal(); });
  $('#f-grade').addEventListener('change', (e) => { S.filters.grade = e.target.value; S.dayLimit = 20; renderJournal(); });
  $('#f-acct').addEventListener('change', (e) => { S.filters.acct = e.target.value; S.dayLimit = 20; renderJournal(); });
  document.addEventListener('change', (e) => {
    const box = e.target.closest && e.target.closest('[data-rule]');
    if (!box) return;
    const plan = S.plans[todayStr()]; if (!plan) return;
    plan.rules = { ...(plan.rules || {}), [box.dataset.rule]: box.checked };
    savePlans(); renderPlan();
  });
  window.addEventListener('hashchange', () => setView(location.hash.slice(1)));
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S.view === 'today') renderEquity(); }, 120); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { Glass.refresh(); applyBackground(); render(); });
  let bgResize; window.addEventListener('resize', () => { clearTimeout(bgResize); bgResize = setTimeout(() => { applyBackground(); pillPlaced = false; tabPlaced = false; placeNavPill(); }, 200); });
  window.addEventListener('storage', (e) => {
    if (e.key === Store.KEYS.trades) { S._all = Store.loadTrades() || []; stampAccounts(); render(); }
    if (e.key === Store.KEYS.recaps) { S.recaps = Store.load('recaps', {}); render(); }
    if (e.key === Store.KEYS.settings) { S.settings = Store.loadSettings(); ensureAccounts(); render(); }
  });

  // ---------------------------------------------------------------- install as an app (PWA)
  let installPrompt = null;
  let waitingWorker = null;
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function appRowHtml() {
    if (isStandalone()) return '<p>You\'re using Zenith as an installed app. It opens offline and keeps your data on this device.</p>';
    if (installPrompt) return '<p>Install Zenith to open it from your home screen or dock, in its own window, even offline.</p><button class="btn primary" type="button" data-act="install">Install app</button>';
    if (isIOS()) return '<p>On iPhone or iPad, tap the Share button in Safari, then <b>Add to Home Screen</b>. Zenith then opens like an app, even offline.</p>';
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return '<p>Installing needs the site to be served over https (GitHub Pages does this). Open it from there to install.</p>';
    return '<p>Use your browser\'s Install or Add to Home Screen option to install Zenith. It then opens in its own window, even offline.</p>';
  }
  function refreshInstallUi() {
    $$('.install-btn').forEach((b) => { b.hidden = !installPrompt || isStandalone(); });
    const row = $('#app-row');
    if (row) row.innerHTML = appRowHtml();
  }
  async function installApp() {
    if (!installPrompt) { showSettings(); setTimeout(() => { const a = $('#st-app'); if (a) $('#sheet-body').scrollTop += a.getBoundingClientRect().top - $('#sheet-body').getBoundingClientRect().top - 8; }, 80); return; }
    const p = installPrompt;
    installPrompt = null;
    p.prompt();
    try { const { outcome } = await p.userChoice; if (outcome === 'accepted') toast('Installing Zenith'); } catch (e) { /* dismissed */ }
    refreshInstallUi();
  }
  function applyUpdate() {
    if (waitingWorker) waitingWorker.postMessage('skip-waiting');
    else location.reload();
  }
  function registerServiceWorker() {
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; refreshInstallUi(); });
    window.addEventListener('appinstalled', () => { installPrompt = null; refreshInstallUi(); toast('Zenith is installed'); });
    if (!('serviceWorker' in navigator) || !window.isSecureContext || location.protocol === 'file:') return;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading) { reloading = true; location.reload(); } });
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const offer = (worker) => {
        waitingWorker = worker;
        toast('A new version of Zenith is ready', null, { label: 'Reload', run: applyUpdate });
      };
      if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      });
    }).catch(() => { /* offline support unavailable; the site still works */ });
  }
  /** Home-screen shortcuts from the manifest: ?action=log or ?action=calc */
  function handleLaunchAction() {
    const params = new URLSearchParams(location.search);
    const act = params.get('action');
    if (!act) return;
    history.replaceState(null, '', location.pathname + location.hash);
    setTimeout(() => { if (act === 'log') actions.log(); else if (act === 'calc') showCalc(); }, 300);
  }

  // ---------------------------------------------------------------- init
  function init() {
    $('#sheet').inert = true;
    applySavedTheme();
    registerServiceWorker();
    applyOpaque();
    document.documentElement.classList.toggle('no-shortcuts', S.settings.shortcuts === false);
    applyBackground();
    Glass.refresh();
    ensureAccounts();
    const saved = Store.loadTrades();
    if (saved) S._all = saved;
    else if (!S.settings.seeded) {
      S._all = Store.generateDemoTrades();
      S.settings.seeded = true;
      stampAccounts();
      persistTrades(); persistSettings();
    }
    S._all = S._all.map((t) => ({ mistakes: [], notes: '', fees: 0, multiplier: 1, ...t }));
    stampAccounts();
    setView(location.hash.slice(1) || 'today');
    handleLaunchAction();
    maybeRemindBackup();
  }

  init();
})();
