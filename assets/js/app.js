/*
 * Zenith Journal — application controller (views, forms, modals).
 */
(function () {
  'use strict';
  const M = window.ZMetrics;
  const Store = window.ZStore;
  const Csv = window.ZCsv;
  const Charts = window.ZCharts;

  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

  const EMOTIONS = [
    { key: 'Focused', emoji: '🔥' },
    { key: 'Calm', emoji: '🧘' },
    { key: 'Confident', emoji: '💪' },
    { key: 'FOMO', emoji: '⚠️' },
    { key: 'Anxious', emoji: '😟' },
    { key: 'Revenge', emoji: '😤' },
  ];
  const emojiFor = (k) => (EMOTIONS.find((e) => e.key === k) || { emoji: '•' }).emoji;
  const RISK_LABELS = { price: 'Stop Loss Price ($)', dollars: 'Dollar Risk ($)', points: 'Risk Distance (pts)', rr: 'R-Multiple (R)' };
  const PAGE_SIZE = 25;

  // ---------------------------------------------------------------- state
  const state = {
    trades: [],
    settings: Store.loadSettings(),
    dayNotes: Store.loadDayNotes(),
    view: 'dashboard',
    timeframe: 'ALL',
    filters: { chip: 'ALL', q: '', setup: '', from: '', to: '' },
    sort: { key: 'ts', dir: -1 },
    page: 1,
    anPeriod: 'ALL',
    calMonth: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(),
    activeDay: null,
    form: { direction: 'LONG', riskMode: 'price', emotion: 'Focused', mistakes: new Set(), screenshot: null },
    deck: { index: 0, count: 4 },
    overlays: [],
    lastFocus: [],
    confirmCb: null,
  };

  // ---------------------------------------------------------------- helpers
  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const money = (n) => M.fmtMoney(n);
  const moneyAbs = (n) => `$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const moneyShort = (n) => {
    const a = Math.abs(n);
    const s = a >= 10000 ? `${(a / 1000).toFixed(1)}k` : a.toLocaleString('en-US', { maximumFractionDigits: 0 });
    return `${n < 0 ? '-' : n > 0 ? '+' : ''}$${s}`;
  };
  const price = (n) => `$${M.num(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  const fmtR = (r) => (Number.isFinite(r) ? `${r > 0 ? '+' : ''}${r.toFixed(2)}R` : '—');
  const fmtPF = (pf) => (pf === Infinity ? '∞' : pf.toFixed(2));
  const pnlClass = (n) => (n > 0 ? 'text-gain' : n < 0 ? 'text-loss' : 'theme-text-secondary');
  const todayStr = () => M.toDateStr(new Date());
  const fmtHold = (m) => (m === null || m === undefined ? '—' : m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)}m`);
  const fmtDateLong = (ds) => M.parseDate(ds).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  function dirBadge(dir) {
    return dir === 'SHORT' ? '<span class="badge-loss">SHORT</span>' : '<span class="badge-gain">LONG</span>';
  }

  function filterPeriod(trades, period) {
    if (!period || period === 'ALL') return trades;
    const days = parseInt(period, 10);
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - days);
    return trades.filter((t) => M.parseDate(t.date) >= cutoff);
  }

  let toastTimer = null;
  function toast(title, desc = '', type = 'success') {
    const el = $('#toast');
    $('#toast-title').textContent = title;
    $('#toast-desc').textContent = desc;
    const icon = $('#toast-icon');
    const map = {
      success: ['bg-gain/20 text-gain', 'fa-circle-check'],
      error: ['bg-loss/20 text-loss', 'fa-triangle-exclamation'],
      info: ['bg-accentCyan/20 text-accentCyan', 'fa-circle-info'],
    };
    const [cls, ic] = map[type] || map.success;
    icon.className = `w-7 h-7 rounded-xl flex items-center justify-center text-xs shrink-0 ${cls}`;
    icon.innerHTML = `<i class="fa-solid ${ic}" aria-hidden="true"></i>`;
    el.classList.remove('is-hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('is-hidden'), 3500);
  }

  function persistTrades() {
    if (!Store.saveTrades(state.trades)) {
      toast('Storage full', 'Could not save. Remove some screenshots or export a backup.', 'error');
      return false;
    }
    return true;
  }
  function persistSettings() { Store.saveSettings(state.settings); }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---------------------------------------------------------------- overlays
  const FOCUSABLE = 'button:not([disabled]), [href], input:not([type="hidden"]):not(.hidden), select, textarea, [tabindex]:not([tabindex="-1"])';

  function openOverlay(name) {
    const el = $(`[data-overlay="${name}"]`);
    if (!el || el.classList.contains('is-open')) return;
    state.lastFocus.push(document.activeElement);
    el.classList.add('is-open');
    el.setAttribute('aria-hidden', 'false');
    state.overlays.push(name);
    document.body.style.overflow = 'hidden';
    setTimeout(() => {
      const target = el.querySelector('[autofocus]') || $$(FOCUSABLE, el).find((n) => n.offsetParent !== null);
      if (target) target.focus({ preventScroll: true });
    }, 60);
  }

  function closeOverlay(name) {
    const n = name || state.overlays[state.overlays.length - 1];
    if (!n) return;
    const el = $(`[data-overlay="${n}"]`);
    if (!el) return;
    el.classList.remove('is-open');
    el.setAttribute('aria-hidden', 'true');
    state.overlays = state.overlays.filter((o) => o !== n);
    if (!state.overlays.length) document.body.style.overflow = '';
    const prev = state.lastFocus.pop();
    if (prev && prev.focus) prev.focus({ preventScroll: true });
    if (n === 'confirm') state.confirmCb = null;
  }

  function confirmDialog(title, desc, okLabel, cb) {
    $('#confirm-title').textContent = title;
    $('#confirm-desc').textContent = desc;
    $('#confirm-ok').textContent = okLabel || 'Delete';
    state.confirmCb = cb;
    openOverlay('confirm');
  }

  // ---------------------------------------------------------------- views / routing
  const VIEWS = ['dashboard', 'trades', 'calendar', 'analytics'];

  function setView(view) {
    if (!VIEWS.includes(view)) view = 'dashboard';
    state.view = view;
    $$('.view').forEach((v) => {
      const on = v.dataset.view === view;
      v.classList.toggle('hidden', !on);
      v.classList.toggle('is-active', on);
    });
    $$('[data-nav]').forEach((a) => {
      const on = a.dataset.nav === view;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    renderView();
  }

  function renderView() {
    renderHeader();
    if (state.view === 'dashboard') renderDashboard();
    else if (state.view === 'trades') renderTrades();
    else if (state.view === 'calendar') renderCalendar();
    else if (state.view === 'analytics') renderAnalytics();
  }

  function renderHeader() {
    $('#hdr-account-name').textContent = state.settings.accountName || 'Trading Account';
    $('#hdr-account-id').textContent = state.settings.accountId || '';
  }

  // ---------------------------------------------------------------- dashboard
  function renderDashboard() {
    const s = M.summarize(state.trades, M.num(state.settings.startingBalance));

    const pnlEl = $('#kpi-net-pnl');
    pnlEl.textContent = money(s.net);
    pnlEl.className = `text-3xl font-bold font-mono tracking-tight ${pnlClass(s.net)}`;
    const ret = $('#kpi-return');
    if (s.returnPct === null) ret.classList.add('hidden');
    else {
      ret.classList.remove('hidden');
      ret.textContent = `${s.returnPct >= 0 ? '+' : ''}${s.returnPct.toFixed(1)}%`;
      ret.className = s.returnPct >= 0 ? 'badge-gain badge-gain-pulse' : 'badge-loss';
    }
    $('#kpi-expectancy').textContent = money(s.expectancy);
    $('#kpi-win-rate').textContent = `${s.winRate.toFixed(1)}%`;
    $('#kpi-win-ratio').textContent = `(${s.wins}W / ${s.losses}L)`;
    const decided = s.wins + s.losses;
    $('#kpi-win-bar').style.width = `${decided ? s.winRate : 0}%`;
    $('#kpi-loss-bar').style.width = `${decided ? 100 - s.winRate : 0}%`;
    $('#kpi-profit-factor').textContent = fmtPF(s.profitFactor);
    $('#kpi-avg-r').textContent = fmtR(s.avgR);
    $('#kpi-payoff').innerHTML = `<span class="text-gain">${moneyShort(s.avgWin)}</span> : <span class="text-loss">${moneyShort(-s.avgLoss)}</span>`;
    $('#kpi-total-trades').textContent = s.count;
    $('#kpi-avg-hold').textContent = fmtHold(s.avgHold);
    const st = s.streaks.current;
    const streakEl = $('#kpi-streak');
    if (!st.type) { streakEl.textContent = '—'; streakEl.className = 'font-mono font-semibold theme-text-secondary'; }
    else {
      streakEl.textContent = st.type === 'W' ? `${st.count} Win${st.count > 1 ? 's' : ''}${st.count >= 3 ? ' 🔥' : ''}` : `${st.count} Loss${st.count > 1 ? 'es' : ''}`;
      streakEl.className = `font-mono font-semibold ${st.type === 'W' ? 'text-gain' : 'text-loss'}`;
    }

    renderRiskGuard();

    Charts.equity(state.trades, state.timeframe);
    Charts.hourly(state.trades);
    const prime = M.primeWindow(state.trades);
    $('#prime-window').textContent = prime ? prime.label : 'Not enough data';
    $('#prime-window').className = `text-xs font-mono font-semibold ${prime ? 'text-gain' : 'theme-text-muted'}`;

    const recent = [...state.trades].sort((a, b) => M.tradeTimestamp(b) - M.tradeTimestamp(a)).slice(0, 8);
    $('#recent-body').innerHTML = recent.length
      ? recent.map((t, i) => `
        <tr class="clickable animate-row" data-trade-id="${esc(t.id)}" style="animation-delay:${i * 0.04}s" tabindex="0">
          <td class="theme-text-muted">${esc(t.date)} <span class="opacity-70">${esc(t.time)}</span></td>
          <td class="font-bold theme-text-primary">${esc(t.ticker)}</td>
          <td>${dirBadge(t.direction)}</td>
          <td class="font-sans">${esc(t.setup)}</td>
          <td class="text-right font-bold ${pnlClass(t.pnl)}">${money(t.pnl)}</td>
          <td class="text-right text-accentCyan font-semibold">${fmtR(t.rMultiple)}</td>
        </tr>`).join('')
      : emptyRow(6, 'No trades yet. Click "Log Trade" to record your first execution.');

    $('#insights-list').innerHTML = M.insights(state.trades)
      .map((txt) => `<li class="flex gap-2.5"><i class="fa-solid fa-angle-right text-accentViolet mt-0.5" aria-hidden="true"></i><span>${esc(txt)}</span></li>`).join('');
  }

  function emptyRow(cols, msg) {
    return `<tr><td colspan="${cols}" class="text-center py-10 theme-text-muted font-sans whitespace-normal">${esc(msg)}</td></tr>`;
  }

  function renderRiskGuard() {
    const limit = M.num(state.settings.dailyLossLimit);
    const today = state.trades.filter((t) => t.date === todayStr());
    const net = M.round2(today.reduce((a, t) => a + t.pnl, 0));
    $('#risk-limit-val').textContent = limit > 0 ? moneyAbs(limit) : 'not set';
    const todayEl = $('#risk-today-pnl');
    todayEl.textContent = `${money(net)} (${today.length} trade${today.length === 1 ? '' : 's'})`;
    todayEl.className = `font-mono font-semibold ${pnlClass(net)}`;
    const bar = $('#risk-guard-bar');
    const status = $('#risk-guard-status');
    const pct = net < 0 && limit > 0 ? Math.min(100, (Math.abs(net) / limit) * 100) : 0;
    bar.style.width = `${pct}%`;
    $('#risk-guard-progress').setAttribute('aria-valuenow', pct.toFixed(0));
    if (limit <= 0) {
      bar.className = 'bg-gain h-full transition-all duration-500';
      status.className = 'badge-neutral';
      status.textContent = 'OFF';
    } else if (pct >= 100) {
      bar.className = 'bg-loss h-full transition-all duration-500';
      status.className = 'badge-loss animate-pulse';
      status.textContent = `LIMIT HIT · STOP TRADING (${pct.toFixed(0)}%)`;
    } else if (pct >= 50) {
      bar.className = 'bg-amber-400 h-full transition-all duration-500';
      status.className = 'badge bg-amber-500/10 text-amber-500 border-amber-500/30';
      status.textContent = `WARNING (${pct.toFixed(0)}% used)`;
    } else {
      bar.className = `${pct > 0 ? 'bg-amber-400' : 'bg-gain'} h-full transition-all duration-500`;
      status.className = 'badge-gain';
      status.textContent = `ACTIVE (${pct.toFixed(0)}% used)`;
    }
  }

  // ---------------------------------------------------------------- trade log
  function filteredTrades() {
    const f = state.filters;
    const q = f.q.trim().toLowerCase();
    let list = state.trades.filter((t) => {
      if (f.chip === 'WIN' && !(t.pnl > 0)) return false;
      if (f.chip === 'LOSS' && !(t.pnl < 0)) return false;
      if (f.chip === 'LONG' && t.direction !== 'LONG') return false;
      if (f.chip === 'SHORT' && t.direction !== 'SHORT') return false;
      if (f.chip === 'MISTAKE' && !(t.mistakes && t.mistakes.length)) return false;
      if (f.setup && t.setup !== f.setup) return false;
      if (f.from && t.date < f.from) return false;
      if (f.to && t.date > f.to) return false;
      if (q) {
        const hay = `${t.ticker} ${t.setup} ${t.notes || ''} ${t.emotion} ${(t.mistakes || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const { key, dir } = state.sort;
    list.sort((a, b) => {
      let va, vb;
      if (key === 'ts') { va = M.tradeTimestamp(a); vb = M.tradeTimestamp(b); }
      else { va = a[key]; vb = b[key]; }
      if (va === null || va === undefined) va = -Infinity;
      if (vb === null || vb === undefined) vb = -Infinity;
      if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * dir;
      return (va - vb) * dir || (M.tradeTimestamp(b) - M.tradeTimestamp(a));
    });
    return list;
  }

  function renderSetupFilter() {
    const sel = $('#filter-setup');
    const setups = [...new Set([...state.settings.strategies, ...state.trades.map((t) => t.setup)])].filter(Boolean).sort();
    const cur = state.filters.setup;
    sel.innerHTML = `<option value="">All setups</option>${setups.map((s) => `<option value="${esc(s)}"${s === cur ? ' selected' : ''}>${esc(s)}</option>`).join('')}`;
  }

  function renderTrades() {
    renderSetupFilter();
    const list = filteredTrades();
    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    state.page = Math.min(Math.max(1, state.page), pages);
    const pageItems = list.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);

    $('#visible-count').textContent = list.length;
    $('#total-count').textContent = state.trades.length;
    $('#page-label').textContent = `${state.page} / ${pages}`;
    $('#pager').classList.toggle('invisible', pages <= 1);
    const net = list.reduce((a, t) => a + t.pnl, 0);
    $('#filter-summary').innerHTML = list.length ? `Filtered net: <span class="${pnlClass(net)} font-semibold">${money(M.round2(net))}</span>` : '';

    $$('#view-trades th[data-sort]').forEach((th) => {
      const on = th.dataset.sort === state.sort.key;
      th.setAttribute('aria-sort', on ? (state.sort.dir === 1 ? 'ascending' : 'descending') : 'none');
      const icon = th.querySelector('.sort-icon');
      if (icon) icon.remove();
      if (on) th.insertAdjacentHTML('beforeend', ` <i class="fa-solid ${state.sort.dir === 1 ? 'fa-sort-up' : 'fa-sort-down'} sort-icon" aria-hidden="true"></i>`);
    });

    const tbody = $('#trade-table-body');
    if (!state.trades.length) { tbody.innerHTML = emptyRow(11, 'Your journal is empty. Log a trade or import a CSV from your broker.'); return; }
    if (!list.length) { tbody.innerHTML = emptyRow(11, 'No executions match your filters.'); return; }

    tbody.innerHTML = pageItems.map((t, idx) => `
      <tr class="clickable animate-row" data-trade-id="${esc(t.id)}" style="animation-delay:${Math.min(idx, 15) * 0.03}s" tabindex="0">
        <td class="theme-text-muted">${esc(t.date)} <span class="opacity-70">${esc(t.time)}</span></td>
        <td class="font-bold theme-text-primary">${esc(t.ticker)}${t.screenshot ? ' <i class="fa-solid fa-image text-accentCyan/70 text-[10px]" title="Has screenshot" aria-label="Has screenshot"></i>' : ''}</td>
        <td>${dirBadge(t.direction)}</td>
        <td class="font-sans">${esc(t.setup)}${t.mistakes && t.mistakes.length ? ` <span class="badge-loss ml-1" title="${esc(t.mistakes.join(', '))}">${t.mistakes.length} mistake${t.mistakes.length > 1 ? 's' : ''}</span>` : ''}</td>
        <td class="text-right">${price(t.entry)}</td>
        <td class="text-right">${price(t.exit)}</td>
        <td class="text-right">${esc(t.units)}${t.multiplier > 1 ? `<span class="theme-text-muted text-[10px]"> ×${esc(t.multiplier)}</span>` : ''}</td>
        <td class="text-right font-bold ${pnlClass(t.pnl)}">${money(t.pnl)}</td>
        <td class="text-right text-accentCyan font-semibold">${fmtR(t.rMultiple)}</td>
        <td class="text-center font-sans">${emojiFor(t.emotion)} ${esc(t.emotion)}</td>
        <td class="text-center">
          <button type="button" data-action="edit-trade" data-id="${esc(t.id)}" class="theme-text-muted hover:text-accentCyan transition p-1.5" aria-label="Edit ${esc(t.ticker)} trade"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>
          <button type="button" data-action="delete-trade" data-id="${esc(t.id)}" class="theme-text-muted hover:text-loss transition p-1.5" aria-label="Delete ${esc(t.ticker)} trade"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button>
        </td>
      </tr>`).join('');
  }

  // ---------------------------------------------------------------- calendar
  function renderCalendar() {
    const month = state.calMonth;
    const y = month.getFullYear(), m = month.getMonth();
    $('#cal-title').textContent = month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const daily = M.dailyPnl(state.trades);
    const prefix = `${y}-${String(m + 1).padStart(2, '0')}`;
    const monthDays = Object.entries(daily).filter(([d]) => d.startsWith(prefix));
    const monthNet = M.round2(monthDays.reduce((a, [, v]) => a + v.net, 0));
    const monthTrades = monthDays.reduce((a, [, v]) => a + v.count, 0);
    const green = monthDays.filter(([, v]) => v.net > 0).length;
    const netEl = $('#cal-month-pnl');
    netEl.textContent = money(monthNet);
    netEl.className = `text-base font-bold ${pnlClass(monthNet)}`;
    $('#cal-green-days').textContent = `${green} / ${monthDays.length}`;
    $('#cal-month-trades').textContent = monthTrades;

    const maxAbs = Math.max(1, ...monthDays.map(([, v]) => Math.abs(v.net)));
    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const weeks = Math.ceil((firstDow + daysInMonth) / 7);
    const start = new Date(y, m, 1 - firstDow);
    const today = todayStr();
    let html = '';
    for (let w = 0; w < weeks; w++) {
      let weekNet = 0, weekCount = 0;
      for (let d = 0; d < 7; d++) {
        const date = new Date(start);
        date.setDate(start.getDate() + w * 7 + d);
        const ds = M.toDateStr(date);
        const inMonth = date.getMonth() === m;
        const info = daily[ds];
        const hasNote = !!(state.dayNotes[ds] && state.dayNotes[ds].trim());
        let style = '';
        if (info) {
          weekNet += info.net; weekCount += info.count;
          const a = 0.1 + 0.4 * Math.min(1, Math.abs(info.net) / maxAbs);
          style = info.net > 0 ? `background: rgba(16,185,129,${a.toFixed(2)}); border-color: rgba(16,185,129,0.45);`
            : info.net < 0 ? `background: rgba(244,63,94,${a.toFixed(2)}); border-color: rgba(244,63,94,0.45);` : '';
        }
        const cls = ['cal-cell', info || hasNote ? 'has-trades' : '', ds === today ? 'is-today' : '', inMonth ? '' : 'is-outside'].join(' ');
        const label = `${fmtDateLong(ds)}${info ? `, ${money(info.net)}, ${info.count} trades` : ''}`;
        html += `<button type="button" class="${cls}" data-day="${ds}" style="${style}" aria-label="${esc(label)}">
          <span class="flex items-center justify-between w-full"><span class="text-[11px] font-semibold theme-text-secondary">${date.getDate()}</span>${hasNote ? '<i class="fa-solid fa-book-open text-[9px] text-accentViolet" aria-hidden="true"></i>' : ''}</span>
          ${info ? `<span class="font-mono"><span class="block text-[10px] sm:text-xs font-bold ${pnlClass(info.net)} dark:brightness-125 truncate">${moneyShort(info.net)}</span><span class="hidden sm:block text-[9px] theme-text-muted">${info.count} trade${info.count > 1 ? 's' : ''} · ${info.wins}W/${info.losses}L</span></span>` : ''}
        </button>`;
      }
      html += `<div class="hidden lg:flex cal-cell flex-col items-end justify-center font-mono subtle-bg" aria-label="Week total">
        <span class="text-[9px] uppercase theme-text-muted">Week ${w + 1}</span>
        <span class="text-xs font-bold ${pnlClass(weekNet)}">${weekCount ? moneyShort(M.round2(weekNet)) : '—'}</span>
        <span class="text-[9px] theme-text-muted">${weekCount ? `${weekCount} trades` : ''}</span></div>`;
    }
    $('#cal-grid').innerHTML = html;
  }

  function openDay(ds) {
    state.activeDay = ds;
    const list = state.trades.filter((t) => t.date === ds).sort((a, b) => M.tradeTimestamp(a) - M.tradeTimestamp(b));
    const s = M.summarize(list);
    $('#day-content').innerHTML = `
      <span class="text-xs font-mono uppercase tracking-wider text-accentViolet">Daily Recap</span>
      <h2 id="day-title" class="text-xl font-bold theme-text-primary mt-1">${esc(fmtDateLong(ds))}</h2>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-5 font-mono">
        ${statTile('Net P&L', money(s.net), pnlClass(s.net))}
        ${statTile('Trades', s.count)}
        ${statTile('Win Rate', `${s.winRate.toFixed(0)}%`)}
        ${statTile('Fees', moneyAbs(s.fees))}
      </div>
      <div class="mt-5 overflow-x-auto rounded-xl border theme-border">
        <table class="tbl"><thead><tr><th>Time</th><th>Ticker</th><th>Dir</th><th>Setup</th><th class="text-right">P&amp;L</th><th class="text-right">R</th></tr></thead>
        <tbody class="font-mono">${list.length ? list.map((t) => `
          <tr class="clickable" data-trade-id="${esc(t.id)}" tabindex="0">
            <td class="theme-text-muted">${esc(t.time)}</td><td class="font-bold theme-text-primary">${esc(t.ticker)}</td><td>${dirBadge(t.direction)}</td>
            <td class="font-sans">${esc(t.setup)}</td><td class="text-right font-bold ${pnlClass(t.pnl)}">${money(t.pnl)}</td><td class="text-right text-accentCyan">${fmtR(t.rMultiple)}</td>
          </tr>`).join('') : emptyRow(6, 'No trades on this day.')}</tbody></table>
      </div>`;
    $('#day-notes').value = state.dayNotes[ds] || '';
    openOverlay('day');
  }

  function statTile(label, value, cls = 'theme-text-primary') {
    return `<div class="glass-card rounded-xl p-3"><span class="kpi-label block">${esc(label)}</span><span class="text-base sm:text-lg font-bold font-mono ${cls}">${esc(value)}</span></div>`;
  }

  // ---------------------------------------------------------------- analytics
  function renderAnalytics() {
    const list = filterPeriod(state.trades, state.anPeriod);
    const s = M.summarize(list, M.num(state.settings.startingBalance));
    const tiles = [
      ['Net P&L', money(s.net), pnlClass(s.net)],
      ['Win Rate', `${s.winRate.toFixed(1)}%`],
      ['Profit Factor', fmtPF(s.profitFactor)],
      ['Expectancy', money(s.expectancy), pnlClass(s.expectancy)],
      ['Avg R', fmtR(s.avgR), 'text-accentCyan'],
      ['Max Drawdown', s.drawdown.amount ? `-${moneyAbs(s.drawdown.amount)}` : '$0.00', 'text-loss'],
      ['Avg Win', moneyAbs(s.avgWin), 'text-gain'],
      ['Avg Loss', moneyAbs(s.avgLoss), 'text-loss'],
      ['Largest Win', money(s.largestWin), 'text-gain'],
      ['Largest Loss', money(s.largestLoss), 'text-loss'],
      ['Total Fees', moneyAbs(s.fees)],
      ['Best/Worst Streak', `${s.streaks.longestWin}W / ${s.streaks.longestLoss}L`],
    ];
    $('#an-stats').innerHTML = tiles.map(([l, v, c]) => statTile(l, v, c)).join('');

    Charts.setups(list);
    Charts.weekdays(list);
    Charts.emotions(list);
    Charts.rDist(list);

    const setups = M.groupBy(list, (t) => t.setup);
    $('#an-setup-body').innerHTML = setups.length ? setups.map((r) => `
      <tr><td class="font-sans theme-text-primary font-medium">${esc(r.key)}</td><td class="text-right">${r.count}</td><td class="text-right">${r.winRate.toFixed(0)}%</td>
      <td class="text-right text-accentCyan">${fmtR(r.avgR)}</td><td class="text-right font-bold ${pnlClass(r.net)}">${money(r.net)}</td></tr>`).join('') : emptyRow(5, 'No trades in this period.');

    const groupRows = [];
    const section = (title) => groupRows.push(`<tr><td colspan="4" class="font-sans text-[10px] uppercase tracking-wider text-accentViolet font-bold subtle-bg">${esc(title)}</td></tr>`);
    const row = (r, label) => groupRows.push(`<tr><td class="font-sans theme-text-primary">${esc(label ?? r.key)}</td><td class="text-right">${r.count}</td><td class="text-right">${r.winRate.toFixed(0)}%</td><td class="text-right font-bold ${pnlClass(r.net)}">${money(r.net)}</td></tr>`);
    if (list.length) {
      section('Direction');
      M.groupBy(list, (t) => t.direction, ['LONG', 'SHORT']).forEach((r) => row(r, r.key === 'LONG' ? 'Long' : 'Short'));
      section('Top symbols');
      const syms = M.groupBy(list, (t) => t.ticker);
      [...syms.slice(0, 4), ...syms.slice(4).slice(-2)].forEach((r) => row(r));
      const mistakes = M.groupBy(list, (t) => t.mistakes || []);
      if (mistakes.length) { section('Mistakes (cost)'); mistakes.sort((a, b) => a.net - b.net).forEach((r) => row(r)); }
      const holdRows = M.groupBy(list.filter((t) => Number.isFinite(t.holdMinutes)), (t) => (t.holdMinutes < 5 ? '< 5 min' : t.holdMinutes < 15 ? '5–15 min' : t.holdMinutes < 60 ? '15–60 min' : '60+ min'), ['< 5 min', '5–15 min', '15–60 min', '60+ min']).filter((r) => r.count);
      if (holdRows.length) { section('Hold time'); holdRows.forEach((r) => row(r)); }
    }
    $('#an-group-body').innerHTML = groupRows.length ? groupRows.join('') : emptyRow(4, 'No trades in this period.');
  }

  // ---------------------------------------------------------------- trade detail
  function showTradeDetail(id) {
    const t = state.trades.find((x) => String(x.id) === String(id));
    if (!t) return;
    const pts = M.pointDiff(t.direction, t.entry, t.exit);
    const info = [
      ['Entry', price(t.entry)], ['Exit', price(t.exit)], ['Units', `${t.units}${t.multiplier > 1 ? ` × ${t.multiplier}` : ''}`],
      ['Points', `${pts >= 0 ? '+' : ''}${M.round2(pts)}`], ['Fees', moneyAbs(M.num(t.fees))], ['Risk', t.riskDollars ? moneyAbs(t.riskDollars) : '—'],
      ['Stop', t.riskMode === 'price' && t.riskValue ? price(t.riskValue) : '—'], ['Hold', fmtHold(t.holdMinutes)], ['Asset', t.assetClass || 'STOCK'],
    ];
    $('#detail-content').innerHTML = `
      <div class="flex flex-wrap items-center gap-2 pr-10">
        <span class="text-xs font-mono theme-text-muted">${esc(fmtDateLong(t.date))} · ${esc(t.time)}</span>
      </div>
      <div class="flex flex-wrap items-end justify-between gap-4 mt-2">
        <div class="flex items-center gap-3">
          <h2 id="detail-title" class="text-3xl font-bold font-mono theme-text-primary">${esc(t.ticker)}</h2>
          ${dirBadge(t.direction)}
        </div>
        <div class="text-right">
          <div class="text-3xl font-extrabold font-mono ${pnlClass(t.pnl)}">${money(t.pnl)}</div>
          <div class="text-sm font-mono text-accentCyan font-semibold">${fmtR(t.rMultiple)}</div>
        </div>
      </div>
      <div class="flex flex-wrap gap-2 mt-4 text-xs">
        <span class="badge-neutral font-sans">${esc(t.setup)}</span>
        <span class="badge-neutral font-sans">${emojiFor(t.emotion)} ${esc(t.emotion)}</span>
        ${(t.mistakes || []).map((mk) => `<span class="badge-loss font-sans">${esc(mk)}</span>`).join('')}
      </div>
      <div class="grid grid-cols-3 gap-3 mt-5">
        ${info.map(([l, v]) => `<div class="subtle-bg border theme-border rounded-xl p-3"><span class="kpi-label block">${esc(l)}</span><span class="text-sm font-mono font-semibold theme-text-primary">${esc(v)}</span></div>`).join('')}
      </div>
      ${t.notes ? `<div class="mt-5"><span class="kpi-label block mb-1.5">Notes</span><p class="text-sm theme-text-secondary whitespace-pre-wrap leading-relaxed">${esc(t.notes)}</p></div>` : ''}
      ${t.screenshot ? `<div class="mt-5"><span class="kpi-label block mb-1.5">Chart</span><a href="${esc(t.screenshot)}" target="_blank" rel="noopener" title="Open full size"><img src="${esc(t.screenshot)}" alt="Chart screenshot for ${esc(t.ticker)} trade" class="w-full rounded-xl border theme-border"></a></div>` : ''}
      <div class="flex flex-wrap justify-end gap-2 mt-6 pt-5 border-t theme-border">
        <button type="button" class="btn-danger" data-action="delete-trade" data-id="${esc(t.id)}"><i class="fa-solid fa-trash-can" aria-hidden="true"></i>Delete</button>
        <button type="button" class="btn-ghost" data-action="duplicate-trade" data-id="${esc(t.id)}"><i class="fa-solid fa-copy" aria-hidden="true"></i>Duplicate</button>
        <button type="button" class="btn-primary" data-action="edit-trade" data-id="${esc(t.id)}"><i class="fa-solid fa-pen" aria-hidden="true"></i>Edit</button>
      </div>`;
    openOverlay('detail');
  }

  function deleteTrade(id) {
    const t = state.trades.find((x) => String(x.id) === String(id));
    if (!t) return;
    confirmDialog('Delete this trade?', `${t.ticker} ${t.direction} on ${t.date} (${money(t.pnl)}) will be permanently removed.`, 'Delete', () => {
      state.trades = state.trades.filter((x) => String(x.id) !== String(id));
      persistTrades();
      closeOverlay('confirm');
      if (state.overlays.includes('detail')) closeOverlay('detail');
      if (state.overlays.includes('day')) openDayRefresh();
      renderView();
      toast('Trade deleted', 'Analytics updated.');
    });
  }

  function openDayRefresh() {
    if (!state.activeDay) return;
    closeOverlay('day');
    openDay(state.activeDay);
  }

  // ---------------------------------------------------------------- trade form
  function renderFormChoices() {
    $('#form-setup').innerHTML = state.settings.strategies.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    $('#emotion-group').innerHTML = EMOTIONS.map((e) => `
      <button type="button" class="emo-btn${e.key === state.form.emotion ? ' is-active' : ''}" data-emotion="${esc(e.key)}" role="radio" aria-checked="${e.key === state.form.emotion}">
        <span aria-hidden="true">${e.emoji}</span><span class="text-[10px]">${esc(e.key)}</span></button>`).join('');
    $('#mistake-group').innerHTML = state.settings.mistakeTags.map((mk) => `
      <button type="button" class="tag-toggle${state.form.mistakes.has(mk) ? ' is-active' : ''}" data-mistake="${esc(mk)}" aria-pressed="${state.form.mistakes.has(mk)}">${esc(mk)}</button>`).join('');
    const tickers = [...new Set(state.trades.map((t) => t.ticker))].slice(0, 50);
    $('#ticker-list').innerHTML = tickers.map((t) => `<option value="${esc(t)}"></option>`).join('');
  }

  function setDirection(dir) {
    state.form.direction = dir;
    $$('[data-direction]').forEach((b) => {
      const on = b.dataset.direction === dir;
      b.classList.toggle('is-long', on && dir === 'LONG');
      b.classList.toggle('is-short', on && dir === 'SHORT');
      b.setAttribute('aria-checked', on);
    });
    updatePreview();
  }

  function setRiskMode(mode) {
    state.form.riskMode = mode;
    $$('[data-risk-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.riskMode === mode));
    $('#risk-label').textContent = RISK_LABELS[mode];
    updatePreview();
  }

  function setEmotion(emo) {
    state.form.emotion = emo;
    $$('[data-emotion]').forEach((b) => { const on = b.dataset.emotion === emo; b.classList.toggle('is-active', on); b.setAttribute('aria-checked', on); });
  }

  function syncAssetClass() {
    const cls = $('#form-asset-class').value;
    $('#multiplier-container').classList.toggle('hidden', cls !== 'FUTURES');
    updatePreview();
  }

  function currentMultiplier() {
    const cls = $('#form-asset-class').value;
    if (cls === 'OPTIONS') return 100;
    if (cls === 'FUTURES') { const v = parseFloat($('#form-multiplier').value); return Number.isFinite(v) && v > 0 ? v : 1; }
    return 1;
  }

  function readForm() {
    const base = {
      direction: state.form.direction,
      entry: parseFloat($('#form-entry').value),
      exit: parseFloat($('#form-exit').value),
      units: parseFloat($('#form-units').value),
      multiplier: currentMultiplier(),
      fees: parseFloat($('#form-fees').value) || 0,
    };
    const riskValue = parseFloat($('#form-risk-val').value);
    return { base, riskValue: Number.isFinite(riskValue) ? riskValue : null };
  }

  function updatePreview() {
    const { base, riskValue } = readForm();
    const ok = [base.entry, base.exit, base.units].every((v) => Number.isFinite(v) && v > 0);
    const pnlEl = $('#preview-pnl');
    if (!ok) {
      pnlEl.textContent = '$0.00'; pnlEl.className = 'text-xs font-bold theme-text-secondary';
      $('#preview-risk-amt').textContent = '—'; $('#preview-rmult').textContent = '—';
      return;
    }
    const net = M.netPnl(base);
    pnlEl.textContent = money(net);
    pnlEl.className = `text-xs font-bold ${pnlClass(net)}`;
    const risk = M.computeRisk(state.form.riskMode, riskValue, base);
    $('#preview-risk-amt').textContent = risk ? `${moneyAbs(risk.dollarRisk)} (${M.round2(risk.pointRisk)} pts)` : '—';
    const r = state.form.riskMode === 'rr' && risk ? Math.sign(net || 1) * Math.abs(riskValue) : M.computeR(net, risk);
    $('#preview-rmult').textContent = fmtR(r);
  }

  function setScreenshot(dataUrl, name) {
    state.form.screenshot = dataUrl;
    $('#screenshot-preview-container').classList.toggle('hidden', !dataUrl);
    $('#screenshot-preview-img').src = dataUrl || '';
    $('#screenshot-filename').textContent = dataUrl ? (name || 'Screenshot attached') : 'Click, drop, or paste a chart image';
  }

  /** Downscale large images so they fit comfortably in localStorage. */
  function compressImage(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) { reject(new Error('Please choose an image file.')); return; }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read the image.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Unsupported image format.'));
        img.onload = () => {
          const maxW = 1400;
          const scale = Math.min(1, maxW / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function handleImageFile(file) {
    try {
      const url = await compressImage(file);
      setScreenshot(url, file.name || 'Pasted image');
    } catch (e) {
      toast('Screenshot not attached', e.message, 'error');
    }
  }

  function openTradeForm(trade, opts = {}) {
    const form = $('#trade-form');
    form.reset();
    $('#form-error').classList.add('hidden');
    $('#setup-custom-container').classList.add('hidden');
    $('#setup-select-container').classList.remove('hidden');
    const editing = trade && !opts.duplicate;
    state.form.mistakes = new Set(trade ? trade.mistakes || [] : []);
    state.form.emotion = trade ? trade.emotion : 'Focused';
    renderFormChoices();

    const now = new Date();
    $('#form-id').value = editing ? trade.id : '';
    $('#form-date').value = trade && !opts.duplicate ? trade.date : opts.date || todayStr();
    $('#form-time').value = trade ? trade.time : M.toTimeStr(now);
    $('#form-ticker').value = trade ? trade.ticker : '';
    $('#form-asset-class').value = trade ? trade.assetClass || (trade.multiplier > 1 ? 'FUTURES' : 'STOCK') : 'STOCK';
    $('#form-multiplier').value = trade && trade.multiplier > 1 ? trade.multiplier : state.settings.defaultMultiplier;
    $('#form-entry').value = trade ? trade.entry : '';
    $('#form-exit').value = trade ? trade.exit : '';
    $('#form-units').value = trade ? trade.units : '';
    $('#form-fees').value = trade ? M.num(trade.fees) : M.num(state.settings.defaultFees);
    $('#form-hold').value = trade && Number.isFinite(trade.holdMinutes) ? trade.holdMinutes : '';
    $('#form-notes').value = trade && !opts.duplicate ? trade.notes || '' : '';
    if (trade && trade.setup && !state.settings.strategies.includes(trade.setup)) {
      $('#form-setup').insertAdjacentHTML('beforeend', `<option value="${esc(trade.setup)}">${esc(trade.setup)}</option>`);
    }
    if (trade) $('#form-setup').value = trade.setup;
    $('#form-risk-val').value = trade && trade.riskValue !== null && trade.riskValue !== undefined ? trade.riskValue : '';
    setRiskMode(trade && trade.riskMode ? trade.riskMode : 'price');
    setDirection(trade ? trade.direction : 'LONG');
    setEmotion(state.form.emotion);
    setScreenshot(trade && !opts.duplicate ? trade.screenshot : null);
    syncAssetClass();

    $('#panel-title').textContent = editing ? `Edit ${trade.ticker} Trade` : 'Log New Trade';
    $('#form-submit').textContent = editing ? 'Update Trade' : 'Save Trade';
    openOverlay('panel');
    setTimeout(() => $('#form-ticker').focus(), 80);
  }

  function formError(msg, field) {
    const el = $('#form-error');
    el.textContent = msg;
    el.classList.remove('hidden');
    if (field) $(field).focus();
  }

  function submitTradeForm(e) {
    e.preventDefault();
    const ticker = $('#form-ticker').value.trim().toUpperCase();
    const date = $('#form-date').value;
    const time = $('#form-time').value || '09:30';
    const { base, riskValue } = readForm();
    if (!date) return formError('Please choose a trade date.', '#form-date');
    if (!ticker) return formError('Symbol is required.', '#form-ticker');
    if (!(base.entry > 0)) return formError('Entry price must be greater than 0.', '#form-entry');
    if (!(base.exit > 0)) return formError('Exit price must be greater than 0.', '#form-exit');
    if (!(base.units > 0)) return formError('Units must be greater than 0.', '#form-units');

    const pnl = M.netPnl(base);
    const risk = M.computeRisk(state.form.riskMode, riskValue, base);
    let rMultiple = M.computeR(pnl, risk);
    if (state.form.riskMode === 'rr' && risk) rMultiple = M.round2(Math.sign(pnl || 1) * Math.abs(riskValue));
    const hold = parseFloat($('#form-hold').value);
    const id = $('#form-id').value;
    const existing = id ? state.trades.find((t) => String(t.id) === id) : null;

    const trade = {
      id: existing ? existing.id : `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      date,
      time,
      ticker,
      direction: base.direction,
      assetClass: $('#form-asset-class').value,
      entry: base.entry,
      exit: base.exit,
      units: base.units,
      multiplier: base.multiplier,
      fees: base.fees,
      pnl,
      riskMode: risk ? state.form.riskMode : null,
      riskValue: risk ? riskValue : null,
      riskDollars: risk ? risk.dollarRisk : null,
      rMultiple,
      holdMinutes: Number.isFinite(hold) && hold >= 0 ? hold : null,
      setup: $('#form-setup').value || 'Unspecified',
      emotion: state.form.emotion,
      mistakes: [...state.form.mistakes],
      notes: $('#form-notes').value.trim(),
      screenshot: state.form.screenshot,
    };

    const prev = state.trades;
    state.trades = existing ? state.trades.map((t) => (t.id === existing.id ? trade : t)) : [trade, ...state.trades];
    if (!persistTrades()) {
      if (trade.screenshot) {
        // Retry without the image so the trade itself is not lost.
        trade.screenshot = null;
        state.trades = existing ? prev.map((t) => (t.id === existing.id ? trade : t)) : [trade, ...prev];
        if (!persistTrades()) { state.trades = prev; return; }
        toast('Saved without screenshot', 'Browser storage is full, so the image was dropped.', 'error');
      } else { state.trades = prev; return; }
    } else {
      toast(existing ? 'Trade updated' : 'Trade saved', `${ticker} ${base.direction} · ${money(pnl)}`);
    }
    closeOverlay('panel');
    if (state.overlays.includes('detail')) closeOverlay('detail');
    if (state.overlays.includes('day')) openDayRefresh();
    renderView();
    if (trade.date === todayStr() && pnl < 0) {
      const todayNet = state.trades.filter((t) => t.date === todayStr()).reduce((a, t) => a + t.pnl, 0);
      const limit = M.num(state.settings.dailyLossLimit);
      if (limit > 0 && -todayNet >= limit) setTimeout(() => toast('Daily loss limit reached', 'Your guard says stop trading for today. Protect your capital.', 'error'), 600);
    }
  }

  function saveCustomSetup() {
    const input = $('#custom-setup-input');
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    if (!state.settings.strategies.includes(name)) {
      state.settings.strategies = [...state.settings.strategies, name];
      persistSettings();
    }
    renderFormChoices();
    $('#form-setup').value = name;
    input.value = '';
    toggleCustomSetup(false);
    toast('Strategy saved', `"${name}" added to your playbook.`);
  }

  function toggleCustomSetup(force) {
    const custom = $('#setup-custom-container');
    const show = typeof force === 'boolean' ? force : custom.classList.contains('hidden');
    custom.classList.toggle('hidden', !show);
    $('#setup-select-container').classList.toggle('hidden', show);
    if (show) $('#custom-setup-input').focus();
  }

  // ---------------------------------------------------------------- review deck
  function buildDeck() {
    const period = $('#deck-period').value;
    const list = filterPeriod(state.trades, period);
    const s = M.summarize(list, M.num(state.settings.startingBalance));
    const d = M.discipline(list);
    const setups = M.groupBy(list, (t) => t.setup);
    const best = setups[0];
    const daily = Object.entries(M.dailyPnl(list)).sort((a, b) => b[1].net - a[1].net);
    const bestDay = daily[0];
    const periodLabel = { '7D': 'the last 7 days', '30D': 'the last 30 days', ALL: 'all time' }[period];
    const tips = M.insights(list).slice(0, 2);
    const ringPct = best ? Math.round(best.winRate) : 0;
    const share = best && s.grossWin > 0 && best.net > 0 ? Math.round((best.net / s.grossWin) * 100) : 0;

    const card = (num, color, kicker, title, body) => `
      <div class="w-full flex-shrink-0 flex flex-col justify-center space-y-5 px-1" role="tabpanel" aria-label="${esc(title)}">
        <div class="space-y-1"><span class="text-xs font-semibold ${color} uppercase tracking-widest font-mono">Card 0${num} / ${esc(kicker)}</span>
        <h3 class="text-2xl font-bold theme-text-primary tracking-tight">${esc(title)}</h3></div>${body}</div>`;

    const empty = '<p class="text-sm theme-text-secondary">No trades in this period yet. Switch the period above or log some trades.</p>';

    const slides = [
      card(1, 'text-accentViolet', 'Net P&L Summary', 'Realized Returns', list.length ? `
        <div class="py-2"><div class="text-4xl sm:text-5xl font-extrabold font-mono tracking-tight ${pnlClass(s.net)}">${money(s.net)}</div>
        <p class="text-xs theme-text-muted mt-2">${s.count} trades over ${esc(periodLabel)}${s.returnPct !== null ? ` · ${s.returnPct >= 0 ? '+' : ''}${s.returnPct.toFixed(2)}% on account` : ''}</p></div>
        <div class="grid grid-cols-3 gap-4 pt-4 border-t theme-border font-mono">
          <div><span class="text-[11px] theme-text-muted uppercase block">Win Rate</span><span class="text-lg font-bold theme-text-primary">${s.winRate.toFixed(1)}%</span></div>
          <div><span class="text-[11px] theme-text-muted uppercase block">Profit Factor</span><span class="text-lg font-bold text-accentCyan">${fmtPF(s.profitFactor)}</span></div>
          <div><span class="text-[11px] theme-text-muted uppercase block">Best Day</span><span class="text-lg font-bold ${bestDay ? pnlClass(bestDay[1].net) : ''}">${bestDay ? moneyShort(bestDay[1].net) : '—'}</span></div>
        </div>` : empty),
      card(2, 'text-accentCyan', 'Risk Profile', 'Drawdown & Risk', list.length ? `
        <div class="grid grid-cols-2 gap-4">
          <div class="glass-card rounded-2xl p-4"><span class="text-[10px] theme-text-muted uppercase font-mono block">Max Drawdown</span>
            <div class="text-2xl font-bold font-mono text-loss mt-1">-${s.drawdown.pct.toFixed(1)}%</div><span class="text-[10px] theme-text-muted mt-1 block">${moneyAbs(s.drawdown.amount)} peak-to-trough</span></div>
          <div class="glass-card rounded-2xl p-4"><span class="text-[10px] theme-text-muted uppercase font-mono block">Avg R-Multiple</span>
            <div class="text-2xl font-bold font-mono text-accentCyan mt-1">${fmtR(s.avgR)}</div><span class="text-[10px] theme-text-muted mt-1 block">${s.rCount} of ${s.count} trades had a stop</span></div>
        </div>
        <div class="subtle-bg rounded-xl p-3 border theme-border flex items-center justify-between text-xs"><span class="theme-text-secondary">Largest loss</span><span class="text-loss font-mono font-semibold">${money(s.largestLoss)}</span></div>
        <div class="subtle-bg rounded-xl p-3 border theme-border flex items-center justify-between text-xs"><span class="theme-text-secondary">Risk-per-trade consistency</span><span class="font-mono font-semibold ${d.riskConsistency === null ? 'theme-text-muted' : d.riskConsistency >= 70 ? 'text-gain' : 'text-amber-500'}">${d.riskConsistency === null ? 'Add stops to measure' : `${d.riskConsistency.toFixed(0)}%`}</span></div>` : empty),
      card(3, 'text-gain', 'Strategy Setup', 'Top Edge Pattern', best ? `
        <div class="glass-card rounded-2xl p-5 flex items-center justify-between gap-4">
          <div class="min-w-0"><span class="text-[10px] theme-text-muted uppercase font-mono">Best Performing</span>
            <div class="text-xl font-bold theme-text-primary mt-0.5 truncate">${esc(best.key)}</div>
            <div class="text-xs font-mono font-semibold mt-1 ${pnlClass(best.net)}">${money(best.net)} net · ${best.count} trades</div></div>
          <div class="w-16 h-16 rounded-full flex items-center justify-center shrink-0" style="background: conic-gradient(#10B981 ${ringPct * 3.6}deg, var(--card-border) 0);" aria-label="${ringPct}% win rate">
            <div class="w-12 h-12 rounded-full elevated-bg flex items-center justify-center font-mono font-bold text-xs theme-text-primary">${ringPct}%</div></div>
        </div>
        <p class="text-xs theme-text-secondary leading-relaxed">${best.net > 0 ? `${esc(best.key)} delivered your highest net P&L over ${esc(periodLabel)}${share ? `, accounting for ${share}% of gross profits` : ''}.` : 'None of your setups were net positive in this period. Review your playbook before adding size.'}
        ${setups.length > 1 ? ` Weakest: <span class="font-semibold ${pnlClass(setups[setups.length - 1].net)}">${esc(setups[setups.length - 1].key)} (${money(setups[setups.length - 1].net)})</span>.` : ''}</p>` : empty),
      card(4, 'text-amber-500', 'Behavior', 'Discipline Audit', list.length ? `
        <div class="space-y-3 text-xs">
          <div class="flex items-center justify-between pb-2 border-b theme-border"><span class="theme-text-secondary">Rule adherence (clean trades)</span><span class="font-mono font-bold ${d.adherence >= 80 ? 'text-gain' : d.adherence >= 60 ? 'text-amber-500' : 'text-loss'}">${d.adherence.toFixed(0)}%</span></div>
          <div class="flex items-center justify-between pb-2 border-b theme-border"><span class="theme-text-secondary">FOMO / Anxious / Revenge trades</span><span class="font-mono font-bold ${pnlClass(d.emotionalNet)}">${money(d.emotionalNet)} (${d.emotionalCount})</span></div>
          <div class="flex items-center justify-between pb-2 border-b theme-border"><span class="theme-text-secondary">Mistake-tagged trades</span><span class="font-mono font-bold ${pnlClass(d.mistakeNet)}">${money(d.mistakeNet)} (${d.mistakeCount})</span></div>
        </div>
        <div class="p-3.5 rounded-2xl bg-accentViolet/10 border border-accentViolet/30 text-xs space-y-1.5">
          <span class="font-bold text-accentViolet flex items-center gap-1.5"><i class="fa-solid fa-brain" aria-hidden="true"></i> Key Takeaways</span>
          ${tips.map((x) => `<p class="text-[11px] theme-text-secondary leading-relaxed">${esc(x)}</p>`).join('')}
        </div>` : empty),
    ];
    $('#carousel-track').innerHTML = slides.join('');
    state.deck.count = slides.length;
    $('#deck-dots').innerHTML = slides.map((_, i) => `<button type="button" role="tab" data-deck-dot="${i}" aria-label="Go to card ${i + 1}" class="w-3 h-3 rounded-full transition-all"></button>`).join('');
    goToDeckSlide(Math.min(state.deck.index, slides.length - 1));
  }

  function goToDeckSlide(i) {
    state.deck.index = i;
    $('#carousel-track').style.transform = `translateX(-${i * 100}%)`;
    $$('#carousel-track > div').forEach((el, idx) => { el.setAttribute('aria-hidden', idx !== i); el.inert = idx !== i; });
    $$('#deck-dots button').forEach((dot, idx) => {
      dot.className = `h-3 rounded-full transition-all ${idx === i ? 'w-6 bg-accentViolet' : 'w-3 bg-slate-500/40 hover:bg-slate-500/70'}`;
      dot.setAttribute('aria-selected', idx === i);
    });
    $('#deck-btn-prev').disabled = i === 0;
    const last = i === state.deck.count - 1;
    $('#deck-btn-next-text').textContent = last ? 'Complete Review ✓' : 'Next';
    $('#deck-btn-next-icon').classList.toggle('hidden', last);
  }

  function openDeck() {
    state.deck.index = 0;
    buildDeck();
    openOverlay('deck');
  }

  // ---------------------------------------------------------------- settings
  function openSettings(focusId) {
    const s = state.settings;
    $('#set-account-name').value = s.accountName;
    $('#set-account-id').value = s.accountId;
    $('#set-start-balance').value = s.startingBalance;
    $('#set-loss-limit').value = s.dailyLossLimit;
    $('#set-default-fees').value = s.defaultFees;
    $('#set-default-mult').value = s.defaultMultiplier;
    $('#set-auto-deck').checked = !!s.autoOpenDeck;
    renderSettingsLists();
    let bytes = 0;
    try { Object.keys(localStorage).filter((k) => k.startsWith('zenith')).forEach((k) => { bytes += (localStorage.getItem(k) || '').length * 2; }); } catch (e) { /* ignore */ }
    $('#storage-usage').textContent = `${state.trades.length} trades stored · approx. ${(bytes / 1024 / 1024).toFixed(2)} MB of browser storage used (browsers typically allow ~5 MB).`;
    openOverlay('settings');
    if (focusId) setTimeout(() => { const el = document.getElementById(focusId); if (el) { el.focus(); el.select && el.select(); } }, 120);
  }

  function renderSettingsLists() {
    const pill = (name, attr) => `<span class="badge-neutral font-sans text-[11px] flex items-center gap-1.5 py-1">${esc(name)}<button type="button" ${attr}="${esc(name)}" class="hover:text-loss" aria-label="Remove ${esc(name)}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></span>`;
    $('#set-strategies').innerHTML = state.settings.strategies.map((s) => pill(s, 'data-remove-strategy')).join('') || '<span class="text-xs theme-text-muted">No setups yet.</span>';
    $('#set-mistakes').innerHTML = state.settings.mistakeTags.map((s) => pill(s, 'data-remove-mistake')).join('') || '<span class="text-xs theme-text-muted">No tags yet.</span>';
  }

  function addListItem(inputSel, key) {
    const input = $(inputSel);
    const v = input.value.trim();
    if (!v) return;
    if (!state.settings[key].includes(v)) state.settings[key] = [...state.settings[key], v];
    input.value = '';
    persistSettings();
    renderSettingsLists();
  }

  function saveSettings(e) {
    e.preventDefault();
    const s = state.settings;
    s.accountName = $('#set-account-name').value.trim() || 'Trading Account';
    s.accountId = $('#set-account-id').value.trim();
    s.startingBalance = Math.max(0, parseFloat($('#set-start-balance').value) || 0);
    s.dailyLossLimit = Math.max(0, parseFloat($('#set-loss-limit').value) || 0);
    s.defaultFees = Math.max(0, parseFloat($('#set-default-fees').value) || 0);
    s.defaultMultiplier = Math.max(0, parseFloat($('#set-default-mult').value) || 1);
    s.autoOpenDeck = $('#set-auto-deck').checked;
    persistSettings();
    closeOverlay('settings');
    renderView();
    toast('Settings saved', `Daily loss limit: ${s.dailyLossLimit > 0 ? moneyAbs(s.dailyLossLimit) : 'off'}.`);
  }

  // ---------------------------------------------------------------- import / export
  function handleCSVFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { trades, skipped, errors } = Csv.importTrades(reader.result);
      if (!trades.length) { toast('Nothing imported', errors[0] || 'No valid rows found.', 'error'); return; }
      // Skip rows that look like exact duplicates of existing trades.
      const sig = (t) => [t.date, t.time, t.ticker, t.direction, t.entry, t.exit, t.units].join('|');
      const existing = new Set(state.trades.map(sig));
      const fresh = trades.filter((t) => !existing.has(sig(t)));
      const dupes = trades.length - fresh.length;
      fresh.forEach((t) => { if (t.setup && !state.settings.strategies.includes(t.setup)) state.settings.strategies.push(t.setup); });
      state.trades = [...fresh, ...state.trades];
      persistTrades();
      persistSettings();
      renderView();
      toast('CSV import complete', `${fresh.length} imported${dupes ? `, ${dupes} duplicates skipped` : ''}${skipped ? `, ${skipped} invalid rows` : ''}.`, fresh.length ? 'success' : 'info');
    };
    reader.readAsText(file);
  }

  function handleBackupFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try { data = Store.parseBackup(reader.result); } catch (e) { toast('Restore failed', e.message, 'error'); return; }
      confirmDialog('Restore backup?', `This replaces your current ${state.trades.length} trades with ${data.trades.length} trades from the backup.`, 'Restore', () => {
        state.trades = data.trades;
        state.settings = { ...Store.DEFAULT_SETTINGS, ...data.settings };
        state.dayNotes = data.dayNotes;
        persistTrades(); persistSettings(); Store.saveDayNotes(state.dayNotes);
        closeOverlay('confirm'); closeOverlay('settings');
        renderView();
        toast('Backup restored', `${data.trades.length} trades loaded.`);
      });
    };
    reader.readAsText(file);
  }

  // ---------------------------------------------------------------- events
  function onClick(e) {
    // Backdrop click closes the top overlay.
    if (e.target.classList && e.target.classList.contains('overlay')) { closeOverlay(e.target.dataset.overlay); return; }

    const actionEl = e.target.closest('[data-action]');
    if (actionEl) { handleAction(actionEl.dataset.action, actionEl, e); return; }

    const tf = e.target.closest('[data-timeframe]');
    if (tf) {
      state.timeframe = tf.dataset.timeframe;
      $$('[data-timeframe]').forEach((b) => b.classList.toggle('is-active', b === tf));
      Charts.equity(state.trades, state.timeframe);
      return;
    }
    const chip = e.target.closest('[data-chip]');
    if (chip) {
      state.filters.chip = chip.dataset.chip; state.page = 1;
      $$('[data-chip]').forEach((b) => b.classList.toggle('is-active', b === chip));
      renderTrades();
      return;
    }
    const sortTh = e.target.closest('th[data-sort]');
    if (sortTh) {
      const key = sortTh.dataset.sort;
      state.sort = { key, dir: state.sort.key === key ? -state.sort.dir : key === 'ts' || key === 'pnl' || key === 'rMultiple' ? -1 : 1 };
      renderTrades();
      return;
    }
    const an = e.target.closest('[data-an-period]');
    if (an) {
      state.anPeriod = an.dataset.anPeriod;
      $$('[data-an-period]').forEach((b) => b.classList.toggle('is-active', b === an));
      renderAnalytics();
      return;
    }
    const rm = e.target.closest('[data-risk-mode]');
    if (rm) { setRiskMode(rm.dataset.riskMode); return; }
    const dir = e.target.closest('[data-direction]');
    if (dir) { setDirection(dir.dataset.direction); return; }
    const emo = e.target.closest('[data-emotion]');
    if (emo) { setEmotion(emo.dataset.emotion); return; }
    const mk = e.target.closest('[data-mistake]');
    if (mk) {
      const k = mk.dataset.mistake;
      if (state.form.mistakes.has(k)) state.form.mistakes.delete(k); else state.form.mistakes.add(k);
      mk.classList.toggle('is-active', state.form.mistakes.has(k));
      mk.setAttribute('aria-pressed', state.form.mistakes.has(k));
      return;
    }
    const dot = e.target.closest('[data-deck-dot]');
    if (dot) { goToDeckSlide(parseInt(dot.dataset.deckDot, 10)); return; }
    const day = e.target.closest('[data-day]');
    if (day) {
      openDay(day.dataset.day);
      return;
    }
    const rs = e.target.closest('[data-remove-strategy]');
    if (rs) { state.settings.strategies = state.settings.strategies.filter((s) => s !== rs.dataset.removeStrategy); persistSettings(); renderSettingsLists(); return; }
    const rmk = e.target.closest('[data-remove-mistake]');
    if (rmk) { state.settings.mistakeTags = state.settings.mistakeTags.filter((s) => s !== rmk.dataset.removeMistake); persistSettings(); renderSettingsLists(); return; }
    const row = e.target.closest('[data-trade-id]');
    if (row) { showTradeDetail(row.dataset.tradeId); }
  }

  function handleAction(action, el) {
    switch (action) {
      case 'new-trade': openTradeForm(null); break;
      case 'edit-trade': {
        const t = state.trades.find((x) => String(x.id) === el.dataset.id);
        if (t) { if (state.overlays.includes('detail')) closeOverlay('detail'); openTradeForm(t); }
        break;
      }
      case 'duplicate-trade': {
        const t = state.trades.find((x) => String(x.id) === el.dataset.id);
        if (t) { closeOverlay('detail'); openTradeForm(t, { duplicate: true }); }
        break;
      }
      case 'delete-trade': deleteTrade(el.dataset.id); break;
      case 'close-overlay': closeOverlay(el.closest('[data-overlay]').dataset.overlay); break;
      case 'toggle-theme': toggleTheme(); break;
      case 'open-settings': openSettings(el.dataset.focus); break;
      case 'open-deck': openDeck(); break;
      case 'deck-prev': if (state.deck.index > 0) goToDeckSlide(state.deck.index - 1); break;
      case 'deck-next':
        if (state.deck.index < state.deck.count - 1) goToDeckSlide(state.deck.index + 1);
        else { closeOverlay('deck'); toast('Review complete', 'Nice work. Carry those takeaways into your next session.'); }
        break;
      case 'toggle-custom-setup': toggleCustomSetup(); break;
      case 'save-custom-setup': saveCustomSetup(); break;
      case 'remove-screenshot': setScreenshot(null); $('#chart-screenshot-input').value = ''; break;
      case 'export-csv': {
        const list = filteredTrades();
        if (!list.length) { toast('Nothing to export', 'No trades match the current filters.', 'info'); break; }
        download(`zenith-trades-${todayStr()}.csv`, Csv.exportTrades(list), 'text/csv;charset=utf-8');
        toast('CSV exported', `${list.length} trades downloaded.`);
        break;
      }
      case 'clear-filters':
        state.filters = { chip: 'ALL', q: '', setup: '', from: '', to: '' };
        state.page = 1;
        $('#trade-search').value = ''; $('#filter-from').value = ''; $('#filter-to').value = '';
        $$('[data-chip]').forEach((b) => b.classList.toggle('is-active', b.dataset.chip === 'ALL'));
        renderTrades();
        break;
      case 'page-prev': state.page--; renderTrades(); break;
      case 'page-next': state.page++; renderTrades(); break;
      case 'cal-prev': state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() - 1, 1); renderCalendar(); break;
      case 'cal-next': state.calMonth = new Date(state.calMonth.getFullYear(), state.calMonth.getMonth() + 1, 1); renderCalendar(); break;
      case 'cal-today': { const d = new Date(); state.calMonth = new Date(d.getFullYear(), d.getMonth(), 1); renderCalendar(); break; }
      case 'save-day-notes': {
        const v = $('#day-notes').value;
        if (v.trim()) state.dayNotes[state.activeDay] = v; else delete state.dayNotes[state.activeDay];
        if (!Store.saveDayNotes(state.dayNotes)) { toast('Storage full', 'Journal entry could not be saved.', 'error'); break; }
        closeOverlay('day');
        if (state.view === 'calendar') renderCalendar();
        toast('Journal saved', fmtDateLong(state.activeDay));
        break;
      }
      case 'day-log-trade': { const ds = state.activeDay; closeOverlay('day'); openTradeForm(null, { date: ds }); break; }
      case 'add-strategy': addListItem('#set-new-strategy', 'strategies'); break;
      case 'add-mistake': addListItem('#set-new-mistake', 'mistakeTags'); break;
      case 'export-backup':
        download(`zenith-backup-${todayStr()}.json`, Store.backup(state.trades, state.settings, state.dayNotes), 'application/json');
        toast('Backup downloaded', 'Keep it somewhere safe.');
        break;
      case 'load-demo':
        confirmDialog('Load demo data?', 'Sample trades from the last 6 weeks will be added alongside your existing trades. You can delete them later.', 'Load demo', () => {
          const demo = Store.generateDemoTrades().filter((d) => !state.trades.some((t) => t.id === d.id));
          state.trades = [...demo, ...state.trades];
          persistTrades();
          closeOverlay('confirm'); closeOverlay('settings');
          renderView();
          toast('Demo data loaded', `${demo.length} sample trades added.`);
        });
        break;
      case 'clear-all':
        confirmDialog('Delete ALL trades?', `This permanently removes all ${state.trades.length} trades and daily journal entries from this browser. Export a backup first if you might need them.`, 'Delete everything', () => {
          state.trades = [];
          state.dayNotes = {};
          persistTrades();
          Store.saveDayNotes(state.dayNotes);
          closeOverlay('confirm'); closeOverlay('settings');
          renderView();
          toast('Journal cleared', 'Start fresh by logging a trade.', 'info');
        });
        break;
      case 'confirm-ok': if (state.confirmCb) state.confirmCb(); break;
      case 'confirm-cancel': closeOverlay('confirm'); break;
      default: break;
    }
  }

  function toggleTheme() {
    const html = document.documentElement;
    const toLight = html.classList.contains('dark');
    html.classList.toggle('dark', !toLight);
    html.classList.toggle('light', toLight);
    Store.setTheme(toLight ? 'light' : 'dark');
    document.querySelector('meta[name="theme-color"]').setAttribute('content', toLight ? '#F8FAFC' : '#07090E');
    Charts.reset();
    renderView();
  }

  function onKeydown(e) {
    if (e.key === 'Escape' && state.overlays.length) { e.preventDefault(); closeOverlay(); return; }
    // Keyboard activation for clickable rows.
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('tr[data-trade-id]')) {
      e.preventDefault();
      showTradeDetail(e.target.dataset.tradeId);
      return;
    }
    // Focus trap inside the top-most dialog.
    if (e.key === 'Tab' && state.overlays.length) {
      const el = $(`[data-overlay="${state.overlays[state.overlays.length - 1]}"]`);
      const nodes = $$(FOCUSABLE, el).filter((n) => n.offsetParent !== null && !n.closest('[inert]'));
      if (!nodes.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if (state.overlays.length || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
    if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openTradeForm(null); }
  }

  function bind() {
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeydown);
    window.addEventListener('hashchange', () => setView(location.hash.slice(1)));

    $('#trade-form').addEventListener('submit', submitTradeForm);
    $('#settings-form').addEventListener('submit', saveSettings);
    ['#form-entry', '#form-exit', '#form-units', '#form-fees', '#form-risk-val', '#form-multiplier'].forEach((s) => $(s).addEventListener('input', updatePreview));
    $('#form-asset-class').addEventListener('change', syncAssetClass);
    $('#custom-setup-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveCustomSetup(); } });
    $('#set-new-strategy').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addListItem('#set-new-strategy', 'strategies'); } });
    $('#set-new-mistake').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addListItem('#set-new-mistake', 'mistakeTags'); } });

    $('#chart-screenshot-input').addEventListener('change', (e) => handleImageFile(e.target.files[0]));
    const drop = $('#screenshot-drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('border-accentCyan'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('border-accentCyan'); }));
    drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) handleImageFile(f); });
    document.addEventListener('paste', (e) => {
      if (!state.overlays.includes('panel')) return;
      const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
      if (item) { e.preventDefault(); handleImageFile(item.getAsFile()); }
    });

    $('#csv-file-input').addEventListener('change', (e) => { handleCSVFile(e.target.files[0]); e.target.value = ''; });
    $('#backup-file-input').addEventListener('change', (e) => { handleBackupFile(e.target.files[0]); e.target.value = ''; });

    let searchTimer;
    $('#trade-search').addEventListener('input', (e) => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { state.filters.q = e.target.value; state.page = 1; renderTrades(); }, 120);
    });
    $('#filter-setup').addEventListener('change', (e) => { state.filters.setup = e.target.value; state.page = 1; renderTrades(); });
    $('#filter-from').addEventListener('change', (e) => { state.filters.from = e.target.value; state.page = 1; renderTrades(); });
    $('#filter-to').addEventListener('change', (e) => { state.filters.to = e.target.value; state.page = 1; renderTrades(); });
    $('#deck-period').addEventListener('change', () => { state.deck.index = 0; buildDeck(); });

    // Swipe between deck cards on touch screens.
    let touchX = null;
    const track = $('#carousel-track');
    track.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
    track.addEventListener('touchend', (e) => {
      if (touchX === null) return;
      const dx = e.changedTouches[0].clientX - touchX;
      if (Math.abs(dx) > 50) goToDeckSlide(Math.max(0, Math.min(state.deck.count - 1, state.deck.index + (dx < 0 ? 1 : -1))));
      touchX = null;
    });

    // Keep in sync if the journal is edited in another tab.
    window.addEventListener('storage', (e) => {
      if (e.key === Store.KEYS.trades) { state.trades = Store.loadTrades() || []; renderView(); }
      if (e.key === Store.KEYS.settings) { state.settings = Store.loadSettings(); renderView(); }
    });
  }

  // ---------------------------------------------------------------- init
  function init() {
    const saved = Store.loadTrades();
    if (saved) state.trades = saved;
    else if (!state.settings.seeded) {
      state.trades = Store.generateDemoTrades();
      state.settings.seeded = true;
      persistTrades();
      persistSettings();
      setTimeout(() => toast('Demo journal loaded', 'Explore with sample trades. Clear them anytime in Settings.', 'info'), 900);
    }
    // Normalise any legacy records.
    state.trades = state.trades.map((t) => ({ mistakes: [], notes: '', fees: 0, multiplier: 1, ...t }));

    if (typeof Chart !== 'undefined') {
      Chart.defaults.font.family = 'Inter, sans-serif';
    }
    bind();
    setView(location.hash.slice(1) || 'dashboard');

    if (state.settings.autoOpenDeck && state.trades.length && state.settings.lastDeckShown !== todayStr()) {
      state.settings.lastDeckShown = todayStr();
      persistSettings();
      setTimeout(openDeck, 700);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
