// Ion apps: storage, the sandboxed document, and the commands that feed them.
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const CSP = [
  'sandbox allow-scripts', "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'",
  'img-src data: blob:', 'media-src data: blob:', 'font-src data:', "form-action 'none'", "base-uri 'none'",
].join('; ');

const BRIDGE = `<script>(() => {
  for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) delete window[k];
  const latest = {}, subs = {};
  const post = (m) => parent.postMessage(m, '*');
  addEventListener('message', (e) => {
    if (e.source !== parent || e.data?.type !== 'feed') return;
    const { feedId, data, error } = e.data;
    latest[feedId] = [data, error];
    (subs[feedId] || []).forEach((cb) => cb(data, error));
  });
  addEventListener('error', (e) => post({ type: 'error', message: e.message + ' (line ' + e.lineno + ')' }));
  addEventListener('unhandledrejection', (e) => post({ type: 'error', message: String(e.reason) }));
  addEventListener('focus', () => post({ type: 'focus' }));
  window.ion = {
    onFeed(id, cb) { (subs[id] ||= []).push(cb); if (latest[id]) cb(...latest[id]); },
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

const GLYPH = /^[MmLlHhVvCcSsQqTtAaZz0-9\s,.+-]{1,1500}$/;

class Apps {
  /** env: returns a promise for the environment commands run with. */
  constructor({ dir, send, env }) {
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
        this.add({ id, title: m.title, glyph: m.glyph, feeds: m.feeds, dir: m.dir, held: m.held !== undefined && m.held !== false, html });
      } catch (e) { console.error(`Skipped saved app ${id}: ${e.message}`); }
    }
  }

  add(fields) {
    const a = { version: 1, open: false, status: {}, errors: [], timers: [], run: 0, ...fields };
    this.all.set(a.id, a);
    return a;
  }

  need(id) {
    const a = this.all.get(id);
    if (!a) throw new Error(`No Ion app with id "${id}". Use list_ion_apps.`);
    return a;
  }

  // Approval covers the exact commands, their timing and the folder. Any change asks again.
  hash(a) { return crypto.createHash('sha256').update(JSON.stringify([a.id, a.dir, a.feeds])).digest('hex'); }
  // An app an agent brought back is held: an approved command may run a script the agent can edit, so
  // starting it again is for the user to do.
  approved(a) { return a.feeds.length === 0 || (!a.held && this.approvals.has(this.hash(a))); }

  view(a) {
    return { id: a.id, title: a.title, glyph: a.glyph, feeds: a.feeds, dir: a.dir, version: a.version, open: a.open, approved: this.approved(a), hash: this.hash(a) };
  }

  describe(a) {
    return {
      id: a.id, title: a.title, open: a.open, folder: a.dir, feeds: a.feeds,
      feedApproval: a.feeds.length === 0 ? 'not needed' : this.approved(a) ? 'approved' : 'waiting for the user to press run in the app window',
      feedStatus: a.status, recentErrors: a.errors,
    };
  }

  save(a) {
    const dir = path.join(this.dir, a.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ title: a.title, glyph: a.glyph, dir: a.dir, feeds: a.feeds, held: !!a.held }, null, 2));
    fs.writeFileSync(path.join(dir, 'index.html'), a.html);
  }

  check({ glyph, feeds }) {
    if (glyph !== undefined && !GLYPH.test(glyph)) throw new Error('glyph must be SVG path data only, for example "M4 12h16M12 4v16".');
    if (feeds && new Set(feeds.map((f) => f.id)).size !== feeds.length) throw new Error('Feed ids must be unique.');
  }

  create({ title, html, glyph, feeds = [], dir, origin }) {
    this.check({ glyph, feeds });
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'app';
    const a = this.add({ id: `${slug}-${crypto.randomBytes(3).toString('hex')}`, title, html, glyph, feeds, dir });
    this.save(a);
    this.open(a, origin, 'agent');
    return a;
  }

  update({ id, title, html, glyph, feeds, origin }) {
    const a = this.need(id);
    this.check({ glyph, feeds });
    if (feeds && JSON.stringify(feeds) !== JSON.stringify(a.feeds)) a.held = true; // even back to commands approved before
    Object.assign(a, { title: title ?? a.title, html: html ?? a.html, glyph: glyph ?? a.glyph, feeds: feeds ?? a.feeds, errors: [], version: a.version + 1 });
    this.save(a);
    this.open(a, origin, 'agent');
    return a;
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
    if (this.approvals.delete(this.hash(a))) this.saveApprovals();
    this.send('app:gone', { id: a.id });
  }

  approve(a, hash) {
    if (hash !== this.hash(a)) return; // the commands changed after they were shown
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

  report(a, message) { a.errors = [...a.errors, String(message).slice(0, 500)].slice(-10); }

  document(id, hue) {
    const a = this.all.get(id);
    if (!a) return new Response('', { status: 404 });
    return new Response(`<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark">${material(Number(hue) || 0)}${BRIDGE}\n${a.html}`, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store' },
    });
  }
}

module.exports = { Apps };
