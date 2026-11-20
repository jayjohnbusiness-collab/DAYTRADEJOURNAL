// Copies third-party browser assets from node_modules into assets/vendor so the
// site runs as plain static files (no CDN required).
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const out = (...p) => path.join(root, 'assets', 'vendor', ...p);

const copies = [
  [nm('chart.js', 'dist', 'chart.umd.js'), out('chart.umd.min.js')],
  [nm('@fortawesome', 'fontawesome-free', 'css', 'fontawesome.min.css'), out('fontawesome', 'css', 'fontawesome.min.css')],
  [nm('@fortawesome', 'fontawesome-free', 'css', 'solid.min.css'), out('fontawesome', 'css', 'solid.min.css')],
  [nm('@fortawesome', 'fontawesome-free', 'webfonts', 'fa-solid-900.woff2'), out('fontawesome', 'webfonts', 'fa-solid-900.woff2')],
  [nm('@fortawesome', 'fontawesome-free', 'webfonts', 'fa-solid-900.ttf'), out('fontawesome', 'webfonts', 'fa-solid-900.ttf')],
];

for (const [from, to] of copies) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  console.log('vendored', path.relative(root, to));
}
