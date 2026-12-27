import { wearOf } from '../brand.mjs';
import { ICON, glyphOf, icon } from '../look.mjs';
import { Change } from './change.mjs';
import { Forming } from './forming.mjs';
import { Notice } from './notice.mjs';
import { h } from '../parts.mjs';

const { host } = window;
const plain = /^[\w./:=,@%+-]+$/;
// Anything beyond plain characters in a command is spelled out, so one command cannot look like another.
// Folder names may keep letters from left-to-right scripts.
const spell = (c) => `\\u{${c.codePointAt(0).toString(16)}}`;
const honest = (s) => s.replace(/[^\x20-\x7e]/gu, spell);
const honestDir = (s) => s.replace(/[^\x20-\x7e]/gu, (c) => (/[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{M}]/u.test(c) && !/\p{Default_Ignorable_Code_Point}/u.test(c) ? c : spell(c)));
const pace = (s) => (s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`);

/** A sandboxed app in a tile. */
export class AppTile {
  constructor({ el, app, hue, home, change, onLoad, onClose }) {
    Object.assign(this, { el, hue, home, onClose, latest: {} });
    this.frame = h('iframe', { title: app.title });
    this.frame.setAttribute('sandbox', 'allow-scripts');
    this.frame.onload = onLoad;
    el.append(this.frame);
    this.change = new Change(el, app, { ...change, leave: () => this.focus(), heard: (news) => this.forms(news) });
    this.notice = new Notice(el, this.frame, (bad) => this.change.broken(bad));
    this.show(app);
  }

  show(app) {
    this.id = app.id;
    this.project = app.project;
    const [was, first] = [this.blank, this.blank === undefined];
    this.blank = app.blank;
    if (app.blank) { this.frame.style.visibility = 'hidden'; if (first) this.change.begin(); return; }
    if (was) this.arrive(app);
    // It starts again once it is allowed: what it asked for before then was refused.
    const allowed = app.approved && this.gate;
    if (this.version !== app.version || allowed) {
      this.starts = (this.starts ?? 0) + 1;
      this.version = app.version;
      this.latest = {};
      this.notice.reset(app);
      this.frame.title = app.title;
      this.frame.src = `ion-app://${app.id}/?v=${app.version}&h=${this.hue}&n=${this.starts}`;
    }
    this.gate?.remove();
    this.gate = null;
    this.frame.style.visibility = app.approved ? '' : 'hidden';
    if (!app.approved) this.el.append(this.gate = this.ask(app));
    this.notice.hold(!app.approved);
    if (!app.approved) this.change.close(); // so that what is asked can be read
    if (app.refused) this.focus();
  }

  /** A new app, as its thread gets on with it: the space it will fill, or the question again if it came to nothing. */
  forms(news) {
    if (!this.blank) return;
    const stage = news?.stage;
    if (stage === 'lost' || stage === 'cut') {
      this.forming?.end();
      this.forming = null;
      this.change.begin(news.ask);
    } else if (!stage || stage === 'done') { // its agent has answered with words, which are there to be read
      this.forming?.pause();
      this.change.open(false);
    } else if (this.forming) this.forming.resume(); else this.forming = new Forming(this.el, news.ask, this.onClose, wearOf(this.id));
  }

  /** The particles draw its icon, then it appears. */
  arrive(app) {
    const { forming, frame } = this;
    this.forming = null;
    this.change.settle();
    if (!forming) return;
    frame.style.opacity = 0;
    forming.gather(glyphOf(app)).then(() => { frame.style.transition = 'opacity .45s'; frame.style.opacity = 1; });
  }

  // Drawn by Ion, outside the sandbox, so an app cannot cover or imitate it.
  ask(app) {
    const dir = app.dir.startsWith(this.home) ? `~${app.dir.slice(this.home.length)}` : app.dir;
    const run = h('button', { className: 'run', ariaLabel: 'Allow this and run' }, icon(ICON.run));
    const no = h('button', { ariaLabel: 'Put away without running' }, icon(ICON.close));
    const fields = new Map();
    const site = (s) => {
      const row = [h('span', { className: 'site' }, icon(ICON.site), h('span', { textContent: honest(s.host) })), h('span', { className: 'every', textContent: s.send ? 'reads and sends' : 'reads' })];
      if (s.key) {
        const again = app.refused === s.host;
        const field = h('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: again ? 'That key was not accepted' : s.known ? 'Key saved' : 'API key', ariaLabel: `API key for ${s.host}`, required: !s.known || again });
        field.onkeydown = (e) => { if (e.key === 'Enter') run.click(); };
        fields.set(s.host, field);
        const get = s.key.from && h('button', { className: 'get', textContent: 'Get a key' });
        if (get) get.onclick = () => host.call('app:link', { id: app.id, url: s.key.from });
        row.push(h('span', { className: 'key' }, icon(ICON.key), field, ...(get ? [get] : [])));
      }
      return h('li', {}, ...row);
    };
    run.onclick = () => {
      const missing = [...fields.values()].find((f) => f.required && !f.value.trim());
      if (missing) { missing.focus(); return; }
      host.call('app:approve', { id: app.id, project: app.project, hash: app.hash, keys: Object.fromEntries([...fields].map(([k, f]) => [k, f.value])) });
    };
    no.onclick = this.onClose;
    return h('div', { className: 'gate' },
      icon(glyphOf(app)),
      h('ol', {}, ...app.feeds.map((f, i) => h('li', {},
        ...(i ? [] : [h('span', { className: 'dir', textContent: honestDir(dir) })]),
        h('code', { textContent: honest(f.command.map((c) => (plain.test(c) ? c : JSON.stringify(c))).join(' ')) }),
        h('span', { className: 'every' }, icon(ICON.every), pace(f.every)))), ...(app.access ?? []).map(site)),
      h('div', { className: 'acts' }, run, no));
  }

  feed(msg) { this.latest[msg.feedId] = msg; this.post(msg); this.notice.feed(msg); }
  // A sandboxed frame has no origin to name, so '*' is needed. The page's CSP keeps the frame on ion-app:.
  post({ feedId, data, error }) { this.frame.contentWindow?.postMessage({ type: 'feed', feedId, data, error }, '*'); }

  message(m) {
    if (m.type === 'ready') Object.values(this.latest).forEach((x) => this.post(x));
    if (m.type === 'blank') { if (this.notice.blank()) this.health({ blank: true }); }
    if (m.type === 'trouble') { this.notice.told(m.text); this.health({ trouble: m.text }); }
    if (m.type === 'error') this.notice.code(String(m.message));
    if (m.type === 'error') host.call('app:error', { id: this.id, project: this.project, message: m.message });
    if (m.type === 'ask' && !this.gate) { // before it is allowed its questions go unanswered; it starts again after
      const { starts } = this;
      host.call('app:ask', { id: this.id, project: this.project, pass: m.pass, what: m.what, params: m.params }).then((said) => { if (starts !== this.starts) return; if (m.what === 'fetch') this.notice.site(m.params?.url, said); this.frame.contentWindow?.postMessage({ type: 'answer', n: m.n, pass: m.pass, ...said }, '*'); });
    }
    if (m.type === 'link') host.call('app:link', { id: this.id, url: m.url });
  }

  /** For the agent, which cannot see the tile. */
  health(how) { host.call('app:health', { id: this.id, project: this.project, ...how }); }

  tint() {}
  focus() {
    if (this.change.shown) { this.change.focus(); return; }
    (this.gate?.querySelector('input:required') ?? this.gate?.querySelector('.run') ?? this.frame).focus();
  }
  dispose() { this.blank = false; this.forming?.end(); this.change.dispose(); this.notice.dispose(); this.frame.remove(); }
}
