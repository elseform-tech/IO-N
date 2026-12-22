import { ICON, glyphOf, icon } from './look.mjs';

const { host } = window;
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const plain = /^[\w./:=,@%+-]+$/;
// Anything beyond plain characters in a command is spelled out, so one command cannot look like another.
// Folder names may keep letters from left-to-right scripts.
const spell = (c) => `\\u{${c.codePointAt(0).toString(16)}}`;
const honest = (s) => s.replace(/[^\x20-\x7e]/gu, spell);
const honestDir = (s) => s.replace(/[^\x20-\x7e]/gu, (c) => (/[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{M}]/u.test(c) && !/\p{Default_Ignorable_Code_Point}/u.test(c) ? c : spell(c)));
const pace = (s) => (s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`);

/** A sandboxed app in a tile. */
export class AppTile {
  constructor({ el, app, hue, home, onClose }) {
    Object.assign(this, { el, hue, home, onClose, latest: {} });
    this.frame = h('iframe', { title: app.title });
    this.frame.setAttribute('sandbox', 'allow-scripts');
    el.append(this.frame);
    this.show(app);
  }

  show(app) {
    this.id = app.id;
    if (this.version !== app.version) {
      this.version = app.version;
      this.latest = {};
      this.frame.title = app.title;
      this.frame.src = `ion-app://${app.id}/?v=${app.version}&h=${this.hue}`;
    }
    this.gate?.remove();
    this.gate = null;
    this.frame.style.visibility = app.approved ? '' : 'hidden';
    if (!app.approved) this.el.append(this.gate = this.ask(app));
  }

  // Drawn by Ion, outside the sandbox, so an app cannot cover or imitate it.
  ask(app) {
    const dir = app.dir.startsWith(this.home) ? `~${app.dir.slice(this.home.length)}` : app.dir;
    const run = h('button', { className: 'run', ariaLabel: 'Run these commands' }, icon(ICON.run));
    const no = h('button', { ariaLabel: 'Put away without running' }, icon(ICON.close));
    run.onclick = () => host.call('app:approve', { id: app.id, hash: app.hash });
    no.onclick = this.onClose;
    return h('div', { className: 'gate' },
      icon(glyphOf(app)),
      h('ol', {}, ...app.feeds.map((f, i) => h('li', {},
        ...(i ? [] : [h('span', { className: 'dir', textContent: honestDir(dir) })]),
        h('code', { textContent: honest(f.command.map((c) => (plain.test(c) ? c : JSON.stringify(c))).join(' ')) }),
        h('span', { className: 'every' }, icon(ICON.every), pace(f.every))))),
      h('div', { className: 'acts' }, run, no));
  }

  feed(msg) { this.latest[msg.feedId] = msg; this.post(msg); }
  // A sandboxed frame has no origin to name, so '*' is needed. The page's CSP keeps the frame on ion-app:.
  post({ feedId, data, error }) { this.frame.contentWindow?.postMessage({ type: 'feed', feedId, data, error }, '*'); }

  message(m) {
    if (m.type === 'ready') Object.values(this.latest).forEach((x) => this.post(x));
    if (m.type === 'error') host.call('app:error', { id: this.id, message: m.message });
    if (m.type === 'link') host.call('app:link', { id: this.id, url: m.url });
  }

  tint() {}
  focus() { (this.gate?.querySelector('.run') ?? this.frame).focus(); }
  dispose() { this.frame.remove(); }
}
