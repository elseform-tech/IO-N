// Ion apps: storage, the sandboxed document, the commands that feed them, and the sites they may reach.
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const files = require('./files.js');
const { log } = require('./log.js');
const { isHost, request } = require('./net.js');
const { why } = require('./trouble.js');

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

const SPACE = 2 * 1024 * 1024; // what one app may keep
const KEEP = 10; // earlier versions of each app
const GLYPH = /^[MmLlHhVvCcSsQqTtAaZz0-9\s,.+-]{1,1500}$/;

// Each version of an app's code gets its own, so that code already replaced but still on screen can be told apart.
const newPass = () => crypto.randomBytes(16).toString('hex');

const LOOKS = ['title', 'glyph', 'html', 'feeds', 'access']; // what an update changes and a version keeps
const pick = (o) => Object.fromEntries(LOOKS.map((k) => [k, o[k]]));

/** What in an app would tie it to the project it was made in. For the agent to look at: a name can also be a plain word. */
function ties(a, project, home = os.homedir()) {
  const text = [a.title, a.html, ...a.feeds.flatMap((f) => f.command)].join('\n');
  const has = (word) => new RegExp(`(?<![\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(text);
  const name = path.basename(project);
  return [
    ...(project !== home && project !== '/' && text.includes(project) ? [`the path ${project}`] : text.includes(`${home}/`) ? [`a path in ${home}`] : []),
    ...(project !== home && name.length > 2 && has(name) ? [`the name "${name}"`] : []),
  ];
}

// An app is one thing, shown in any number of projects. What belongs to a project is kept in its place there: the folder
// its commands run in, whether it is held, its timers and results. `project` is the folder of a board, and where
// it is left out, the project the app was made in is meant.

class Apps {
  /** env: returns a promise for the environment commands run with. keys: where the user's API keys are kept. */
  constructor({ dir, send, env, keys = { get: () => null, has: () => false, set() {}, drop() {} } }) {
    this.keys = keys;
    this.dir = path.join(dir, 'apps');
    this.approvalsFile = path.join(dir, 'approvals.json');
    this.send = send;
    this.env = env;
    this.all = new Map();
    fs.mkdirSync(this.dir, { recursive: true });
    const given = files.read(this.approvalsFile);
    this.approvals = new Set(Array.isArray(given) ? given : []);
    for (const { name: id } of fs.readdirSync(this.dir, { withFileTypes: true }).filter((d) => d.isDirectory())) {
      try {
        const m = files.read(path.join(this.dir, id, 'manifest.json'));
        if (!m) throw new Error('its manifest is missing or damaged');
        const html = fs.readFileSync(path.join(this.dir, id, 'index.html'), 'utf8');
        const file = path.join(this.dir, id, 'manifest.json');
        const a = this.add({ id, title: m.title, glyph: m.glyph, feeds: m.feeds, access: m.access ?? [], dir: m.dir, home: m.home ?? m.dir, only: !!m.only, at: m.at ?? fs.statSync(file).mtimeMs, html });
        // Before apps could be in several projects, each had one folder, one hold, and one set of notes.
        const places = m.places ?? { [m.dir]: { dir: m.dir, held: m.held !== undefined && m.held !== false } };
        for (const [project, p] of Object.entries(places)) this.place(a, project, { dir: p.dir, held: p.held !== false });
        if (!m.places) {
          if (a.feeds.length) { try { fs.renameSync(path.join(this.dir, id, 'data.json'), this.notes(a, this.place(a, m.dir))); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
          this.save(a);
        }
      } catch (e) { log('warn', `Skipped saved app ${id}: ${e.message}`); }
    }
  }

  add(fields) {
    const a = { version: 1, pass: newPass(), access: [], places: new Map(), at: Date.now(), busy: 0, recent: [], ...fields };
    this.all.set(a.id, a);
    return a;
  }

  need(id) {
    const a = this.all.get(id);
    if (!a) throw new Error(`No Ion app with id "${id}". Use list_ion_apps.`);
    return a;
  }

  /** Where an app is, or would be, in a project. */
  place(a, project = a.home, fields) {
    if (!a.places.has(project)) {
      const held = [...a.places.values()].some((p) => p.held);
      a.places.set(project, { project, dir: project, held, open: false, status: {}, net: {}, errors: [], timers: [], run: 0, ...fields });
    }
    return a.places.get(project);
  }

  // Approval covers the exact commands, their timing and the folder, and the sites. Any change asks again. What an app
  // does with a key, with leave to send, or with what its commands print once it can reach a site, is up to its code,
  // so then the code is covered too. The folder matters only to commands: without any, one approval is good everywhere.
  hash(a, project) {
    const code = a.access.some((s) => s.send || s.key) || (a.access.length && a.feeds.length) ? a.html : null;
    return crypto.createHash('sha256').update(JSON.stringify([a.id, a.feeds.length ? this.place(a, project).dir : a.dir, a.feeds, ...(a.access.length ? [a.access, code] : [])])).digest('hex');
  }
  needs(a) { return a.feeds.length > 0 || a.access.length > 0; }
  // An app an agent brought back is held: an approved command may run a script the agent can edit, so
  // starting it again is for the user to do.
  approved(a, project) { return !this.needs(a) || (!this.place(a, project).held && this.approvals.has(this.hash(a, project))); }

  /** What the window knows of an app wherever it is. */
  face(a) { return { id: a.id, title: a.title, glyph: a.glyph, dir: a.dir, home: a.home, only: a.only, past: this.past(a).length }; }

  view(a, project) {
    const p = this.place(a, project);
    return { ...this.face(a), feeds: a.feeds, access: a.access.map((s) => ({ ...s, known: !!s.key && this.keys.has(a.id, s.host) })), project: p.project, dir: p.dir, version: a.version, open: p.open, approved: this.approved(a, p.project), hash: this.hash(a, p.project) };
  }

  /** For an agent, about the app in the project the agent is in. */
  describe(a, project) {
    const p = this.place(a, project);
    const tied = a.only ? [] : ties(a, a.home);
    return {
      id: a.id, title: a.title, open: p.open, folder: p.dir, feeds: a.feeds, access: a.access,
      approval: !this.needs(a) ? 'not needed' : this.approved(a, p.project) ? 'approved' : 'waiting for the user to press run in the app window',
      feedStatus: p.status, siteStatus: p.net, recentErrors: p.errors,
      ...(a.only ? { belongsTo: a.home } : {}),
      alsoOpenIn: [...a.places.values()].filter((x) => x.open && x !== p).map((x) => x.project),
      ...(tied.length ? { portability: `This app can be opened in any project, but it contains ${tied.join(' and ')}. Unless that is harmless, work it out from the folder the commands run in, or set only_here if the app is about this one project.` } : {}),
    };
  }

  save(a) {
    const dir = path.join(this.dir, a.id);
    const places = Object.fromEntries([...a.places.values()].map((p) => [p.project, { dir: p.dir, held: !!p.held }]));
    fs.mkdirSync(dir, { recursive: true });
    files.write(path.join(dir, 'manifest.json'), JSON.stringify({ title: a.title, glyph: a.glyph, dir: a.dir, home: a.home, only: a.only, at: a.at, feeds: a.feeds, access: a.access, places }, null, 2));
    files.write(path.join(dir, 'index.html'), a.html);
  }

  check({ glyph, feeds, access }) {
    if (glyph !== undefined && !GLYPH.test(glyph)) throw new Error('glyph must be SVG path data only, for example "M4 12h16M12 4v16".');
    if (feeds && new Set(feeds.map((f) => f.id)).size !== feeds.length) throw new Error('Feed ids must be unique.');
    for (const s of access ?? []) if (!isHost(s.host)) throw new Error(`Not a site: "${s.host}". Give the host only, in lower case, for example "api.github.com" or "localhost:3000".`);
    if (access && new Set(access.map((s) => s.host)).size !== access.length) throw new Error('Name each site once.');
  }

  /** dir: where its commands run in this project, which can be a folder inside it. */
  create({ title, html, glyph, feeds = [], access = [], only_here: only = false, dir, project = dir, origin }) {
    this.check({ glyph, feeds, access });
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'app';
    const a = this.add({ id: `${slug}-${crypto.randomBytes(3).toString('hex')}`, title, html, glyph, feeds, access, dir, home: project, only });
    this.place(a, project, { dir });
    this.save(a);
    this.open(a, origin, 'agent', project);
    return a;
  }

  update({ id, title, html, glyph, feeds, access, only_here: only, project, origin }) {
    const a = this.need(id);
    const here = project ?? a.home;
    this.check({ glyph, feeds, access });
    if (only && !a.only) a.home = here;
    a.only = only ?? a.only;
    this.change(a, { title, html, glyph, feeds, access });
    if (!a.only || here === a.home) this.open(a, origin, 'agent', here);
    this.refresh(a, here);
    return a;
  }

  /** Puts new code, commands or sites in the place of the old, which are kept as a version. */
  change(a, fields) {
    const next = { ...pick(a), ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) };
    const before = this.hash(a);
    const [needed, online] = [this.needs(a), a.access.length > 0];
    const hold = () => a.places.forEach((p) => { p.held = true; });
    if (JSON.stringify(next) !== JSON.stringify(pick(a))) { this.retain(a); a.at = Date.now(); }
    if (JSON.stringify(next.feeds) !== JSON.stringify(a.feeds)) hold(); // even back to commands approved before
    Object.assign(a, next, { version: a.version + 1, pass: newPass() });
    a.places.forEach((p) => Object.assign(p, { errors: [], net: {} }));
    if ((online || a.access.length) && this.hash(a) !== before) hold(); // giving up a site too: its notes may hold what the site said
    if (needed !== this.needs(a)) this.shelve(a, needed);
    this.keys.drop(a.id, a.access.filter((s) => s.key).map((s) => s.host)); // keys for sites it no longer names
    this.save(a);
  }

  /** Shows an app as it now is wherever it is open, other than in one project already seen to. */
  refresh(a, but) {
    for (const p of a.places.values()) {
      if (!p.open || p.project === but) continue;
      this.send('app:show', { app: this.view(a, p.project), by: 'restore' });
      this.start(a, p.project);
    }
    this.send('app:face', { app: this.face(a) });
  }

  // ---------- versions ----------
  past(a) {
    try { return fs.readdirSync(path.join(this.dir, a.id, 'versions')).map((f) => Number(/^(\d+)\.json$/.exec(f)?.[1])).filter(Boolean).sort((x, y) => y - x); } catch { return []; }
  }

  retain(a) {
    const dir = path.join(this.dir, a.id, 'versions');
    const all = this.past(a);
    fs.mkdirSync(dir, { recursive: true });
    files.write(path.join(dir, `${(all[0] ?? 0) + 1}.json`), JSON.stringify({ at: a.at, ...pick(a) }));
    for (const n of all.slice(KEEP - 1)) fs.rmSync(path.join(dir, `${n}.json`), { force: true });
  }

  version(a, n) {
    const v = files.read(path.join(this.dir, a.id, 'versions', `${Number(n)}.json`));
    if (!v) throw new Error('That version is gone');
    return v;
  }

  /** The latest first. */
  versions(a) {
    return this.past(a).flatMap((n) => { try { const { at, title, glyph } = this.version(a, n); return [{ n, at, title, glyph }]; } catch { return []; } });
  }

  /** Back to an earlier version, for the user only. The one it replaces takes its place among the versions. */
  revert(a, n) {
    const { at, ...old } = this.version(a, n);
    fs.rmSync(path.join(this.dir, a.id, 'versions', `${Number(n)}.json`));
    // An icon it did not have then is not to be kept from later.
    this.change(a, { ...old, glyph: old.glyph ?? null });
    a.at = at;
    this.save(a);
    this.refresh(a);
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
  open(a, origin, by = 'restore', project = a.home) {
    const p = this.place(a, project);
    const held = by === 'user' ? false : by === 'agent' && !p.open ? true : !!p.held;
    if (held !== !!p.held) { p.held = held; this.save(a); }
    p.open = true;
    this.send('app:show', { app: this.view(a, project), origin, by });
    this.start(a, project);
  }

  close(a, project) {
    const p = this.place(a, project);
    p.open = false;
    this.stop(p);
  }

  /** Permanent: the app's files and its approval both go. The window asks twice before calling this. */
  discard(a) {
    for (const project of a.places.keys()) this.close(a, project);
    fs.rmSync(path.join(this.dir, a.id), { recursive: true, force: true });
    this.all.delete(a.id);
    this.keys.drop(a.id, []);
    const given = [...a.places.keys()].map((project) => this.approvals.delete(this.hash(a, project)));
    if (given.some(Boolean)) this.saveApprovals();
    this.send('app:gone', { id: a.id });
  }

  approve(a, hash, keys = {}, project = a.home) {
    if (hash !== this.hash(a, project)) return; // the commands changed after they were shown
    for (const s of a.access) if (s.key && typeof keys[s.host] === 'string' && keys[s.host].trim()) this.keys.set(a.id, s.host, keys[s.host].trim());
    // Commands are allowed for one folder. Sites are the same from any, so one answer does for every project.
    const places = a.feeds.length ? [this.place(a, project)] : [...a.places.values()];
    const waiting = places.filter((p) => p.open && !this.approved(a, p.project));
    for (const p of places) p.held = false;
    this.save(a);
    this.approvals.add(hash);
    this.saveApprovals();
    for (const p of new Set([this.place(a, project), ...waiting])) {
      if (!p.open && p.project !== project) continue;
      this.send('app:show', { app: this.view(a, p.project) });
      this.start(a, p.project);
    }
  }

  saveApprovals() { files.write(this.approvalsFile, JSON.stringify([...this.approvals])); }

  stop(p) {
    p.run++; // late results from an earlier run are dropped
    p.timers.forEach(clearInterval);
    p.timers = [];
  }

  stopAll() { for (const a of this.all.values()) a.places.forEach((p) => this.stop(p)); }

  async start(a, project) {
    const p = this.place(a, project);
    this.stop(p);
    p.status = {};
    if (!this.approved(a, p.project)) return;
    const { run } = p;
    const env = await this.env();
    if (run !== p.run) return;
    for (const feed of a.feeds) {
      let busy = false;
      const tick = () => {
        if (busy) return;
        busy = true;
        const [cmd, ...args] = feed.command; // never a shell string
        execFile(cmd, args, { cwd: p.dir, env, timeout: 30_000, maxBuffer: 5 * 1024 * 1024 }, (err, stdout, stderr) => {
          busy = false;
          if (run !== p.run) return;
          let data = null;
          const error = err ? (stderr || err.message).trim().slice(0, 2000) : null;
          if (!err) { try { data = JSON.parse(stdout); } catch { data = stdout; } }
          p.status[feed.id] = { ok: !err, at: new Date().toISOString(), error, sample: stdout.slice(0, 500) };
          this.send('feed', { appId: a.id, project: p.project, feedId: feed.id, data, error, why: err ? why(err, stdout, stderr, feed.command, p.dir) : null });
        });
      };
      tick();
      p.timers.push(setInterval(tick, feed.every * 1000));
    }
  }

  /** What the page of an app asks. Only the code the app has now is heard: older code may still hold what a site said. */
  async ask(a, pass, what, params, project) {
    if (pass !== a.pass) throw new Error('This code has been replaced');
    return this.answer(a, what, params, project);
  }

  /** What an app asks of Ion itself. An app with nothing to allow may keep notes straight away. */
  async answer(a, what, params, project) {
    if (what === 'fetch') return this.fetch(a, params ?? {}, project);
    if (!this.approved(a, project)) throw new Error('Waiting for the user to allow this app'); // its notes may hold what a site said
    // What an app notes about a folder stays with that project. Otherwise its notes are the same everywhere.
    const at = a.feeds.length ? this.place(a, project) : a;
    const file = at === a ? path.join(this.dir, a.id, 'data.json') : this.notes(a, at);
    if (!at.data) at.data = new Map(Object.entries(files.read(file) ?? files.read(path.join(this.dir, a.id, 'data.json')) ?? {}));
    const { name, value } = params ?? {};
    if (what === 'load') return at.data.get(name) ?? null;
    if (what !== 'save' || typeof name !== 'string') throw new Error('Not something Ion does');
    const next = new Map(at.data);
    if (typeof value === 'string') next.set(name, value); else next.delete(name);
    const text = JSON.stringify(Object.fromEntries(next));
    if (text.length > SPACE) throw new Error('An app can keep 2 MB');
    at.data = next;
    files.write(file, text);
    return null;
  }

  notes(a, p) { return path.join(this.dir, a.id, `notes-${crypto.createHash('sha256').update(p.project).digest('hex').slice(0, 16)}.json`); }

  async fetch(a, params, project) {
    const p = this.place(a, project);
    if (!this.approved(a, p.project)) throw new Error('Waiting for the user to allow this app');
    if (!a.access.length) throw new Error('This app has no access list, so it cannot reach any site');
    const now = Date.now();
    a.recent = a.recent.filter((t) => now - t < 60_000);
    if (a.busy >= 8 || a.recent.length >= 240) throw new Error('Too many requests at once. Ask less often.');
    a.recent.push(now);
    a.busy++;
    let host = null;
    try { host = new URL(params.url).host; } catch { /* the request will say so */ }
    const note = (ok, more) => { if (a.access.some((s) => s.host === host)) p.net[host] = { ok, at: new Date().toISOString(), ...more }; };
    try {
      const { status, headers, body } = await request(a.access, (h) => this.keys.get(a.id, h), params);
      note(status < 400, { status });
      // A key the site does not accept is asked for again.
      if (status === 401 && a.access.some((s) => s.host === host && s.key) && this.approved(a, p.project)) {
        p.held = true;
        this.save(a);
        this.send('app:show', { app: { ...this.view(a, p.project), refused: host }, by: 'restore' });
      }
      const kept = Object.entries(headers).filter(([k]) => !/^(set-cookie|content-encoding|content-length|transfer-encoding|connection)/i.test(k)).map(([k, v]) => [k, [v].flat().join(', ')]);
      return { status, headers: kept, body: new Uint8Array(body) };
    } catch (e) { note(false, { error: e.message }); throw e; } finally { a.busy--; }
  }

  report(a, message, project) { const p = this.place(a, project); p.errors = [...p.errors, String(message).slice(0, 500)].slice(-10); }

  document(id, hue) {
    const a = this.all.get(id);
    if (!a) return new Response('', { status: 404 });
    return new Response(`<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark">${material(Number(hue) || 0)}${bridge(a.pass)}\n${a.html}`, {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-store' },
    });
  }
}

module.exports = { Apps, ties };
