// What an app cannot show, said by Ion, so that no app fails in silence. Drawn outside the sandbox.
import { ICON, glyphOf, icon } from '../look.mjs';
import { h } from '../parts.mjs';

const CRACK = 'M-2 12.4L5.3 11l4.3 2.7 4.1-4.3 3.6 2.6 8.7-1.4';
// Browsers report these though nothing the user would miss has gone wrong.
const HARMLESS = /ResizeObserver loop|NotAllowedError|AbortError/;

export class Notice {
  /** broken(bad): told whether the app itself is broken, which its agent can mend. */
  constructor(el, frame, broken) { Object.assign(this, { el, frame, broken, bad: new Map(), good: new Set(), dismissed: new Set(), feeds: [], shown: '' }); }

  /** The app starts afresh. */
  reset(app) {
    this.app = app;
    this.feeds = (app.feeds ?? []).map((f) => f.id);
    this.bad.clear();
    this.good.clear();
    this.empty = false;
    this.draw();
  }

  /** Nothing is said while Ion is asking whether the app may run. */
  hold(held) { this.held = held; this.draw(); }

  set(key, why, said = '') {
    if (why) this.bad.set(key, { why: String(why).slice(0, 140), said: String(said ?? '').trim().split('\n')[0].slice(0, 200) }); else this.bad.delete(key);
    this.draw();
  }

  feed({ feedId, error, why }) {
    if (!error) this.good.add(feedId);
    this.set(`feed ${feedId}`, error && (why ?? 'Something it needs did not work'), error);
  }

  site(url, { error, value }) {
    let host = 'The site';
    try { ({ host } = new URL(url)); } catch { /* the error says so */ }
    const { status } = value ?? {};
    const refused = status === 403 ? `${host} refused` : status === 429 ? `${host} was asked too often` : status >= 500 ? `${host} is having trouble` : null;
    this.set(`site ${host}`, error ? error.replace(/: [A-Z][A-Z0-9_]+$/, '') : refused, error ?? (refused && `Status ${status}`));
  }

  code(message) {
    if (HARMLESS.test(message) || [...this.bad].some(([k, b]) => k.startsWith('site ') && message.includes(b.why))) return;
    this.set('code', 'Something in this app broke', message);
  }

  /** Whether that is the app's own doing. */
  blank() {
    if (!this.bad.has('code')) return false;
    this.empty = true;
    this.draw();
    return true;
  }
  told(text) { this.set('app', typeof text === 'string' ? text : null); }

  /** The whole tile only if there is nothing behind it: it drew nothing, or everything it runs on failed from the start. */
  get whole() { return this.empty || (this.feeds.length > 0 && !this.good.size && this.feeds.every((id) => this.bad.has(`feed ${id}`))); }

  draw() {
    const { whole } = this;
    this.broken(!this.held && this.bad.size > 0 && (whole || this.bad.has('code')));
    const all = [...new Map([...this.bad.values()].map((b) => [b.why, b])).values()];
    const some = whole ? all : all.filter((b) => !this.dismissed.has(b.why));
    const next = this.held || !some.length ? '' : JSON.stringify([whole, some]);
    if (next === this.shown) return; // the same failure every few seconds is said once
    this.shown = next;
    const old = this.note;
    this.note = null;
    if (next) this.note = whole ? this.cover(some) : this.line(some);
    if (old?.classList.contains('whole') && !next && !this.held) {
      old.classList.add('mended');
      setTimeout(() => old.remove(), 750);
    } else old?.remove();
    this.frame.classList.toggle('short', !!next && !whole);
    if (this.note) this.el.append(this.note);
  }

  /** The app's own icon, cracked. */
  cover(all) {
    const [top, low] = ['top', 'low'].map((c) => { const i = icon(glyphOf(this.app)); i.classList.add(c); return i; });
    const crack = icon(CRACK);
    crack.classList.add('crack');
    return h('div', { className: 'notice whole', role: 'status' }, h('div', { className: 'broken' }, top, low, crack),
      ...all.slice(0, 4).flatMap(({ why, said }) => [h('p', { textContent: why }), ...(said && said !== why ? [h('small', { textContent: said })] : [])]));
  }

  line(all) {
    const x = h('button', { ariaLabel: 'Hide this' }, icon(ICON.close, 12));
    x.onclick = () => { all.forEach((b) => this.dismissed.add(b.why)); this.draw(); };
    return h('div', { className: 'notice line', role: 'status', title: all.map((b) => b.said || b.why).join('\n') }, h('p', { textContent: all.map((b) => b.why).join(' · ') }), x);
  }

  dispose() { this.note?.remove(); }
}
