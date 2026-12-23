// Ion's one window: what it may load, where it may go, and the keys it has to hear first.
const { BrowserWindow, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { log } = require('./log.js');
const { uiFile } = require('./ui-files.js');

const mac = process.platform === 'darwin';
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.mjs': 'text/javascript', '.woff2': 'font/woff2' };
const UI_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src data: blob:; frame-src ion-app:";

function serveUI(req) {
  const file = uiFile(new URL(req.url).pathname);
  if (!file) return new Response('', { status: 404 });
  return new Response(fs.readFileSync(file), { headers: { 'content-type': TYPES[path.extname(file)], 'content-security-policy': UI_CSP } });
}

/** background: for tests, a window that never takes the keyboard. */
function openWindow({ bounds, background, send }) {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  const win = new BrowserWindow({
    width: 1360, height: 860, ...bounds, minWidth: 560, minHeight: 360, title: 'Ion', backgroundColor: '#14171c', show: false,
    ...(mac ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 13 }, titleBarOverlay: { height: 38 } /* tells the page where the window buttons are */ } : { titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#aeb4bf', height: 38 }, autoHideMenuBar: true }),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  // Nothing in the window needs the network. CSP covers requests; this covers WebRTC and anything else.
  win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  session.defaultSession.setProxy({ proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>' });
  win.once('ready-to-show', () => (background ? win.showInactive() : win.show()));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Only Ion decides what a tile shows. An app that moved its own frame could run another app's code with its own leave.
  win.webContents.on('will-frame-navigate', (e) => { if (!e.isMainFrame && e.initiator !== win.webContents.mainFrame) e.preventDefault(); });
  // Hold Ctrl and tap Tab to look through projects; let go to land. Read here so it also works inside an app's frame.
  let held = false;
  // The Tab is not stopped here, because Chromium would then hide the release of Ctrl too; the page ignores it instead.
  win.webContents.on('before-input-event', (_e, i) => {
    if (i.type === 'keyDown' && i.key === 'Tab' && i.control && !i.meta && !i.alt) {
      held = true;
      send('switch', i.shift ? 'back' : 'next');
    } else if (i.type === 'keyUp' && i.key === 'Control' && held) { held = false; send('switch', 'land'); }
  });
  // Mistakes in Ion's own page. What an app's page says is the app's, and may hold what it received.
  win.webContents.on('console-message', (e) => { if (e.level === 'error' && e.frame === win.webContents.mainFrame) log('error', `window: ${e.message} (${e.sourceId}:${e.lineNumber})`); });
  win.webContents.on('render-process-gone', (_e, { reason }) => log('error', `The window stopped: ${reason}`));
  win.loadURL('ion-ui://ion/');
  return win;
}

module.exports = { openWindow, serveUI };
