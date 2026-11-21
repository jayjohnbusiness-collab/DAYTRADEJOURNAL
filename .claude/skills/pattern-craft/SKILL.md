---
name: pattern-craft
description: "Background patterns from Pattern Craft (megh-bari/pattern-craft, MIT): 258 CSS gradients, grids, dot matrices, glows and textures. Use when choosing, changing, previewing or adding a page background, a grid or dot texture, a glow, or the Zenith Journal 'Background' setting; when the user asks for a different background or 'pattern'; or when glass needs richer content underneath to refract."
---

# Pattern Craft backgrounds

`patterns.json` (next to this file) is the full Pattern Craft catalog converted to plain CSS. Each line is one pattern:

```json
{"id":"basic-grid","name":"Basic Grid","category":"geometric","css":"background-image: linear-gradient(to right, #e5e7eb 1px, transparent 1px), ...; background-size: 40px 40px;"}
```

Categories: `gradients` (48), `geometric` (99: grids, dots, diagonals, circuit boards), `decorative` (44: radial and corner glows), `effects` (67: auroras, pastel washes, mists).

Upstream ships these as React/Tailwind snippets. The `css` field is the same `style` object rewritten as CSS declarations, so it can go straight into a `style` attribute or a rule.

## Finding a pattern

```bash
# by name or colour
grep -i '"name":"[^"]*grid' .claude/skills/pattern-craft/patterns.json | cut -c1-160
grep -i 'emerald\|green' .claude/skills/pattern-craft/patterns.json | cut -c1-120
# by category
grep '"category":"decorative"' .claude/skills/pattern-craft/patterns.json | cut -c1-120
```

Names that start with "Dark", "Midnight", "Black", "Cosmic" or "Void" are dark backgrounds. Most others are light.

## Rules for using a pattern

1. **Backgrounds belong to the content layer.** A pattern sits under everything. Never put one on a glass control, a card or a row. Glass refracts whatever the pattern shows, which is why Apple's guidance asks for visually rich content beneath sidebars and bars.
2. **Pair light and dark.** Every background needs a light pattern for the light appearance and a dark one for the dark appearance. Don't show a light grid on a dark page.
3. **Layer, don't pile.** Use at most two layers: a colour wash or glow at the bottom, and a fine grid or dot texture on top. Upper layers keep only `background-image`, `background-size`, `background-position` and masks. Drop their `background` colour, or it hides the layer below.
4. **Keep text readable.** Check contrast of the page's text colours against the lightest and darkest points of the pattern: at least 4.5:1 for text under 18px. Strong centre glows (for example `green-center-glow`) can fail; prefer the softer variants.
5. **Stay quiet under data.** Behind tables, numbers and charts, prefer grids at 0.06 to 0.2 alpha and glows at 0.25 alpha or less. Busy textures such as circuit boards or zigzags suit landing pages, not dashboards.
6. **Credit the source.** Keep the MIT notice (`LICENSE`) with any copied patterns.

## How Zenith Journal uses it

- `assets/js/patterns.js` holds the curated patterns (verbatim style objects) and the presets offered in **Settings → Background**. Each preset lists a light and a dark stack of pattern ids, bottom layer first:

  ```js
  { id: 'ombre', label: 'Ombre', light: ['ocean-breeze-fade'], dark: ['dark-horizon-glow'] }   // default
  { id: 'chart-paper', label: 'Chart paper', light: ['mint-fresh-breeze', 'basic-grid'], dark: ['arctic-lights-glow', 'dark-basic-grid-faded'] }
  ```

- Ombre presets are measured, not eyeballed: render the pattern, sample its lightest and darkest points behind the content area, and keep every text colour at 4.5:1 or better. Of the catalog's fades, `ocean-breeze-fade` (light) and `dark-horizon-glow` / `midnight-ember` (dark) pass. `soft-morning-mist`, the pastel and peach fades, `moonlit-fog`, `deep-ocean-glow` and `midnight-mist` don't.

- `assets/js/journal.js` draws the active stack into an image (an SVG `foreignObject` of plain divs). `assets/js/glass.js` then uses that image as the scene the liquid glass refracts. The same CSS is set on `body` as the fallback when WebGL, or reading the image into WebGL, is unavailable, or when Reduce Transparency is on.
- The `ambient` preset keeps the original animated scene (soft colour pools, a faint grid and a drifting price line) with no pattern.

### Adding a preset

1. Find the light and dark patterns in `patterns.json`.
2. Copy their `style` objects from upstream into `PATTERNS` in `assets/js/patterns.js`, or rebuild them from the `css` field as camelCase keys.
3. Add an entry to `PRESETS`, then check text contrast in both appearances (rule 4).
