// The sandboxed page an Ion app runs in: what it may load, how it talks to Ion, and Ion's own colours and type.
const fs = require('node:fs');

const CSP = [
  'sandbox allow-scripts', "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'",
  'img-src data: blob:', 'media-src data: blob:', 'font-src data:', "form-action 'none'", "base-uri 'none'",
].join('; ');

const bridge = (pass) => `<script>(() => {
  const { pass } = ${JSON.stringify({ pass })};
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) delete window[k];
  const latest = {}, subs = {}, asked = new Map();
  let count = 0;
  const post = (m) => parent.postMessage(m, '*');
  addEventListener('message', (e) => {
    if (e.source !== parent) return;
    if (e.data?.type === 'answer') {
      if (e.data.pass !== pass) return; // meant for the code that was here before
      const { n, error, value } = e.data, { resolve, reject } = asked.get(n) || {};
      asked.delete(n);
      if (error) reject?.(new Error(error)); else resolve?.(value);
      return;
    }
    if (e.data?.type !== 'feed') return;
    const { feedId, data, error } = e.data;
    latest[feedId] = [data, error];
    (subs[feedId] || []).forEach((cb) => cb(data, error));
  });
  const wrong = (message) => {
    post({ type: 'error', message });
    // Whether anything was drawn is known only once the page has had time to.
    setTimeout(() => { const b = document.body; if (!b || (!b.innerText.trim() && !b.querySelector('canvas,svg,img,video,input,button'))) post({ type: 'blank' }); }, 400);
  };
  addEventListener('error', (e) => wrong(e.message + ' (line ' + e.lineno + ')'));
  addEventListener('unhandledrejection', (e) => wrong(String(e.reason)));
  addEventListener('focus', () => post({ type: 'focus' }));
  const ask = (what, params) => new Promise((resolve, reject) => { asked.set(++count, { resolve, reject }); post({ type: 'ask', n: count, pass, what, params }); });
  window.ion = {
    onFeed(id, cb) { (subs[id] ||= []).push(cb); if (latest[id]) cb(...latest[id]); },
    async fetch(url, { method, headers, body } = {}) {
      if (headers instanceof Headers) headers = Object.fromEntries(headers);
      if (body && typeof body !== 'string') body = body instanceof URLSearchParams ? String(body) : JSON.stringify(body);
      const r = await ask('fetch', { url: String(url), method, headers: headers && { ...headers }, body });
      return new Response([204, 205, 304].includes(r.status) ? null : r.body, { status: r.status, headers: r.headers });
    },
    save: (name, value) => ask('save', { name: String(name), value: JSON.stringify(value) }),
    load: async (name) => { const v = await ask('load', { name: String(name) }); return v == null ? undefined : JSON.parse(v); },
    trouble(text) { post({ type: 'trouble', text: text ? String(text) : null }); },
    openLink(url) { post({ type: 'link', url: String(url) }); },
  };
  post({ type: 'ready' });
})();</script>`;

const font = (weight) => fs.readFileSync(require.resolve(`@fontsource/commit-mono/files/commit-mono-latin-${weight}-normal.woff2`)).toString('base64');
const FONTS = [400, 700].map((w) => `@font-face{font-family:"Commit Mono";font-weight:${w};src:url(data:font/woff2;base64,${font(w)})}`).join('');

// Ion's material: colour, type and motion. Deliberately no components. In a layer, so an app's own CSS wins.
const material = (hue) => `<style>${FONTS}@layer ion{
:root{color-scheme:dark;--h:${hue};--surface:oklch(.25 .048 var(--h));--faint:oklch(.4 .042 var(--h));--dim:oklch(.7 .04 var(--h));--ink:oklch(.93 .022 var(--h));
--light:oklch(.9 .115 calc(var(--h) + 55));--ember:oklch(.76 .15 48);--leaf:oklch(.8 .11 155);
--glide:cubic-bezier(.3,.9,.25,1);--settle:cubic-bezier(.34,1.45,.5,1)}
*{box-sizing:border-box}html,body{height:100%}body{margin:0;color:var(--ink);font:13px/1.5 "Commit Mono",monospace}
:focus-visible{outline:1.5px solid var(--light);outline-offset:3px}button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}}</style>`;

/** hue: that of the project it is shown in. first: a script that has to be there before the app's bridge to Ion. */
function page(a, hue, first = '') {
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark">${material(Number(hue) || 0)}${first}${bridge(a.pass)}\n${a.html}`, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store' },
  });
}

module.exports = { page };
