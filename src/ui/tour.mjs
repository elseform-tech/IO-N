// How Ion works, shown by a small Ion that plays itself: asking for an app, arranging, switching projects,
// and answering an agent. It uses the real face and the real particles, so what it shows is what happens.
import { Face } from './brand.mjs';
import { Forming } from './forming.mjs';
import { Likeness } from './likeness.mjs';
import { ICON, icon } from './look.mjs';

const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const TIDE = 'M3 15c2-2.4 4-2.4 6 0s4 2.4 6 0 4-2.4 6 0M12 4a6.5 6.5 0 0 1 6.5 6.5M12 4a6.5 6.5 0 0 0-6.5 6.5M12 10.5V7';
const HERE = { name: 'harbour', hue: 285 };
const THERE = { name: 'greenhouse', hue: 165 };

/** What to say depends on who is listening: only Claude has the /ion command. */
const ASK = { claude: '/ion a tide clock', codex: 'make an Ion app: a tide clock' };

/** The app that arrives: a day of tide as a ring, with now marked in light. */
function tideClock() {
  const at = (i, r) => { const a = (i / 72) * Math.PI * 2 - Math.PI / 2; return `${(50 + Math.cos(a) * r).toFixed(2)} ${(50 + Math.sin(a) * r).toFixed(2)}`; };
  const deep = (i) => 27 + 8 * Math.cos((i / 72) * Math.PI * 4 - 0.9);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('class', 'tide');
  const put = (d, name) => { const p = document.createElementNS(svg.namespaceURI, 'path'); p.setAttribute('d', d); p.setAttribute('class', name); svg.append(p); };
  put(Array.from({ length: 72 }, (_, i) => (i === 10 ? '' : `M${at(i, 21)}L${at(i, deep(i))}`)).join(''), 'hours');
  put(`M${at(10, 21)}L${at(10, 42)}`, 'now');
  return svg;
}

export class Tour {
  constructor(agent) {
    this.fast = matchMedia('(prefers-reduced-motion: reduce)').matches; // then each part is a still picture
    this.agent = agent;
    this.versions = {};
    this.face = new Face(20);
    this.name = h('span');
    this.map = h('div', { className: 't-map' });
    this.stage = h('div', { className: 't-stage' });
    this.pointer = h('div', { className: 't-pointer' }, icon('M5 3l13 10-6 .8L9 20z', 30));
    this.keys = h('div', { className: 't-keys' }, h('kbd', { textContent: 'ctrl' }), h('kbd', { textContent: 'tab' }));
    this.screen = h('div', { className: 't-screen', ariaHidden: 'true' },
      h('div', { className: 't-top' }, this.face.el, icon(ICON.folder, 12), this.name),
      h('div', { className: 't-tools' }, ...['agents', 'apps', 'claude', 'codex', 'shell', 'projects'].map((k) => icon(ICON[k], 12))), this.stage, this.map, this.keys, this.pointer);
    this.parts = [
      ['Ask for an app', '', 11000, () => this.ask()],
      ['Arrange', 'Drag in the picture at the top', 7000, () => this.arrange()],
      ['Switch projects', 'Hold Ctrl, tap Tab', 6500, () => this.change()],
      ['Answer an agent', 'When the eyes turn amber, press them', 7500, () => this.answer()],
    ].map(([title, how, ms, play], i) => {
      const hint = h('span', { textContent: how });
      const line = h('i');
      const button = h('button', { onclick: () => this.play(i) }, line, h('strong', { textContent: title }), hint);
      return { button, hint, line, ms, play };
    });
    this.el = h('section', { className: 'tour', ariaLabel: 'How Ion works' }, h('h2', { textContent: 'How Ion works' }), this.screen,
      h('div', { className: 't-parts' }, ...this.parts.map((p) => p.button)));
    this.speak();
    this.play(0);
  }

  speak() {
    this.parts[0].hint.textContent = `Say “${ASK[this.agent]}”`;
    this.parts[3].hint.textContent = this.agent === 'claude' ? 'When the eyes turn amber, press them' : 'With Claude, the eyes turn amber. Press them';
  }

