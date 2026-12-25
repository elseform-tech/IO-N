// Builds the website into dist/site. What it shows of Ion is Ion's own: the face, the small Ion that plays itself, the
// particles, the colours and the type are copied from src, and the apps run in the page Ion gives them.
//   node scripts/site.mjs          builds it
//   node scripts/site.mjs --serve  builds it and shows it on http://localhost:4747
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import appPage from '../src/main/app-page.js';

const root = path.join(import.meta.dirname, '..');
const from = path.join(root, 'site');
const REPO = 'elseform-tech/IO-N';
const RELEASES = `https://github.com/${REPO}/releases/latest`;
const SHARED = ['brand.mjs', 'layout.mjs', 'look.mjs', 'parts.mjs', 'tiles/forming.mjs', 'welcome/likeness.mjs', 'welcome/tour.mjs'];
const FILES = { MAC_ARM: /mac-arm64\.dmg$/, MAC_INTEL: /mac-x64\.dmg$/, DEB: /linux-amd64\.deb$/, DEB_ARM: /linux-arm64\.deb$/, APPIMAGE: /linux-x86_64\.AppImage$/, APPIMAGE_ARM: /linux-arm64\.AppImage$/ };
/** The colour each app is shown in. The page turns to the same one. */
export const HUES = { load: 225, quota: 305, invaders: 165, castle: 262, candle: 345 };
/** The apps that share one board. In Ion a project's tiles are all in its own colour. */
const BOARD = { hue: 250, apps: ['load', 'quota', 'invaders'] };

/** The parts of Ion's stylesheet that draw the face, the small Ion and the particles. */
export function borrowed(css) {
  const rules = [];
  let depth = 0;
  let start = 0;
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let i = 0; i < bare.length; i += 1) {
    if (bare[i] === '{') depth += 1;
    if (bare[i] === '}' && (depth -= 1) === 0) { rules.push(bare.slice(start, i + 1).trim()); start = i + 1; }
  }
  return rules.filter((r) => /^(@property|@keyframes|:root, \.tile|\.face|\.t-|\.tour|\.tide|\.waiting|\.likeness|\.l-|\.mascot|\.codex \.l-|\.claude \.l-|\.choosing \.l-)/.test(r)).join('\n');
}

/** Where each file of the newest version is, or the page with all of them when that cannot be known. */
export async function downloads(get = fetch) {
  let assets = [];
  try {
    const token = process.env.GITHUB_TOKEN;
    const res = await get(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: token ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(10_000) });
    if (res.ok) ({ assets } = await res.json());
  } catch { /* the page with all of them, then */ }
  return Object.fromEntries(Object.entries(FILES).map(([k, is]) => [k, assets.find((a) => is.test(a.name))?.browser_download_url ?? RELEASES]));
}

export async function build(to = path.join(root, 'dist/site'), get = fetch) {
  fs.rmSync(to, { recursive: true, force: true });
  fs.cpSync(from, to, { recursive: true });
  const put = (name, what) => { const f = path.join(to, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, what); };
  for (const f of SHARED) put(`ion/${f}`, fs.readFileSync(path.join(root, 'src/ui', f)));
  put('ion/ion.css', borrowed(fs.readFileSync(path.join(root, 'src/ui/style.css'), 'utf8')));
  for (const w of [400, 700]) put(`ion/${w}.woff2`, fs.readFileSync(path.join(root, `node_modules/@fontsource/commit-mono/files/commit-mono-latin-${w}-normal.woff2`)));
  fs.copyFileSync(path.join(root, 'build/icon.svg'), path.join(to, 'icon.svg'));
  for (const [name, hue] of Object.entries(HUES)) {
    const html = fs.readFileSync(path.join(from, 'apps', `${name}.html`), 'utf8');
    put(`apps/${name}.html`, await appPage.page({ html, pass: 'site' }, hue).text());
    if (BOARD.apps.includes(name)) put(`apps/board-${name}.html`, await appPage.page({ html, pass: 'site' }, BOARD.hue).text());
  }
  const links = await downloads(get);
  const page = path.join(to, 'index.html');
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => links[k]));
  return to;
}

const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', mjs: 'text/javascript', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png' };
function serve(dir, port = 4747) {
  http.createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const name = pathname.endsWith('/') ? `${pathname}index.html` : path.extname(pathname) ? pathname : `${pathname}.html`;
    const file = path.join(dir, path.normalize(name));
    if (!file.startsWith(dir) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(fs.readFileSync(file));
  }).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dir = await build();
  console.log(`The website is in ${path.relative(root, dir)}`);
  if (process.argv.includes('--serve')) serve(dir);
}
