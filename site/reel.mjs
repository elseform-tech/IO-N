// The apps, one after another. Each is a real Ion app in a sandboxed frame: it forms as you reach it, wakes when it is
// pressed, and is taken away once it is far, so that nothing plays where nobody looks.
import { ICON, icon } from './ion/look.mjs';
import { h } from './ion/parts.mjs';
import { Forming } from './ion/tiles/forming.mjs';
import { serveApp } from './pretend.mjs';

const HUES = { load: 225, quota: 305, invaders: 165, castle: 262, candle: 345, yours: 285 };
const touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
let awake = null;

function sleep() {
  if (!awake) return;
  awake.el.classList.remove('awake');
  awake = null;
}

class Live {
  constructor(el, calm) {
    Object.assign(this, { el, calm, name: el.dataset.app, said: el.querySelector('h3').textContent });
    this.tile = el.querySelector('.tile');
    this.fill = h('div', { className: 'fill' });
    this.press = h('button', { className: 'press', onclick: () => this.wake() }, h('span', { textContent: el.dataset.do }));
    this.press.setAttribute('aria-label', `${el.dataset.do}: ${this.said.slice(5)}`);
    if (touch && 'keys' in el.dataset) { this.press.disabled = true; this.press.firstChild.textContent = 'Play it on a computer'; }
    this.go = h('button', { className: 'let-go', textContent: 'Done', onclick: () => { sleep(); this.press.focus({ preventScroll: true }); } });
    this.tile.append(this.fill, this.press, this.go);
    this.press.hidden = true;
  }

  async show() {
    if (this.frame) return;
    const frame = this.frame = h('iframe', { title: this.said.slice(5), src: `apps/${this.name}.html` });
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('tabindex', '-1');
    const loaded = new Promise((done) => { frame.onload = done; });
    this.stop = serveApp(frame, this.name, () => this.wake());
    this.fill.append(frame);
    if (!this.seen && !this.calm) {
      this.seen = true;
      const forming = this.forming = new Forming(this.fill, this.said.slice(5));
      await Promise.all([loaded, wait(1500)]);
      if (this.frame !== frame) return;
      await forming.gather(this.el.dataset.glyph);
    } else await loaded;
    if (this.frame !== frame) return;
    this.forming = null;
    frame.classList.add('here');
    this.press.hidden = false;
  }

  hide() {
    if (!this.frame) return;
    if (awake === this) sleep();
    if (this.forming) this.seen = false;
    this.stop();
    this.frame.remove();
    this.frame = null;
    this.forming?.end();
    this.forming = null;
    this.press.hidden = true;
  }

  wake() {
    if (awake === this) return;
    sleep();
    awake = this;
    this.el.classList.add('awake');
    // Asking again when it already has the keys would look like leaving, and games pause for that.
    if (document.activeElement !== this.frame) this.frame.focus({ preventScroll: true });
  }
}

/** The visitor's own sentence. Nothing can be built here, and it says so. */
function yours(calm) {
  const form = document.querySelector('#yours');
  const tile = form.parentElement;
  const input = form.querySelector('input');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const idea = input.value.trim() || input.placeholder;
    form.hidden = true;
    if (!calm) {
      const forming = new Forming(tile, idea);
      await wait(1900);
      await forming.gather(ICON.apps);
    }
    const line = `/ion ${idea}`;
    let copied = true;
    try { await navigator.clipboard.writeText(line); } catch { copied = false; }
    const title = h('h4', { textContent: line, tabIndex: -1 });
    const answer = h('div', { className: 'answer' }, title,
      h('p', { textContent: `${copied ? 'Copied. ' : ''}Paste it into Claude Code or Codex in Ion, and your agent builds it for real.` }),
      h('a', { className: 'get big', href: '#get', textContent: 'Get Ion' }),
      h('button', { className: 'again', textContent: 'Ask for something else', onclick: () => { answer.remove(); form.hidden = false; input.value = ''; input.focus(); } }));
    tile.append(answer);
    title.focus({ preventScroll: true });
  });
}

export function reel(calm) {
  document.documentElement.classList.toggle('touch', touch);
  const all = [...document.querySelectorAll('.app')];
  const line = document.querySelector('.line');
  const cap = document.querySelector('.cap');
  const rail = all.map((el) => {
    const a = h('a', { href: `#${el.id}`, tabIndex: -1 }, icon(el.dataset.glyph, 22));
    return a;
  });
  document.querySelector('.rail').append(...rail);

  let now = null;
  async function say(el) {
    if (now === el) return;
    now = el;
    rail.forEach((a, i) => a.classList.toggle('on', all[i] === el));
    document.documentElement.style.setProperty('--h', HUES[el.dataset.app]);
    const words = el.querySelector('h3').textContent;
    const typed = h('span');
    const rest = h('span', { className: 'rest' }); // already in place, so that nothing moves as it is typed
    cap.style.opacity = 0;
    line.replaceChildren(typed, h('i', { className: 'caret' }), rest);
    for (let i = calm ? words.length : 0; i <= words.length; i += 1) {
      typed.textContent = words.slice(0, i);
      rest.textContent = words.slice(i);
      if (i < words.length) await wait(18);
      if (now !== el) return;
    }
    cap.innerHTML = el.querySelector('p').innerHTML;
    cap.style.opacity = 1;
  }

  const middle = new IntersectionObserver((seen) => seen.forEach((s) => { if (s.isIntersecting) say(s.target); else if (now === s.target && awake?.el === s.target) sleep(); }), { rootMargin: '-50% 0px -50% 0px' });
  const lives = new Map(all.filter((el) => el.dataset.app !== 'yours').map((el) => [el, new Live(el, calm)]));
  const near = new IntersectionObserver((seen) => seen.forEach((s) => { if (s.isIntersecting) lives.get(s.target).show(); }), { threshold: 0.35 });
  const far = new IntersectionObserver((seen) => seen.forEach((s) => { if (!s.isIntersecting) lives.get(s.target).hide(); }), { rootMargin: '40% 0px' });
  all.forEach((el) => { middle.observe(el); if (lives.has(el)) { near.observe(el); far.observe(el); } });
  addEventListener('pointerdown', (e) => { if (awake && !awake.tile.contains(e.target)) sleep(); });
  yours(calm);
}
