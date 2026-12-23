// Ion apps: storage, the sandboxed document, the commands that feed them, and the sites they may reach.
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { isHost, request } = require('./net.js');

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
  addEventListener('error', (e) => post({ type: 'error', message: e.message + ' (line ' + e.lineno + ')' }));
  addEventListener('unhandledrejection', (e) => post({ type: 'error', message: String(e.reason) }));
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

const SPACE = 2 * 1024 * 1024; // what one app may keep
const GLYPH = /^[MmLlHhVvCcSsQqTtAaZz0-9\s,.+-]{1,1500}$/;

// Each version of an app's code gets its own, so that code already replaced but still on screen can be told apart.
const newPass = () => crypto.randomBytes(16).toString('hex');

class Apps {
  /** env: returns a promise for the environment commands run with. keys: where the user's API keys are kept. */
  constructor({ dir, send, env, keys = { get: () => null, has: () => false, set() {}, drop() {} } }) {
    this.keys = keys;
    this.dir = path.join(dir, 'apps');
    this.approvalsFile = path.join(dir, 'approvals.json');
    this.send = send;
    this.env = env;
    this.all = new Map();
    this.approvals = new Set();
    fs.mkdirSync(this.dir, { recursive: true });
    try { this.approvals = new Set(JSON.parse(fs.readFileSync(this.approvalsFile, 'utf8'))); } catch { /* none yet */ }
    for (const id of fs.readdirSync(this.dir)) {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(this.dir, id, 'manifest.json'), 'utf8'));
        const html = fs.readFileSync(path.join(this.dir, id, 'index.html'), 'utf8');
        this.add({ id, title: m.title, glyph: m.glyph, feeds: m.feeds, access: m.access ?? [], dir: m.dir, held: m.held !== undefined && m.held !== false, html });
      } catch (e) { console.error(`Skipped saved app ${id}: ${e.message}`); }
    }
  }

  add(fields) {
    const a = { version: 1, pass: newPass(), access: [], open: false, status: {}, net: {}, busy: 0, recent: [], errors: [], timers: [], run: 0, ...fields };
    this.all.set(a.id, a);
    return a;
  }

  need(id) {
    const a = this.all.get(id);
    if (!a) throw new Error(`No Ion app with id "${id}". Use list_ion_apps.`);
    return a;
  }

  // Approval covers the exact commands, their timing and the folder, and the sites. Any change asks again. What an app
  // does with a key, with leave to send, or with what its commands print once it can reach a site, is up to its code,
  // so then the code is covered too.
  hash(a) {
    const code = a.access.some((s) => s.send || s.key) || (a.access.length && a.feeds.length) ? a.html : null;
    return crypto.createHash('sha256').update(JSON.stringify([a.id, a.dir, a.feeds, ...(a.access.length ? [a.access, code] : [])])).digest('hex');
  }
  needs(a) { return a.feeds.length > 0 || a.access.length > 0; }
  // An app an agent brought back is held: an approved command may run a script the agent can edit, so
  // starting it again is for the user to do.
  approved(a) { return !this.needs(a) || (!a.held && this.approvals.has(this.hash(a))); }

  view(a) {
    return { id: a.id, title: a.title, glyph: a.glyph, feeds: a.feeds, access: a.access.map((s) => ({ ...s, known: !!s.key && this.keys.has(a.id, s.host) })), dir: a.dir, version: a.version, open: a.open, approved: this.approved(a), hash: this.hash(a) };
  }

  describe(a) {
    return {
      id: a.id, title: a.title, open: a.open, folder: a.dir, feeds: a.feeds, access: a.access,
      approval: !this.needs(a) ? 'not needed' : this.approved(a) ? 'approved' : 'waiting for the user to press run in the app window',
      feedStatus: a.status, siteStatus: a.net, recentErrors: a.errors,
    };
  }

  save(a) {
    const dir = path.join(this.dir, a.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ title: a.title, glyph: a.glyph, dir: a.dir, feeds: a.feeds, access: a.access, held: !!a.held }, null, 2));
    fs.writeFileSync(path.join(dir, 'index.html'), a.html);
  }

  check({ glyph, feeds, access }) {
    if (glyph !== undefined && !GLYPH.test(glyph)) throw new Error('glyph must be SVG path data only, for example "M4 12h16M12 4v16".');
    if (feeds && new Set(feeds.map((f) => f.id)).size !== feeds.length) throw new Error('Feed ids must be unique.');
    for (const s of access ?? []) if (!isHost(s.host)) throw new Error(`Not a site: "${s.host}". Give the host only, in lower case, for example "api.github.com" or "localhost:3000".`);
    if (access && new Set(access.map((s) => s.host)).size !== access.length) throw new Error('Name each site once.');
  }

  create({ title, html, glyph, feeds = [], access = [], dir, origin }) {
    this.check({ glyph, feeds, access });
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'app';
    const a = this.add({ id: `${slug}-${crypto.randomBytes(3).toString('hex')}`, title, html, glyph, feeds, access, dir });
    this.save(a);
    this.open(a, origin, 'agent');
    return a;
  }

  update({ id, title, html, glyph, feeds, access, origin }) {
    const a = this.need(id);
    this.check({ glyph, feeds, access });
    const before = this.hash(a);
    const [needed, online] = [this.needs(a), a.access.length > 0];
    if (feeds && JSON.stringify(feeds) !== JSON.stringify(a.feeds)) a.held = true; // even back to commands approved before
    Object.assign(a, { title: title ?? a.title, html: html ?? a.html, glyph: glyph ?? a.glyph, feeds: feeds ?? a.feeds, access: access ?? a.access, errors: [], net: {}, version: a.version + 1, pass: newPass() });
    if ((online || a.access.length) && this.hash(a) !== before) a.held = true; // giving up a site too: its notes may hold what the site said
    if (needed !== this.needs(a)) this.shelve(a, needed);
    this.keys.drop(a.id, a.access.filter((s) => s.key).map((s) => s.host)); // keys for sites it no longer names
    this.save(a);
    this.open(a, origin, 'agent');
    return a;
  }

  /**
   * An app with nothing left to allow runs any code at once, so what it kept while it had something is put out of
   * reach, and comes back when it next needs the user's leave.
   */
  shelve(a, away) {
    const [notes, shelf] = ['data.json', 'shelved.json'].map((f) => path.join(this.dir, a.id, f));
    a.data = null;
    try { fs.renameSync(...(away ? [notes, shelf] : [shelf, notes])); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }

  /** by: 'user' pressed it, which lifts a hold; 'agent' asked, which sets one; 'restore' brings back a project as it was. */
  open(a, origin, by = 'restore') {
    const held = by === 'user' ? false : by === 'agent' && !a.open ? true : !!a.held;
    if (held !== !!a.held) { a.held = held; this.save(a); }
    a.open = true;
    this.send('app:show', { app: this.view(a), origin, by });
    this.start(a);
  }

  close(a) {
    a.open = false;
    this.stop(a);
  }

  /** Permanent: the app's files and its approval both go. The window asks twice before calling this. */
  discard(a) {
    this.close(a);
    fs.rmSync(path.join(this.dir, a.id), { recursive: true, force: true });
    this.all.delete(a.id);
    this.keys.drop(a.id, []);
    if (this.approvals.delete(this.hash(a))) this.saveApprovals();
    this.send('app:gone', { id: a.id });
  }

  approve(a, hash, keys = {}) {
    if (hash !== this.hash(a)) return; // the commands changed after they were shown
    for (const s of a.access) if (s.key && typeof keys[s.host] === 'string' && keys[s.host].trim()) this.keys.set(a.id, s.host, keys[s.host].trim());
    a.held = false;
    this.save(a);
    this.approvals.add(hash);
    this.saveApprovals();
    this.send('app:show', { app: this.view(a) });
    this.start(a);
  }

  saveApprovals() { fs.writeFileSync(this.approvalsFile, JSON.stringify([...this.approvals])); }

  stop(a) {
    a.run++; // late results from an earlier run are dropped
    a.timers.forEach(clearInterval);
    a.timers = [];
  }

  async start(a) {
    this.stop(a);
    a.status = {};
    if (!this.approved(a)) return;
    const run = a.run;
    const env = await this.env();
    if (run !== a.run) return;
    for (const feed of a.feeds) {
      let busy = false;
      const tick = () => {
        if (busy) return;
        busy = true;
        const [cmd, ...args] = feed.command; // never a shell string
        execFile(cmd, args, { cwd: a.dir, env, timeout: 30_000, maxBuffer: 5 * 1024 * 1024 }, (err, stdout, stderr) => {
          busy = false;
          if (run !== a.run) return;
          let data = null;
          const error = err ? (stderr || err.message).trim().slice(0, 2000) : null;
          if (!err) { try { data = JSON.parse(stdout); } catch { data = stdout; } }
          a.status[feed.id] = { ok: !err, at: new Date().toISOString(), error, sample: stdout.slice(0, 500) };
          this.send('feed', { appId: a.id, feedId: feed.id, data, error });
        });
      };
      tick();
      a.timers.push(setInterval(tick, feed.every * 1000));
    }
  }

  /** What the page of an app asks. Only the code the app has now is heard: older code may still hold what a site said. */
  async ask(a, pass, what, params) {
    if (pass !== a.pass) throw new Error('This code has been replaced');
    return this.answer(a, what, params);
  }

  /** What an app asks of Ion itself. An app with nothing to allow may keep notes straight away. */
  async answer(a, what, params) {
    if (what === 'fetch') return this.fetch(a, params ?? {});
    if (!this.approved(a)) throw new Error('Waiting for the user to allow this app'); // its notes may hold what a site said
    const file = path.join(this.dir, a.id, 'data.json');
    if (!a.data) { try { a.data = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))); } catch { a.data = new Map(); } }
    const { name, value } = params ?? {};
    if (what === 'load') return a.data.get(name) ?? null;
    if (what !== 'save' || typeof name !== 'string') throw new Error('Not something Ion does');
    const next = new Map(a.data);
    if (typeof value === 'string') next.set(name, value); else next.delete(name);
    const text = JSON.stringify(Object.fromEntries(next));
    if (text.length > SPACE) throw new Error('An app can keep 2 MB');
    a.data = next;
    fs.writeFileSync(file, text);
    return null;
  }

  async fetch(a, params) {
    if (!this.approved(a)) throw new Error('Waiting for the user to allow this app');
    if (!a.access.length) throw new Error('This app has no access list, so it cannot reach any site');
    const now = Date.now();
    a.recent = a.recent.filter((t) => now - t < 60_000);
    if (a.busy >= 8 || a.recent.length >= 240) throw new Error('Too many requests at once. Ask less often.');
    a.recent.push(now);
    a.busy++;
    let host = null;
    try { host = new URL(params.url).host; } catch { /* the request will say so */ }
    const note = (ok, more) => { if (a.access.some((s) => s.host === host)) a.net[host] = { ok, at: new Date().toISOString(), ...more }; };
    try {
      const { status, headers, body } = await request(a.access, (h) => this.keys.get(a.id, h), params);
      note(status < 400, { status });
      // A key the site does not accept is asked for again.
      if (status === 401 && a.access.some((s) => s.host === host && s.key) && this.approved(a)) {
        a.held = true;
        this.save(a);
        this.send('app:show', { app: { ...this.view(a), refused: host }, by: 'restore' });
      }
      const kept = Object.entries(headers).filter(([k]) => !/^(set-cookie|content-encoding|content-length|transfer-encoding|connection)/i.test(k)).map(([k, v]) => [k, [v].flat().join(', ')]);
      return { status, headers: kept, body: new Uint8Array(body) };
    } catch (e) { note(false, { error: e.message }); throw e; } finally { a.busy--; }
  }

  report(a, message) { a.errors = [...a.errors, String(message).slice(0, 500)].slice(-10); }

  document(id, hue) {
    const a = this.all.get(id);
    if (!a) return new Response('', { status: 404 });
    return new Response(`<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark">${material(Number(hue) || 0)}${bridge(a.pass)}\n${a.html}`, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store' },
    });
  }
}

module.exports = { Apps };
