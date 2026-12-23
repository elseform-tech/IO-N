// Which files the window may load: its own, and the few it borrows from packages.
const fs = require('node:fs');
const path = require('node:path');

const UI = path.join(__dirname, '../ui');
const packageDir = (name) => path.dirname(require.resolve(`${name}/package.json`));
const VENDOR = {
  'xterm.mjs': [packageDir('@xterm/xterm'), 'lib/xterm.mjs'], 'xterm.css': [packageDir('@xterm/xterm'), 'css/xterm.css'],
  'fit.mjs': [packageDir('@xterm/addon-fit'), 'lib/addon-fit.mjs'], 'webgl.mjs': [packageDir('@xterm/addon-webgl'), 'lib/addon-webgl.mjs'],
  'links.mjs': [packageDir('@xterm/addon-web-links'), 'lib/addon-web-links.mjs'],
  '400.woff2': [packageDir('@fontsource/commit-mono'), 'files/commit-mono-latin-400-normal.woff2'],
  '700.woff2': [packageDir('@fontsource/commit-mono'), 'files/commit-mono-latin-700-normal.woff2'],
};

/** The file behind an address in the window, or null if it is not one of these. */
function uiFile(pathname) {
  const name = pathname.slice(1) || 'index.html';
  const vendor = name.startsWith('vendor/') ? name.slice(7) : null;
  const file = vendor !== null
    ? Object.hasOwn(VENDOR, vendor) && path.join(...VENDOR[vendor])
    : /^((tiles|panels|welcome)\/)?[\w-]+\.(html|css|mjs)$/.test(name) && path.join(UI, name);
  return file && fs.existsSync(file) ? file : null;
}

module.exports = { uiFile };