  /** The agent someone picks changes what they will have to say. */
  for(agent) {
    const next = Object.hasOwn(ASK, agent) ? agent : 'claude';
    if (next === this.agent) return;
    this.agent = next;
    this.speak();
    this.play(0);
  }

  /** The versions people have, so the likeness shows theirs. It is used from the next part on. */
  about(all) { for (const a of all) this.versions[a.id] = a.version; }

  // ---------- playing ----------
  async play(i) {
    const run = this.run = {}; // a newer run makes this one stop at its next pause
    this.parts.forEach((p, n) => { p.button.classList.toggle('on', n === i); p.button.setAttribute('aria-pressed', n === i); p.sweep?.cancel(); });
    const part = this.parts[i];
    const began = performance.now();
    if (!this.fast) part.sweep = part.line.animate([{ transform: 'scaleX(0)' }, { transform: 'none' }], { duration: part.ms, fill: 'forwards' });
    try {
      this.clear();
      await part.play();
      if (this.fast) return;
      await this.wait(Math.max(0, part.ms - (performance.now() - began)));
    } catch (e) { if (e !== run) throw e; return; }
    this.play((i + 1) % this.parts.length);
  }

  wait(ms) {
    const { run } = this;
    if (this.fast) return Promise.resolve();
    return new Promise((done, stop) => { setTimeout(() => (this.run === run ? done() : stop(run)), ms); });
  }

  clear() {
    this.forming?.end();
    this.forming = null;
    this.face.mood(null);
    this.stage.replaceChildren();
    this.map.replaceChildren();
    this.map.classList.remove('open');
    this.keys.className = 't-keys';
    this.pointer.classList.remove('shown', 'down');
    this.go(HERE);
  }

  go({ name, hue }) { this.name.textContent = name; this.screen.style.setProperty('--h', hue); }

  // ---------- pieces ----------
  board(where) {
    const b = h('div', { className: 't-board' });
    b.style.setProperty('--h', where.hue);
    this.stage.append(b);
    return b;
  }

  tile(b, x, w, ...kids) {
    const t = h('div', { className: 't-tile' }, ...kids);
    b.append(t);
    this.put(t, x, w);
    return t;
  }

  put(t, x, w) { Object.assign(t.style, { left: `${x}%`, width: `${w}%` }); }

  text(...lines) { return h('div', { className: 't-text' }, ...lines); }
  line(text, name = '') { return h('p', { className: name, textContent: text }); }

  piece(x, w, on, glyph = ICON[this.agent]) { const p = h('i', { className: on ? 'on' : '' }, icon(glyph, 26)); this.put(p, x, w); this.map.append(p); return p; }

  async point(el, fx = 0.5, fy = 0.5) {
    const s = this.screen.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    Object.assign(this.pointer.style, { left: `${((r.x + r.width * fx - s.x) / s.width) * 100}%`, top: `${((r.y + r.height * fy - s.y) / s.height) * 100}%` });
    this.pointer.classList.add('shown');
    await this.wait(800);
  }

  /** A tile with the chosen agent in it. */
  coder(b, x, w, dir = HERE.name, agent = this.agent) {
    const it = new Likeness(agent, this.versions[agent], `~/${dir}`);
    it.tile = this.tile(b, x, w, it.el);
    return it;
  }

  /** A project with its agent and the app it made, as the first part leaves it. */
  harbour() {
    const b = this.board(HERE);
    const coder = this.coder(b, 0, 49.4);
    coder.enter(ASK[this.agent]);
    coder.reply('Your tide clock is open.');
    const app = this.tile(b, 50.6, 49.4, tideClock());
    return { b, term: coder.tile, app };
  }

