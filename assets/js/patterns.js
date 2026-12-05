/*
 * Background patterns from Pattern Craft (https://github.com/megh-bari/pattern-craft)
 * MIT License, (c) 2025 Megh Bari. Style objects copied verbatim (whitespace collapsed).
 * The full catalog lives in .claude/skills/pattern-craft/patterns.json.
 */
(function (root) {
  'use strict';

  const PATTERNS = {
    // Ocean Breeze Fade
    "ocean-breeze-fade": {"background":"linear-gradient(225deg, #B3E5FC 0%, #E0F2F1 25%, #F0F4C3 50%, #FFF8E1 75%, #FFECB3 100%)"},
    // Mint Fresh Breeze
    "mint-fresh-breeze": {"background":"#f0fdfa","backgroundImage":"linear-gradient(45deg, rgba(240, 253, 250, 1) 0%, rgba(204, 251, 241, 0.7) 30%, rgba(153, 246, 228, 0.5) 60%, rgba(94, 234, 212, 0.4) 100%), radial-gradient(circle at 40% 30%, rgba(255, 255, 255, 0.8) 0%, transparent 40%), radial-gradient(circle at 80% 70%, rgba(167, 243, 208, 0.5) 0%, transparent 50%), radial-gradient(circle at 20% 80%, rgba(209, 250, 229, 0.6) 0%, transparent 45%)"},
    // Basic Grid
    "basic-grid": {"backgroundImage":"linear-gradient(to right, #e5e7eb 1px, transparent 1px), linear-gradient(to bottom, #e5e7eb 1px, transparent 1px)","backgroundSize":"40px 40px"},
    // Arctic Lights Glow
    "arctic-lights-glow": {"background":"radial-gradient(ellipse 80% 60% at 50% 0%, rgba(34, 197, 94, 0.25), transparent 70%), #000000"},
    // Dark Basic Grid (Faded)
    "dark-basic-grid-faded": {"background":"#0f172a","backgroundImage":"linear-gradient(to right, rgba(148, 163, 184, 0.2) 1px, transparent 1px), linear-gradient(to bottom, rgba(148, 163, 184, 0.2) 1px, transparent 1px)","backgroundSize":"40px 40px"},
    // Soft Green Glow
    "soft-green-glow": {"backgroundImage":"radial-gradient(circle at center, #8FFFB0, transparent)"},
    // Emerald Void
    "emerald-void": {"background":"#000000","backgroundImage":"radial-gradient(125% 125% at 50% 90%, #000000 40%, #072607 100%)","backgroundSize":"100% 100%"},
    // White Grid with Dots
    "white-grid-with-dots": {"background":"#ffffff","backgroundImage":"linear-gradient(to right, rgba(0, 0, 0, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(0, 0, 0, 0.06) 1px, transparent 1px), radial-gradient(circle, rgba(51, 65, 85, 0.4) 1px, transparent 1px)","backgroundSize":"20px 20px, 20px 20px, 20px 20px","backgroundPosition":"0 0, 0 0, 0 0"},
    // Dark Grid with White Dots
    "dark-grid-white-dots": {"background":"#0f172a","backgroundImage":"linear-gradient(to right, rgba(255, 255, 255, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255, 255, 255, 0.06) 1px, transparent 1px), radial-gradient(circle, rgba(255, 255, 255, 0.6) 1px, transparent 1px)","backgroundSize":"20px 20px, 20px 20px, 20px 20px","backgroundPosition":"0 0, 0 0, 0 0"},
    // Paper Texture
    "paper-texture": {"background":"#faf9f6","backgroundImage":"radial-gradient(circle at 1px 1px, rgba(0, 0, 0, 0.08) 1px, transparent 0), repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0, 0, 0, 0.02) 2px, rgba(0, 0, 0, 0.02) 4px), repeating-linear-gradient(90deg, transparent, transparent 2px, rgba(0, 0, 0, 0.02) 2px, rgba(0, 0, 0, 0.02) 4px)","backgroundSize":"8px 8px, 32px 32px, 32px 32px"},
    // Dark Horizon Glow
    "dark-horizon-glow": {"background":"#000000","backgroundImage":"radial-gradient(125% 125% at 50% 90%, #000000 40%, #0d1a36 100%)","backgroundSize":"100% 100%"},
    // Lime (Zenith's own, from the owner's image): a soft radial fade, brighter in the middle, greener at the corners
    "lime-glow": {"background":"#c8fd52","backgroundImage":"radial-gradient(ellipse 75% 70% at 48% 47%, #e0fe51 0%, #d9fd52 30%, rgba(200, 253, 82, 0) 72%), radial-gradient(circle at 100% 0%, #a5fd5b 0%, rgba(165, 253, 91, 0) 38%), radial-gradient(circle at 0% 0%, #adfd50 0%, rgba(173, 253, 80, 0) 34%), radial-gradient(circle at 0% 100%, #bafc50 0%, rgba(186, 252, 80, 0) 34%), radial-gradient(circle at 100% 100%, #b4fc50 0%, rgba(180, 252, 80, 0) 34%)","backgroundSize":"100% 100%"},
    // Lime, dark: near black with a faint lime glow, so light text stays readable
    "lime-night": {"background":"#050805","backgroundImage":"radial-gradient(ellipse 85% 65% at 50% 45%, rgba(200, 253, 82, 0.15) 0%, rgba(200, 253, 82, 0) 70%), radial-gradient(circle at 100% 0%, rgba(165, 253, 91, 0.12) 0%, rgba(165, 253, 91, 0) 40%)","backgroundSize":"100% 100%"},
  };

  // Bottom layer first. Upper layers drop their background colour so the layer below shows.
  const PRESETS = [
    { id: 'lime', label: 'Lime', light: ['lime-glow'], dark: ['lime-night'] },
    { id: 'ombre', label: 'Ombre', light: ['ocean-breeze-fade'], dark: ['dark-horizon-glow'] },
    { id: 'chart-paper', label: 'Chart paper', light: ['mint-fresh-breeze', 'basic-grid'], dark: ['arctic-lights-glow', 'dark-basic-grid-faded'] },
    { id: 'dot-matrix', label: 'Dot matrix', light: ['white-grid-with-dots'], dark: ['dark-grid-white-dots'] },
    { id: 'emerald', label: 'Emerald glow', light: ['soft-green-glow'], dark: ['emerald-void'] },
    { id: 'paper', label: 'Paper', light: ['paper-texture'], dark: ['dark-horizon-glow'] },
    { id: 'ambient', label: 'Ambient (animated)', light: null, dark: null },
  ];
  const DEFAULT_PRESET = 'ombre';

  const kebab = (k) => k.replace(/^Webkit/, '-webkit-').replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
  const FALLBACK_BASE = { light: '#ffffff', dark: '#020617' };

  /** CSS declaration strings, one per layer, bottom first. */
  function layerCss(ids, mode) {
    return ids.map((id, i) => {
      const style = PATTERNS[id];
      if (!style) return '';
      const entries = Object.entries(style).filter(([k]) => i === 0 || !/^background(Color)?$/.test(k));
      let css = entries.map(([k, v]) => kebab(k) + ':' + v).join(';');
      if (i === 0 && !('background' in style)) css = 'background-color:' + FALLBACK_BASE[mode] + ';' + css;
      return css;
    });
  }

  function preset(id) {
    return PRESETS.find((p) => p.id === id) || PRESETS.find((p) => p.id === DEFAULT_PRESET);
  }

  /** Data URL of an SVG that draws the layers at width x height CSS px, multiplied by scale. */
  function svgDataUrl(ids, mode, width, height, scale) {
    const w = Math.round(width), h = Math.round(height);
    const divs = layerCss(ids, mode).map((css) => '<div style="position:absolute;inset:0;' + css.replace(/"/g, '&quot;') + '"></div>').join('');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + Math.round(w * scale) + '" height="' + Math.round(h * scale) + '">' +
      '<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:' + w + 'px;height:' + h +
      'px;transform:scale(' + scale + ');transform-origin:0 0">' + divs + '</div></foreignObject></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  root.ZPatterns = { PATTERNS, PRESETS, DEFAULT_PRESET, preset, layerCss, svgDataUrl };
})(typeof self !== 'undefined' ? self : this);
