/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./classic/index.html', './assets/js/app.js', './assets/js/charts.js'],
  theme: {
    extend: {
      colors: {
        slateBg: 'var(--bg-main)',
        cardSurface: 'var(--card-bg)',
        cardBorder: 'var(--card-border)',
        gain: '#10B981',
        gainGlow: 'rgba(16, 185, 129, 0.35)',
        gainSubtle: 'rgba(16, 185, 129, 0.12)',
        loss: '#F43F5E',
        lossGlow: 'rgba(244, 63, 94, 0.35)',
        lossSubtle: 'rgba(244, 63, 94, 0.12)',
        accentViolet: '#8B5CF6',
        accentCyan: '#06B6D4',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'Menlo', 'Monaco', 'Courier New', 'monospace'],
      },
    },
  },
  plugins: [],
};
