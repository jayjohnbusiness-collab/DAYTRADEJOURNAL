/*
 * Zenith Journal — Chart.js wrappers. Charts are updated in place where possible
 * and rebuilt when the theme changes so colours follow the CSS variables.
 */
(function (root) {
  'use strict';
  const M = root.ZMetrics;
  const GAIN = '#10B981';
  const LOSS = '#F43F5E';
  const VIOLET = '#8B5CF6';
  const instances = {};

  function themeColors() {
    const css = getComputedStyle(document.documentElement);
    return {
      grid: css.getPropertyValue('--chart-grid').trim() || 'rgba(255,255,255,0.05)',
      text: css.getPropertyValue('--chart-text').trim() || '#94A3B8',
      tooltipBg: css.getPropertyValue('--bg-elevated').trim() || '#0F121A',
      tooltipText: css.getPropertyValue('--text-primary').trim() || '#F8FAFC',
      border: css.getPropertyValue('--card-border').trim() || 'rgba(255,255,255,0.08)',
    };
  }

  const moneyTick = (v) => {
    const a = Math.abs(v);
    const s = a >= 1000 ? `${(a / 1000).toFixed(a >= 10000 ? 0 : 1)}k` : a.toFixed(0);
    return `${v < 0 ? '-' : ''}$${s}`;
  };

  function baseOptions(c, { money = true } = {}) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 800, easing: 'easeOutQuart' },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: c.tooltipBg,
          titleColor: c.tooltipText,
          bodyColor: c.tooltipText,
          borderColor: c.border,
          borderWidth: 1,
          padding: 10,
          bodyFont: { family: 'JetBrains Mono', size: 11 },
          titleFont: { family: 'Inter', size: 11, weight: '600' },
          callbacks: money ? { label: (ctx) => ` ${M.fmtMoney(ctx.parsed.y)}` } : {},
        },
      },
      scales: {
        x: { grid: { display: false }, border: { display: false }, ticks: { color: c.text, font: { size: 10 }, maxRotation: 0, autoSkip: true, autoSkipPadding: 12 } },
        y: {
          grid: { color: c.grid },
          border: { display: false },
          ticks: { color: c.text, font: { family: 'JetBrains Mono', size: 10 }, callback: money ? moneyTick : undefined, precision: money ? undefined : 0 },
        },
      },
    };
  }

  function upsert(id, config) {
    const canvas = document.getElementById(id);
    if (!canvas || typeof Chart === 'undefined') return null;
    const existing = instances[id];
    if (existing && existing.config.type === config.type) {
      existing.data.labels = config.data.labels;
      existing.data.datasets.forEach((ds, i) => Object.assign(ds, config.data.datasets[i]));
      existing.options = config.options;
      existing.update();
      return existing;
    }
    if (existing) existing.destroy();
    instances[id] = new Chart(canvas.getContext('2d'), config);
    return instances[id];
  }

  function signColors(values, alpha = 0.85) {
    return values.map((v) => (v >= 0 ? `rgba(16,185,129,${alpha})` : `rgba(244,63,94,${alpha})`));
  }

  function barChart(id, labels, values, opts = {}) {
    const c = themeColors();
    const options = baseOptions(c, opts);
    if (opts.horizontal) {
      options.indexAxis = 'y';
      const { x, y } = options.scales;
      options.scales = { x: { ...y, grid: { color: c.grid } }, y: { ...x, ticks: { ...x.ticks, autoSkip: false } } };
      options.plugins.tooltip.callbacks = { label: (ctx) => ` ${M.fmtMoney(ctx.parsed.x)}` };
    }
    if (opts.extraTooltip) options.plugins.tooltip.callbacks.afterLabel = opts.extraTooltip;
    return upsert(id, {
      type: 'bar',
      data: {
        labels,
        datasets: [{ data: values, backgroundColor: opts.color ? opts.color : signColors(values), borderRadius: 6, maxBarThickness: 38 }],
      },
      options,
    });
  }

  const Charts = {
    equity(trades, timeframe) {
      const canvas = document.getElementById('equityChart');
      if (!canvas) return;
      let list = trades;
      if (timeframe !== 'ALL') {
        const days = timeframe === '7D' ? 7 : 30;
        const cutoff = new Date();
        cutoff.setHours(0, 0, 0, 0);
        cutoff.setDate(cutoff.getDate() - days);
        list = trades.filter((t) => M.parseDate(t.date) >= cutoff);
      }
      const curve = M.equityCurve(list);
      const labels = curve.map((p) => { const d = M.parseDate(p.date); return `${d.getMonth() + 1}/${d.getDate()}`; });
      const data = curve.map((p) => p.cum);
      if (curve.length) { labels.unshift('Start'); data.unshift(0); }
      const final = data.length ? data[data.length - 1] : 0;
      const color = final >= 0 ? GAIN : LOSS;
      const ctx = canvas.getContext('2d');
      const gradient = ctx.createLinearGradient(0, 0, 0, canvas.clientHeight || 260);
      gradient.addColorStop(0, final >= 0 ? 'rgba(16,185,129,0.32)' : 'rgba(244,63,94,0.32)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      const c = themeColors();
      const options = baseOptions(c);
      options.plugins.tooltip.callbacks.title = (items) => {
        const i = items[0].dataIndex - 1;
        if (i < 0) return 'Start';
        const p = curve[i];
        const t = list.find((x) => x.id === p.id);
        return `${p.date} ${p.time}${t ? ` · ${t.ticker} ${M.fmtMoney(t.pnl)}` : ''}`;
      };
      upsert('equityChart', {
        type: 'line',
        data: {
          labels,
          datasets: [{
            data,
            borderColor: color,
            borderWidth: 2.5,
            fill: true,
            backgroundColor: gradient,
            tension: 0.3,
            pointRadius: data.length > 60 ? 0 : 3,
            pointHoverRadius: 6,
            pointBackgroundColor: color,
          }],
        },
        options,
      });
    },

    hourly(trades) {
      const rows = M.byHour(trades);
      barChart('hourlyEdgeChart', rows.map((r) => M.hourLabel(r.key)), rows.map((r) => r.net), {
        extraTooltip: (ctx) => ` ${rows[ctx.dataIndex].count} trades · ${rows[ctx.dataIndex].winRate.toFixed(0)}% win`,
      });
    },

    setups(trades) {
      const rows = M.groupBy(trades, (t) => t.setup);
      barChart('setupChart', rows.map((r) => r.key), rows.map((r) => r.net), {
        horizontal: true,
        extraTooltip: (ctx) => ` ${rows[ctx.dataIndex].count} trades · ${rows[ctx.dataIndex].winRate.toFixed(0)}% win`,
      });
    },

    weekdays(trades) {
      const rows = M.byWeekday(trades);
      barChart('weekdayChart', rows.map((r) => r.label), rows.map((r) => r.net), {
        extraTooltip: (ctx) => ` ${rows[ctx.dataIndex].count} trades · ${rows[ctx.dataIndex].winRate.toFixed(0)}% win`,
      });
    },

    emotions(trades) {
      const rows = M.groupBy(trades, (t) => t.emotion);
      barChart('emotionChart', rows.map((r) => r.key), rows.map((r) => r.net), {
        extraTooltip: (ctx) => ` ${rows[ctx.dataIndex].count} trades · ${rows[ctx.dataIndex].winRate.toFixed(0)}% win`,
      });
    },

    rDist(trades) {
      const rows = M.rDistribution(trades);
      const colors = rows.map((r, i) => (i < 3 ? 'rgba(244,63,94,0.85)' : i === 3 ? 'rgba(139,92,246,0.85)' : 'rgba(16,185,129,0.85)'));
      barChart('rDistChart', rows.map((r) => r.label), rows.map((r) => r.count), { money: false, color: colors });
    },

    /** Destroy everything so the next render picks up new theme colours. */
    reset() {
      Object.keys(instances).forEach((k) => { instances[k].destroy(); delete instances[k]; });
    },

    VIOLET,
  };

  root.ZCharts = Charts;
})(typeof self !== 'undefined' ? self : this);