  // ---------- the parts ----------
  async ask() {
    const b = this.board(HERE);
    const coder = this.coder(b, 0, 100);
    const one = this.piece(0, 100, true);
    await this.wait(1100);
    for (const c of ASK[this.agent]) { coder.type(c); await this.wait(62); }
    await this.wait(600);
    coder.enter();
    coder.busy();
    this.face.mood('working');
    const split = () => { this.put(coder.tile, 0, 49.4); this.put(one, 0, 48); this.piece(52, 48, false, TIDE); };
    let app;
    if (this.agent === 'claude') { // only Claude tells Ion what was asked, so only then is there a place kept
      app = this.tile(b, 50.6, 49.4);
      split();
      this.forming = new Forming(app, 'a tide clock');
      await this.wait(3400);
      await this.forming.gather(TIDE);
      this.forming = null;
      await this.wait(0);
    } else {
      await this.wait(2600);
      app = this.tile(b, 50.6, 49.4);
      split();
    }
    app.append(tideClock());
    this.face.mood(null);
    this.face.feel('glad', 1800);
    await this.wait(500);
    coder.reply('Your tide clock is open.');
  }

  async arrange() {
    const { term, app } = this.harbour();
    const left = this.piece(0, 48, true);
    const right = this.piece(52, 48, false, TIDE);
    await this.wait(700);
    await this.point(this.map);
    this.map.classList.add('open');
    await this.wait(500);
    await this.point(right);
    this.pointer.classList.add('down');
    right.classList.add('held');
    await this.wait(350);
    this.point(left).catch(() => {}); // the piece travels with the pointer
    this.put(right, 0, 48);
    this.put(left, 52, 48);
    this.put(app, 0, 49.4);
    this.put(term, 50.6, 49.4);
    await this.wait(950);
    this.pointer.classList.remove('down');
    right.classList.remove('held');
    await this.wait(900);
    this.pointer.classList.remove('shown');
    this.map.classList.remove('open');
  }

  async change() {
    const { b } = this.harbour();
    this.piece(0, 48, true);
    this.piece(52, 48);
    const next = this.board(THERE);
    const other = this.coder(next, 0, 100, THERE.name);
    other.enter('which beds need water?');
    other.reply('Three of them, all by the door.');
    next.classList.add('after');
    await this.wait(700);
    this.keys.classList.add('shown', 'ctrl');
    await this.wait(650);
    this.keys.classList.add('tab');
    b.classList.add('card');
    next.classList.add('card');
    await this.wait(650);
    this.keys.classList.remove('tab');
    b.classList.add('before');
    next.classList.remove('after');
    await this.wait(1300);
    this.keys.classList.remove('ctrl');
    next.classList.remove('card');
    b.classList.add('gone');
    this.go(THERE);
    this.map.replaceChildren();
    this.piece(0, 100, true);
    await this.wait(700);
    this.keys.classList.remove('shown');
  }

  async answer() {
    const b = this.board(HERE);
    const other = this.tile(b, 0, 49.4, this.text(this.line('harbour % ls'), this.line('boats   charts   tides'), this.line('harbour %')));
    const coder = this.coder(b, 50.6, 49.4, HERE.name, 'claude'); // Codex does not tell Ion when it is asking
    const agent = coder.tile;
    coder.enter('tidy the charts');
    coder.busy();
    this.piece(0, 48, true);
    const mark = this.piece(52, 48);
    this.face.mood('working');
    await this.wait(1200);
    coder.ask('Delete 3 old charts?');
    agent.classList.add('asking');
    mark.classList.add('asking');
    this.face.mood('asking');
    if (this.fast) return;
    await this.wait(1500);
    await this.point(this.face.el, 0.6, 0.7);
    this.pointer.classList.add('down');
    await this.wait(200);
    this.pointer.classList.remove('down');
    other.classList.add('quiet');
    await this.wait(900);
    coder.answered('Deleted 3 old charts.');
    agent.classList.remove('asking');
    mark.classList.remove('asking');
    this.pointer.classList.remove('shown');
    this.face.mood(null);
    this.face.feel('glad', 1500);
  }

  end() { this.run = null; this.parts.forEach((p) => p.sweep?.cancel()); this.forming?.end(); this.face.end(); }
}
