// A picture of an app, for the agent that writes it. It is taken of a copy, opened out of sight with made-up data, so what
// the user sees on the tile is neither shown to anyone nor disturbed. The copy can reach nothing: no site, no command, no Ion.
const { BrowserWindow, session } = require('electron');
const { page } = require('./app-page.js');

const LONG = 7000; // the agent's tool waits ten seconds
const SETTLE = 1500;

/** Stands in for Ion inside the copy. feeds, sites and saved are what the agent made up. */
const standIn = (made) => `<script>(() => {
  const { feeds, sites, saved } = ${JSON.stringify(made).replaceAll('<', '\\u003c')};
  const said = [], kept = new Map(Object.entries(saved).map(([k, v]) => [k, JSON.stringify(v)]));
  const does = {
    fetch({ url }) {
      const s = sites.find((x) => url.startsWith(x.url));
      if (!s) throw new Error('No answer was made up for ' + url);
      const text = typeof s.body === 'string';
      return { status: s.status ?? 200, headers: { 'content-type': text ? 'text/plain' : 'application/json' }, body: text ? s.body : JSON.stringify(s.body) };
    },
    load: ({ name }) => kept.get(name) ?? null,
    save: ({ name, value }) => { kept.set(name, value); return null; },
  };
  addEventListener('message', ({ source, data: m }) => {
    if (source !== window) return;
    if (m?.type === 'ready') feeds.forEach((f) => postMessage({ type: 'feed', feedId: f.id, data: f.data ?? null, error: f.error ?? null }, '*'));
    if (m?.type === 'error') said.push(m.message);
    if (m?.type === 'trouble' && m.text) said.push('ion.trouble: ' + m.text);
    if (m?.type !== 'ask') return;
    let answer;
    try { answer = { value: does[m.what](m.params) }; } catch (e) { answer = { error: e.message }; }
    postMessage({ type: 'answer', n: m.n, pass: m.pass, ...answer }, '*');
  });
  Object.defineProperty(window, 'ionSaid', { value: said });
})();</script>`;

/** Where Ion's face stands on the tile, so that what is under it can be seen to be. Gives what the app said went wrong. */
const FACE = `(() => {
  const face = document.createElement('div');
  face.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:6px;right:6px;width:34px;height:34px;border-radius:50%;background:#666;color:#fff;font:11px/34px monospace;text-align:center';
  face.textContent = 'Ion';
  document.documentElement.append(face);
  return ionSaid.slice(0, 10).map((s) => String(s).slice(0, 500));
})()`;

/** A session of its own, so that a copy that hangs shares nothing with the tile. */
function closed(html) {
  const own = session.fromPartition('picture');
  own.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  own.setProxy({ proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>' });
  if (own.protocol.isProtocolHandled('ion-app')) own.protocol.unhandle('ion-app');
  own.protocol.handle('ion-app', html);
  return own;
}

const between = (n, low, high) => Math.round(Math.min(high, Math.max(low, n)));
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

let open = null;
/** Takes it. Gives a JPEG in base64, and what the copy said went wrong. */
async function picture(a, { width = 640, height = 720, feeds = [], sites = [], saved = {} }) {
  if (open) throw new Error('Another picture is being taken. Ask again in a moment.');
  const win = open = new BrowserWindow({
    show: false, width: between(width, 160, 1600), height: between(height, 120, 1200), useContentSize: true, frame: false, backgroundColor: '#1a2233', // about what a tile has behind an app
    webPreferences: { offscreen: true, sandbox: true, session: closed(() => page({ ...a, pass: 'copy' }, 230, standIn({ feeds, sites, saved }))) },
  });
  const { webContents: it } = win;
  it.setAudioMuted(true);
  it.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  it.setWindowOpenHandler(() => ({ action: 'deny' }));
  it.on('will-navigate', (e) => e.preventDefault());
  it.on('will-frame-navigate', (e) => e.preventDefault());
  const take = async () => {
    await win.loadURL(`ion-app://${a.id}/`);
    await wait(SETTLE);
    const wrong = await it.executeJavaScript(FACE);
    await wait(100);
    return { image: (await it.capturePage()).toJPEG(85).toString('base64'), wrong };
  };
  try {
    return await Promise.race([take(), wait(LONG).then(() => { throw new Error('The app never got as far as being drawn. It may be in an endless loop.'); })]);
  } finally { endPicture(); }
}

/** Also when Ion closes: a window left open would keep it running. */
function endPicture() {
  if (open && !open.isDestroyed()) open.destroy();
  open = null;
}

module.exports = { endPicture, picture };
