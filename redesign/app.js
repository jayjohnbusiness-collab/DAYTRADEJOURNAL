/*
 * Zenith Journal (redesign) — UI controller.
 * Uses the shared, tested data layer: assets/js/metrics.js, csv.js, store.js.
 * Same storage keys as the original site, so existing journals carry over.
 */
(() => {
  'use strict';
  const M = window.ZMetrics;
  const Csv = window.ZCsv;
  const Store = window.ZStore;
  const Glass = window.ZGlass || { refresh() {}, setSheet() {} };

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
  const RISK_LABEL = { price: 'Stop price', dollars: '$ risk', points: 'Risk (pts)', rr: 'R multiple' };

  // ---------------------------------------------------------------- state
  const S = {
    trades: [],
    settings: Store.loadSettings(),
    dayNotes: Store.loadDayNotes(),
    view: 'today',
    range: 30,
    period: 7,
    filters: { res: 'all', q: '', setup: '', side: '', from: '', to: '' },
    dayLimit: 20,
    cal: (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); })(),
    sheet: null,
  };

  function persistTrades() {
    if (Store.saveTrades(S.trades)) return true;
    toast('Browser storage is full. Remove some screenshots or export a backup.', 'warn');
    return false;
  }
  const persistSettings = () => Store.saveSettings(S.settings);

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
    return `<button type="button" class="row" data-trade="${esc(t.id)}">
      <span class="t num">${esc(when)}</span>
      <span class="sym">${esc(t.ticker)}${t.mistakes && t.mistakes.length ? '<span class="flag" title="Has a mistake tag"></span>' : ''}${t.screenshot ? '<svg class="icon tiny" aria-label="Has screenshot"><use href="#i-image"/></svg>' : ''}</span>
      <span class="side">${sideLabel(t.direction)}</span>
      <span class="setup">${esc(t.setup)}</span>
      <span class="r num">${fR(t.rMultiple)}</span>
      <span class="pl num ${cls(t.pnl)}">${money(t.pnl)}</span>
    </button>`;
  }

  function equitySVG(list) {
    const wrap = $('#equity');
    const w = Math.max(280, wrap.clientWidth || 600), h = 240, padB = 22, padT = 16, gut = 70;
    const ord = sorted(list);
    const pts = [0]; let cum = 0;
    for (const t of ord) { cum += t.pnl; pts.push(r2(cum)); }
    if (ord.length < 2) { wrap.innerHTML = '<p class="empty">Log at least two trades in this range to draw the curve.</p>'; return; }
    const min = Math.min(0, ...pts), max = Math.max(0, ...pts), span = max - min || 1;
    const x = (i) => (i / (pts.length - 1)) * (w - gut);
    const y = (v) => padT + (1 - (v - min) / span) * (h - padT - padB);
    const line = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
    const end = pts[pts.length - 1];
    const color = end >= 0 ? 'var(--gain)' : 'var(--loss)';
    const area = `${line}L${x(pts.length - 1).toFixed(1)},${y(min).toFixed(1)}L0,${y(min).toFixed(1)}Z`;
    const ticks = [max, (max + min) / 2, min].map((v) => `<line x1="0" x2="${w - gut}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${w}" y="${y(v) + 4}" text-anchor="end">${short(r2(v)).replace('+', '')}</text>`).join('');
    wrap.innerHTML = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Equity curve from ${fmtDay(ord[0].date)} to ${fmtDay(ord[ord.length - 1].date)}, ending at ${money(end)}">
      <defs><linearGradient id="eqf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".18"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      ${ticks}
      ${min < 0 && max > 0 ? `<line x1="0" x2="${w - gut}" y1="${y(0)}" y2="${y(0)}" stroke="var(--line-strong)" stroke-dasharray="3 4"/>` : ''}
      <path d="${area}" fill="url(#eqf)"/>
      <path d="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(pts.length - 1)}" cy="${y(end)}" r="7" fill="${color}" opacity=".18"/>
      <circle cx="${x(pts.length - 1)}" cy="${y(end)}" r="3.5" fill="${color}"/>
      <text x="0" y="${h - 4}">${fmtDay(ord[0].date, { month: 'short', day: 'numeric' })}</text><text x="${w - gut}" y="${h - 4}" text-anchor="end">${fmtDay(ord[ord.length - 1].date, { month: 'short', day: 'numeric' })}</text>
    </svg>`;
  }

  function divRows(rows, label) {
    if (!rows.length) return '<p class="muted small">Nothing to show for this period.</p>';
    const max = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
    return rows.map((r) => `<div class="drow"><span class="lab">${esc(label(r))}<small>${r.count}</small></span><span class="dtrack"><span class="dbar ${r.net < 0 ? 'neg' : 'pos'}" style="--w:${((Math.abs(r.net) / max) * 50).toFixed(1)}%"></span></span><span class="val num ${cls(r.net)}">${short(r.net)}</span></div>`).join('');
  }

  // ---------------------------------------------------------------- today
  function limitState() {
    const tl = todayTrades();
    const net = r2(tl.reduce((a, t) => a + t.pnl, 0));
    const limit = M.num(S.settings.dailyLossLimit);
    const used = limit > 0 && net < 0 ? Math.min(100, (-net / limit) * 100) : 0;
    return { tl, net, limit, used };
  }

  function renderToday() {
    const now = new Date();
    $('#today-date').textContent = now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    const { tl, net, limit, used } = limitState();
    const s = summary(tl);
    const plEl = $('#today-pl');
    plEl.textContent = money(net);
    plEl.className = `hero-num num ${cls(net)}`;
    $('#today-sub').textContent = tl.length ? `${plural(tl.length, 'trade')} · ${s.wins} won, ${s.losses} lost` : 'No trades yet today';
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

    equitySVG(since(S.range));

    const m = summary(since(30));
    const prior = S.trades.filter((t) => { const d = pdate(t.date); const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(a); a.setDate(a.getDate() - 59); b.setDate(b.getDate() - 29); return d >= a && d < b; });
    const p = summary(prior);
    const ok = (v) => Number.isFinite(v) && v !== Infinity;
    const delta = (a, b, f) => (prior.length && ok(a) && ok(b) ? `${a - b >= 0 ? '▲' : '▼'} ${f(Math.abs(a - b))} vs prior 30d` : 'last 30 days');
    $('#today-stats').innerHTML = [
      ['Win rate', `${m.winRate.toFixed(0)}%`, delta(m.winRate, p.winRate, (v) => `${v.toFixed(0)} pts`)],
      ['Profit factor', pf(m.profitFactor), delta(m.profitFactor, p.profitFactor, (v) => v.toFixed(2))],
      ['Avg R', fR(m.avgR), delta(m.avgR, p.avgR, (v) => `${v.toFixed(2)}R`)],
    ].map(([l, v, e]) => `<div class="stat"><span>${l}</span><b>${v}</b><em>${e}</em></div>`).join('');

    const tips = takeaways(since(30));
    $('#today-tip').textContent = tips[1] || tips[0];

    const wk = summary(since(7));
    const ready = [5, 6, 0].includes(now.getDay());
    $('#review-pill').textContent = ready ? 'Ready' : 'In progress';
    $('#review-pill').className = `pill${ready ? ' ready' : ''}`;
    $('#review-sub').innerHTML = `<span class="num ${cls(wk.net)}">${money(wk.net)}</span> over ${plural(wk.count, 'trade')} in the last 7 days`;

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
      if (q && !`${t.ticker} ${t.setup} ${t.notes || ''} ${t.emotion} ${(t.mistakes || []).join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function renderJournal() {
    const setups = [...new Set([...S.settings.strategies, ...S.trades.map((t) => t.setup)])].filter(Boolean).sort();
    $('#f-setup').innerHTML = `<option value="">All setups</option>${setups.map((s) => `<option${s === S.filters.setup ? ' selected' : ''}>${esc(s)}</option>`).join('')}`;
    const list = journalList();
    const s = summary(list);
    $('#journal-sub').innerHTML = `${plural(list.length, 'trade')} · <span class="num ${cls(s.net)}">${money(s.net)}</span>`;
    const byDay = new Map();
    for (const t of [...list].sort((a, b) => ts(b) - ts(a))) { if (!byDay.has(t.date)) byDay.set(t.date, []); byDay.get(t.date).push(t); }
    const days = [...byDay].slice(0, S.dayLimit);
    $('#days').innerHTML = days.length ? days.map(([d, items]) => {
      const n = r2(items.reduce((a, t) => a + t.pnl, 0));
      return `<div class="day"><div class="day-h"><h3><button type="button" class="link" data-day="${d}">${esc(fmtDay(d))}</button></h3><span>${plural(items.length, 'trade')} · <span class="num ${cls(n)}">${money(n)}</span></span></div><div class="rows">${items.map((t) => tradeRow(t)).join('')}</div></div>`;
    }).join('') : `<p class="empty">${S.trades.length ? 'No trades match. Clear the search or filters.' : 'Your journal is empty. Log a trade or import a CSV from your broker.'}</p>`;
    $('#more-days').hidden = byDay.size <= S.dayLimit;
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
          const a = (6 + 22 * Math.min(1, Math.abs(info.net) / max)).toFixed(0);
          style = `background: color-mix(in srgb, var(${info.net >= 0 ? '--gain' : '--loss'}) ${a}%, transparent)`;
        }
        html += `<button type="button" class="cell${info ? ' has' : ''}${d.getMonth() !== mo ? ' out' : ''}${k === today ? ' today' : ''}" data-day="${k}" style="${style}" aria-label="${esc(fmtDay(k, { weekday: 'long', month: 'long', day: 'numeric' }))}${info ? `, ${money(info.net)}, ${plural(info.count, 'trade')}` : ''}${note ? ', has journal entry' : ''}">
          <span class="d">${d.getDate()}${note ? '<i class="note-dot" aria-hidden="true"></i>' : ''}</span>${info ? `<b class="${cls(info.net)}">${short(info.net)}</b>` : ''}</button>`;
      }
      html += `<div class="wk"><span>Week ${w + 1}</span><b class="${cls(wn)}">${wc ? short(r2(wn)) : '—'}</b></div>`;
    }
    $('#cal').innerHTML = html;
  }

  // ---------------------------------------------------------------- insights
  function renderInsights() {
    const list = since(S.period);
    const s = summary(list);
    $('#ins-title').textContent = S.period === 7 ? 'Weekly review' : S.period === 30 ? 'Last 30 days' : 'All time';
    $('#ins-kpis').innerHTML = [
      ['Net P&L', `<span class="${cls(s.net)}">${short(s.net)}</span>`, plural(s.count, 'trade')],
      ['Win rate', `${s.winRate.toFixed(0)}%`, `${s.wins} won · ${s.losses} lost`],
      ['Profit factor', pf(s.profitFactor), `avg ${fR(s.avgR)}`],
      ['Max drawdown', `<span class="${s.drawdown.amount ? 'loss' : ''}">${s.drawdown.amount ? '−' : ''}${short(s.drawdown.amount).replace('+', '')}</span>`, 'peak to trough'],
    ].map(([l, v, e]) => `<div class="stat"><span>${l}</span><b>${v}</b><em>${e}</em></div>`).join('');
    $('#ins-takeaways').innerHTML = takeaways(list).map((t) => `<li>${esc(t)}</li>`).join('');

    const setups = M.groupBy(list, (t) => t.setup);
    $('#ins-setups').innerHTML = divRows(setups, (r) => r.key);
    $('#ins-setup-lede').innerHTML = setups.length ? `<b>${esc(setups[0].key)}</b> carries your P&amp;L.${setups.length > 1 && setups[setups.length - 1].net < 0 ? ` <b>${esc(setups[setups.length - 1].key)}</b> gives it back.` : ''}` : '';

    const hours = M.groupBy(list, hourOf).sort((a, b) => a.key - b.key);
    $('#ins-hours').innerHTML = divRows(hours, (r) => `${hourLabel(r.key)}–${hourLabel(r.key + 1)}`);
    const am = r2(hours.filter((h) => h.key < 11).reduce((a, h) => a + h.net, 0)), pm = r2(hours.filter((h) => h.key >= 11).reduce((a, h) => a + h.net, 0));
    $('#ins-hour-lede').innerHTML = hours.length ? `Before 11am: <b class="num ${cls(am)}">${short(am)}</b>. After: <b class="num ${cls(pm)}">${short(pm)}</b>.` : '';

    const moods = M.groupBy(list, (t) => t.emotion, [...MOODS, ...new Set(list.map((t) => t.emotion).filter((e) => !MOODS.includes(e)))]).filter((r) => r.count);
    $('#ins-moods').innerHTML = divRows(moods, (r) => r.key);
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

    const mis = M.groupBy(list, (t) => t.mistakes || []).sort((a, b) => a.net - b.net);
    $('#ins-mis').innerHTML = divRows(mis, (r) => r.key);
    $('#ins-mis-lede').innerHTML = mis.length ? `<b>${esc(mis[0].key)}</b> is your most expensive habit.` : 'No mistake tags in this period.';
  }

  // ---------------------------------------------------------------- routing
  const VIEWS = ['today', 'journal', 'calendar', 'insights'];
  function render() {
    $('#acct-name').textContent = S.settings.accountName || 'Main account';
    $('#acct-bal').textContent = money(M.num(S.settings.startingBalance) + S.trades.reduce((a, t) => a + t.pnl, 0), false);
    if (S.view === 'today') renderToday();
    else if (S.view === 'journal') renderJournal();
    else if (S.view === 'calendar') renderCalendar();
    else if (S.view === 'insights') renderInsights();
  }
  function setView(v) {
    if (!VIEWS.includes(v)) v = 'today';
    S.view = v;
    $$('.view').forEach((s) => s.classList.toggle('on', s.dataset.view === v));
    $$('[data-nav]').forEach((a) => (a.dataset.nav === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    $('#pane').scrollTop = 0;
    render();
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
    $('#sheet').classList.add('open'); $('#sheet').setAttribute('aria-hidden', 'false');
    ['#pane', '.dock', '.rail'].forEach((s) => $(s).classList.add('dimmed'));
    Glass.setSheet(true);
    setTimeout(() => { const f = $('#sheet-body [autofocus]') || $('#sheet [data-act="close"]'); if (f) f.focus(); }, 60);
  }
  function closeSheet() {
    if (!$('#sheet').classList.contains('open')) return;
    S.sheet = null;
    $('#sheet').classList.remove('open'); $('#sheet').setAttribute('aria-hidden', 'true');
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
  function toast(msg, tone) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = `toast show${tone ? ` ${tone}` : ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), tone === 'warn' ? 5200 : 2800);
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
      <div class="chips"><span class="chip static">${esc(t.setup)}</span><span class="chip static">${esc(t.emotion)}</span>${(t.mistakes || []).map((m) => `<span class="chip static bad">${esc(m)}</span>`).join('')}</div>
      <div class="dl">
        <div><span>Entry</span><b>${M.num(t.entry).toFixed(2)}</b></div><div><span>Exit</span><b>${M.num(t.exit).toFixed(2)}</b></div><div><span>Stop</span><b>${stop}</b></div>
        <div><span>Size</span><b>${esc(t.units)}${t.multiplier > 1 ? ` × ${esc(t.multiplier)}` : ''}</b></div><div><span>Points</span><b>${pts >= 0 ? '+' : ''}${r2(pts)}</b></div><div><span>Fees</span><b>${money(M.num(t.fees), false)}</b></div>
        <div><span>Hold</span><b>${Number.isFinite(t.holdMinutes) ? `${t.holdMinutes}m` : '—'}</b></div><div><span>Type</span><b>${esc((t.assetClass || 'STOCK').toLowerCase())}</b></div>
      </div>
      ${t.notes ? `<div><p class="lbl-s">Notes</p><p class="note">${esc(t.notes)}</p></div>` : ''}
      ${t.screenshot ? `<div><p class="lbl-s">Chart</p><button type="button" class="shot-full" data-act="zoom" aria-label="Enlarge chart screenshot"><img src="${esc(t.screenshot)}" alt="Chart screenshot for this ${esc(t.ticker)} trade"></button></div>` : ''}`,
      `<button class="btn danger" type="button" data-act="delete" data-id="${esc(t.id)}">Delete</button><span class="spacer"></span><button class="btn" type="button" data-act="duplicate" data-id="${esc(t.id)}">Duplicate</button><button class="btn primary" type="button" data-act="edit" data-id="${esc(t.id)}">Edit</button>`);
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
        <div class="f-grid">
          <div class="f"><label for="lf-sym">Symbol</label><input id="lf-sym" class="field num upper" autocomplete="off" placeholder="NQ" value="${trade ? esc(trade.ticker) : ''}" ${trade ? '' : 'autofocus'}></div>
          <div class="f"><span class="lbl" id="lf-side-l">Side</span><div class="seg full" role="group" aria-labelledby="lf-side-l"><button type="button" data-side="LONG" aria-pressed="${form.side === 'LONG'}">Long</button><button type="button" data-side="SHORT" aria-pressed="${form.side === 'SHORT'}">Short</button></div></div>
        </div>
        <div class="f-grid three">
          <div class="f"><label for="lf-entry">Entry</label><input id="lf-entry" class="field num" inputmode="decimal" placeholder="0.00" value="${trade ? v(trade.entry) : ''}" ${trade ? 'autofocus' : ''}></div>
          <div class="f"><label for="lf-exit">Exit</label><input id="lf-exit" class="field num" inputmode="decimal" placeholder="0.00" value="${trade ? v(trade.exit) : ''}"></div>
          <div class="f"><label for="lf-size">Size</label><input id="lf-size" class="field num" inputmode="decimal" placeholder="100" value="${trade ? v(trade.units) : ''}"></div>
        </div>
        <div class="preview"><div><span>Estimated P&amp;L</span><small id="lf-hint"></small></div><b id="lf-prev">$0.00</b></div>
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
    f.addEventListener('input', (e) => { if (e.target.id === 'lf-sym') autoAsset(); preview(); });
    f.addEventListener('submit', (e) => { e.preventDefault(); saveTrade(); });
    $('#lf-riskmode').addEventListener('change', (e) => { form.riskMode = e.target.value; $('#lf-risk-l').textContent = RISK_LABEL[form.riskMode]; preview(); });
    $('#lf-shot').addEventListener('change', (e) => attachImage(e.target.files[0]));
    const drop = $('#lf-drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => { const file = e.dataTransfer.files[0]; if (file) attachImage(file); });
    syncAsset();
    preview();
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
      setup, emotion: form.mood, mistakes: [...form.mistakes], notes: $('#lf-notes').value.trim(), screenshot: form.shot,
    };

    const prev = S.trades;
    S.trades = existing ? S.trades.map((t) => (t.id === existing.id ? trade : t)) : [trade, ...S.trades];
    if (!persistTrades()) {
      if (!trade.screenshot) { S.trades = prev; return; }
      trade.screenshot = null;
      S.trades = existing ? prev.map((t) => (t.id === existing.id ? trade : t)) : [trade, ...prev];
      if (!persistTrades()) { S.trades = prev; return; }
      toast('Saved without the screenshot because browser storage is full.', 'warn');
    } else {
      toast(`${existing ? 'Updated' : 'Saved'} ${sym} ${sideLabel(form.side).toLowerCase()} · ${money(net)}`);
    }
    if (!S.settings.strategies.includes(setup) && setup !== 'Unspecified') { S.settings.strategies = [...S.settings.strategies, setup]; persistSettings(); }
    closeSheet();
    render();
    afterSave(trade);
  }

  function afterSave(trade) {
    if (trade.date !== todayStr()) return;
    const { used, limit } = limitState();
    if (limit > 0 && used >= 100) setTimeout(() => toast('Daily loss limit reached. Stop trading for today and protect your capital.', 'warn'), 400);
  }

  // ---------------------------------------------------------------- day sheet
  function showDay(d) {
    const list = sorted(S.trades.filter((t) => t.date === d));
    const s = summary(list);
    openSheet('day', fmtDay(d, { weekday: 'long', month: 'long', day: 'numeric' }), `
      <div><div class="big-pl ${cls(s.net)}">${money(s.net)}</div><p class="muted">${list.length ? `${plural(s.count, 'trade')} · ${s.wins} won, ${s.losses} lost · fees ${money(s.fees, false)}` : 'No trades on this day'}</p></div>
      ${list.length ? `<div class="rows">${list.map((t) => tradeRow(t)).join('')}</div>` : ''}
      <div class="f"><label for="day-note">Daily journal</label><textarea id="day-note" class="field" rows="6" placeholder="Market context, your plan, what to repeat, what to fix">${esc(S.dayNotes[d] || '')}</textarea></div>`,
      `<button class="btn" type="button" data-act="log-on-day" data-day="${d}">Log trade on this day</button><span class="spacer"></span><button class="btn primary" type="button" data-act="save-day" data-day="${d}">Save entry</button>`);
  }

  // ---------------------------------------------------------------- settings
  function showSettings() {
    const s = S.settings;
    const pill = (name, attr) => `<span class="chip static removable">${esc(name)}<button type="button" ${attr}="${esc(name)}" aria-label="Remove ${esc(name)}"><svg class="icon"><use href="#i-close"/></svg></button></span>`;
    openSheet('settings', 'Settings', `
      <form id="settings-form" class="stack" novalidate>
        <div class="f-grid">
          <div class="f"><label for="st-name">Account name</label><input id="st-name" class="field" maxlength="40" value="${esc(s.accountName)}"></div>
          <div class="f"><label for="st-bal">Starting balance</label><input id="st-bal" class="field num" inputmode="decimal" value="${esc(s.startingBalance)}"></div>
          <div class="f"><label for="st-limit">Daily loss limit</label><input id="st-limit" class="field num" inputmode="decimal" value="${esc(s.dailyLossLimit)}"></div>
          <div class="f"><label for="st-fees">Default fees per trade</label><input id="st-fees" class="field num" inputmode="decimal" value="${esc(s.defaultFees)}"></div>
          <div class="f"><label for="st-mult">Default futures $/point</label><input id="st-mult" class="field num" inputmode="decimal" value="${esc(s.defaultMultiplier)}"></div>
        </div>
        <div class="f"><span class="lbl">Playbook setups</span><div class="chips" id="st-setups">${s.strategies.map((x) => pill(x, 'data-rm-setup')).join('')}</div>
          <div class="add-row"><input id="st-new-setup" class="field" placeholder="Add a setup" maxlength="40" aria-label="New setup"><button class="btn" type="button" data-act="add-setup">Add</button></div></div>
        <div class="f"><span class="lbl">Mistake tags</span><div class="chips" id="st-mistakes">${s.mistakeTags.map((x) => pill(x, 'data-rm-mistake')).join('')}</div>
          <div class="add-row"><input id="st-new-mistake" class="field" placeholder="Add a mistake tag" maxlength="30" aria-label="New mistake tag"><button class="btn" type="button" data-act="add-mistake">Add</button></div></div>
      </form>
      <div class="rule"></div>
      <div class="f"><span class="lbl">Your data</span>
        <p class="muted small">Everything is stored in this browser only. Export a backup regularly.</p>
        <div class="btn-row">
          <button class="btn" type="button" data-act="backup">Export backup</button>
          <button class="btn" type="button" data-act="restore">Restore backup</button>
          <input type="file" id="backup-input" accept=".json,application/json" hidden>
          <button class="btn" type="button" data-act="demo">Load sample trades</button>
          <button class="btn danger" type="button" data-act="wipe">Delete all trades</button>
        </div>
        <p class="muted small" id="st-usage"></p>
      </div>`,
      `<button class="btn" type="button" data-act="close">Cancel</button><button class="btn primary" type="button" data-act="save-settings">Save settings</button>`);
    let bytes = 0;
    try { Object.keys(localStorage).filter((k) => k.startsWith('zenith')).forEach((k) => { bytes += (localStorage.getItem(k) || '').length * 2; }); } catch (e) { /* storage blocked */ }
    $('#st-usage').textContent = `${plural(S.trades.length, 'trade')} stored · about ${(bytes / 1048576).toFixed(2)} MB used of the ~5 MB browsers allow.`;
    $('#backup-input').addEventListener('change', (e) => { restoreBackup(e.target.files[0]); e.target.value = ''; });
    ['#st-new-setup', '#st-new-mistake'].forEach((sel) => $(sel).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(sel === '#st-new-setup' ? 'strategies' : 'mistakeTags', sel); } }));
  }
  function addTag(key, sel) {
    const input = $(sel); const v = input.value.trim(); if (!v) return;
    if (!S.settings[key].includes(v)) S.settings[key] = [...S.settings[key], v];
    persistSettings(); input.value = '';
    const scroll = $('#sheet-body').scrollTop; showSettings(); $('#sheet-body').scrollTop = scroll;
  }
  function saveSettings() {
    const s = S.settings;
    s.accountName = $('#st-name').value.trim() || 'Main account';
    s.startingBalance = Math.max(0, num($('#st-bal').value) || 0);
    s.dailyLossLimit = Math.max(0, num($('#st-limit').value) || 0);
    s.defaultFees = Math.max(0, num($('#st-fees').value) || 0);
    s.defaultMultiplier = Math.max(0, num($('#st-mult').value) || 1);
    persistSettings(); closeSheet(); render(); toast('Settings saved');
  }
  function restoreBackup(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try { data = Store.parseBackup(reader.result); } catch (e) { toast(`Restore failed: ${e.message}`, 'warn'); return; }
      confirmInSheet(`Replace ${plural(S.trades.length, 'trade')} with ${plural(data.trades.length, 'trade')} from the backup?`, 'Restore', () => {
        S.trades = data.trades; S.settings = { ...Store.DEFAULT_SETTINGS, ...data.settings }; S.dayNotes = data.dayNotes;
        persistTrades(); persistSettings(); Store.saveDayNotes(S.dayNotes);
        closeSheet(); render(); toast(`Backup restored · ${plural(data.trades.length, 'trade')}`);
      });
    };
    reader.readAsText(file);
  }

  // ---------------------------------------------------------------- CSV
  function importCSV(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { trades, skipped, errors } = Csv.importTrades(reader.result);
      if (!trades.length) { toast(errors[0] || 'No trades found in that file.', 'warn'); return; }
      mergeImported(trades, skipped);
    };
    reader.readAsText(file);
  }
  function mergeImported(trades, skipped = 0) {
    const sig = (t) => [t.date, t.time, t.ticker, t.direction, t.entry, t.exit, t.units].join('|');
    const have = new Set(S.trades.map(sig));
    const fresh = trades.filter((t) => !have.has(sig(t)));
    const dupes = trades.length - fresh.length;
    fresh.forEach((t) => { if (t.setup && !S.settings.strategies.includes(t.setup)) S.settings.strategies.push(t.setup); });
    S.trades = [...fresh, ...S.trades];
    persistTrades(); persistSettings(); render();
    toast(`Imported ${plural(fresh.length, 'trade')}${dupes ? ` · ${dupes} duplicates skipped` : ''}${skipped ? ` · ${skipped} rows skipped` : ''}`);
    return fresh.length;
  }

  // ---------------------------------------------------------------- theme
  function applySavedTheme() {
    let t = null;
    try { t = localStorage.getItem(Store.KEYS.theme); } catch (e) { /* storage blocked */ }
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  }
  function toggleTheme() {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    Store.setTheme(root.dataset.theme);
    Glass.refresh(); render();
  }

  // ---------------------------------------------------------------- events
  const actions = {
    log: () => showLog(null),
    close: closeSheet,
    save: saveTrade,
    theme: toggleTheme,
    settings: showSettings,
    'save-settings': saveSettings,
    edit: (el) => { const t = findTrade(el.dataset.id); if (t) showLog(t); },
    duplicate: (el) => { const t = findTrade(el.dataset.id); if (t) showLog(t, { duplicate: true }); },
    delete: (el) => {
      const t = findTrade(el.dataset.id); if (!t) return;
      confirmInSheet(`Delete this ${t.ticker} trade?`, 'Delete', () => {
        S.trades = S.trades.filter((x) => x.id !== t.id); persistTrades(); closeSheet(); render(); toast('Trade deleted');
      });
    },
    zoom: (el) => el.classList.toggle('zoomed'),
    'remove-shot': () => { form.shot = null; $('#lf-thumb').hidden = true; $('#lf-shot').value = ''; $('#lf-shot-name').textContent = 'Drop, paste or choose an image'; },
    'cal-prev': () => { S.cal = new Date(S.cal.getFullYear(), S.cal.getMonth() - 1, 1); renderCalendar(); },
    'cal-next': () => { S.cal = new Date(S.cal.getFullYear(), S.cal.getMonth() + 1, 1); renderCalendar(); },
    'save-day': (el) => {
      const v = $('#day-note').value;
      if (v.trim()) S.dayNotes[el.dataset.day] = v; else delete S.dayNotes[el.dataset.day];
      if (!Store.saveDayNotes(S.dayNotes)) { toast('Could not save. Browser storage is full.', 'warn'); return; }
      closeSheet(); render(); toast('Journal entry saved');
    },
    'log-on-day': (el) => showLog(null, { date: el.dataset.day }),
    import: () => $('#csv-input').click(),
    'export-csv': () => {
      const list = journalList();
      if (!list.length) { toast('No trades match the current filters.'); return; }
      download(`zenith-trades-${todayStr()}.csv`, Csv.exportTrades(list), 'text/csv;charset=utf-8');
      toast(`Exported ${plural(list.length, 'trade')}`);
    },
    'clear-filters': () => {
      S.filters = { res: 'all', q: '', setup: '', side: '', from: '', to: '' };
      $('#q').value = ''; $('#f-side').value = ''; $('#f-from').value = ''; $('#f-to').value = '';
      $$('[data-res]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.res === 'all'));
      S.dayLimit = 20; renderJournal();
    },
    'more-days': () => { S.dayLimit += 20; renderJournal(); },
    'add-setup': () => addTag('strategies', '#st-new-setup'),
    'add-mistake': () => addTag('mistakeTags', '#st-new-mistake'),
    backup: () => { download(`zenith-backup-${todayStr()}.json`, backupText(), 'application/json'); toast('Backup downloaded'); },
    restore: () => $('#backup-input').click(),
    demo: () => confirmInSheet('Add sample trades from the last 6 weeks?', 'Add samples', () => {
      const demo = Store.generateDemoTrades().filter((d) => !S.trades.some((t) => t.id === d.id));
      S.trades = [...demo, ...S.trades]; persistTrades(); closeSheet(); render(); toast(`Added ${plural(demo.length, 'sample trade')}`);
    }),
    wipe: () => confirmInSheet(`Permanently delete all ${plural(S.trades.length, 'trade')} and journal entries?`, 'Delete everything', () => {
      S.trades = []; S.dayNotes = {}; persistTrades(); Store.saveDayNotes(S.dayNotes); closeSheet(); render(); toast('Journal cleared');
    }),
  };
  const backupText = () => Store.backup(S.trades, S.settings, S.dayNotes);

  const pressHandlers = [
    ['[data-range]', (b) => { S.range = +b.dataset.range; $$('[data-range]').forEach((x) => x.setAttribute('aria-pressed', x === b)); equitySVG(since(S.range)); }],
    ['[data-period]', (b) => { S.period = +b.dataset.period; $$('[data-period]').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderInsights(); }],
    ['[data-res]', (b) => { S.filters.res = b.dataset.res; S.dayLimit = 20; $$('[data-res]').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderJournal(); }],
    ['[data-side]', (b) => { form.side = b.dataset.side; $$('[data-side]').forEach((x) => x.setAttribute('aria-pressed', x === b)); preview(); }],
    ['[data-asset]', (b) => { form.asset = b.dataset.asset; form.assetAuto = false; syncAsset(); preview(); }],
    ['[data-mood]', (b) => { form.mood = b.dataset.mood; $$('[data-mood]').forEach((x) => x.setAttribute('aria-pressed', x === b)); }],
    ['[data-mistake]', (b) => { const k = b.dataset.mistake; if (form.mistakes.has(k)) form.mistakes.delete(k); else form.mistakes.add(k); b.setAttribute('aria-pressed', form.mistakes.has(k)); }],
    ['[data-rm-setup]', (b) => { S.settings.strategies = S.settings.strategies.filter((x) => x !== b.dataset.rmSetup); persistSettings(); b.closest('.chip').remove(); }],
    ['[data-rm-mistake]', (b) => { S.settings.mistakeTags = S.settings.mistakeTags.filter((x) => x !== b.dataset.rmMistake); persistSettings(); b.closest('.chip').remove(); }],
    ['[data-trade]', (b) => showTrade(b.dataset.trade)],
    ['[data-day]', (b) => showDay(b.dataset.day)],
  ];

  document.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]');
    if (act && actions[act.dataset.act]) { actions[act.dataset.act](act, e); return; }
    for (const [sel, fn] of pressHandlers) { const el = e.target.closest(sel); if (el) { fn(el, e); return; } }
  });

  document.addEventListener('keydown', (e) => {
    const open = $('#sheet').classList.contains('open');
    if (e.key === 'Escape' && open) { e.preventDefault(); closeSheet(); return; }
    if (open && e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.closest('#log-form') && e.target.type !== 'file') { e.preventDefault(); saveTrade(); return; }
    if (open && e.key === 'Tab') {
      const f = $$('#sheet button, #sheet input:not([type="hidden"]), #sheet select, #sheet textarea, #sheet summary, #sheet label.drop').filter((n) => n.offsetParent !== null && !n.hidden);
      if (!f.length) return;
      if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if (!open && (e.key === 'n' || e.key === 'N') && !e.metaKey && !e.ctrlKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); actions.log(); }
  });
  document.addEventListener('paste', (e) => {
    if (S.sheet !== 'log') return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (item) { e.preventDefault(); $('#lf-more').open = true; attachImage(item.getAsFile()); }
  });

  let qt;
  $('#q').addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => { S.filters.q = e.target.value; S.dayLimit = 20; renderJournal(); }, 120); });
  $('#f-setup').addEventListener('change', (e) => { S.filters.setup = e.target.value; renderJournal(); });
  $('#f-side').addEventListener('change', (e) => { S.filters.side = e.target.value; renderJournal(); });
  $('#f-from').addEventListener('change', (e) => { S.filters.from = e.target.value; renderJournal(); });
  $('#f-to').addEventListener('change', (e) => { S.filters.to = e.target.value; renderJournal(); });
  $('#csv-input').addEventListener('change', (e) => { importCSV(e.target.files[0]); e.target.value = ''; });
  window.addEventListener('hashchange', () => setView(location.hash.slice(1)));
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S.view === 'today') equitySVG(since(S.range)); }, 120); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { Glass.refresh(); render(); });
  window.addEventListener('storage', (e) => {
    if (e.key === Store.KEYS.trades) { S.trades = Store.loadTrades() || []; render(); }
    if (e.key === Store.KEYS.settings) { S.settings = Store.loadSettings(); render(); }
  });

  // ---------------------------------------------------------------- init
  function init() {
    applySavedTheme();
    Glass.refresh();
    const saved = Store.loadTrades();
    if (saved) S.trades = saved;
    else if (!S.settings.seeded) {
      S.trades = Store.generateDemoTrades();
      S.settings.seeded = true;
      persistTrades(); persistSettings();
      setTimeout(() => toast('Sample journal loaded. Clear it anytime in Settings.'), 900);
    }
    S.trades = S.trades.map((t) => ({ mistakes: [], notes: '', fees: 0, multiplier: 1, ...t }));
    setView(location.hash.slice(1) || 'today');
  }

  init();
})();
