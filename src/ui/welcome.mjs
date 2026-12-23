// Getting started. Ion has no default project: it shows how it works, then asks who builds, and where. Agents that are missing
// can be installed here, in plain sight and only after the command has been shown.
import { Face } from './brand.mjs';
import { ICON, hueOf, icon } from './look.mjs';
import { TermTile } from './terminal.mjs';
import { Tour } from './tour.mjs';

const { host } = window;
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const SHELL = { id: 'shell', name: 'Terminal', installed: true };

export class Welcome {
  /** onDone(dir, agent) opens a project. onLeave is given when there is a project to go back to. */
  constructor({ agent, home, hue, onDone, onLeave }) {
    Object.assign(this, { chosen: agent, home, hue, onDone, onLeave, agents: [SHELL] });
    this.face = new Face(150);
    this.who = h('div', { className: 'who' });
    this.gate = h('div', { className: 'need' });
    this.where = h('div', { className: 'where' });
    this.el = h('section', { id: 'welcome', ariaLabel: 'Get started' }, h('div', { className: 'setup' }, this.face.el, this.who, this.gate, this.where));
    this.tour = new Tour(agent === 'codex' ? 'codex' : 'claude');
    this.el.prepend(this.tour.el);
    if (onLeave) {
      const x = h('button', { className: 'leave', ariaLabel: 'Back' }, icon(ICON.close, 16));
      x.onclick = onLeave;
      this.el.append(x);
    }
    this.el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.term) this.onLeave?.(); });
    this.el.addEventListener('dragover', (e) => { e.preventDefault(); this.where.classList.add('over'); });
    this.el.addEventListener('dragleave', () => this.where.classList.remove('over'));
    this.el.addEventListener('drop', async (e) => {
      e.preventDefault();
      this.where.classList.remove('over');
      const file = e.dataTransfer.files[0];
      const dir = file && host.pathOf(file);
      if (dir && await host.call('isdir', { dir })) this.go(dir);
    });
    this.load();
  }

  async load(fresh = false) {
    const [found, recent] = await Promise.all([host.call('agents', { fresh }), host.call('recent')]);
    this.agents = [...found, SHELL];
    this.recent = recent;
    if (!this.agents.some((a) => a.id === this.chosen)) this.chosen = found.find((a) => a.installed)?.id ?? 'claude';
    this.draw();
  }

  get agent() { return this.agents.find((a) => a.id === this.chosen); }

  draw() {
    this.who.replaceChildren(h('h2', { textContent: 'Who builds?' }), h('div', { className: 'row' }, ...this.agents.map((a) => {
      const b = h('button', { className: `one${a.id === this.chosen ? ' on' : ''}${a.installed ? '' : ' missing'}` },
        icon(ICON[a.id], 30), h('span', { textContent: a.name }));
      b.setAttribute('aria-pressed', a.id === this.chosen);
      b.onclick = () => { if (this.term) return; this.chosen = a.id; this.draw(); this.face.feel('glad', 700); };
      return b;
    })));
    this.tour.for(this.chosen);
    const { installed, install, id } = this.agent;
    this.el.classList.toggle('ready', installed);
    if (installed) this.gate.replaceChildren();
    else if (!this.term) {
      const run = h('button', { className: 'run', ariaLabel: `Install ${this.agent.name}` }, icon(ICON.run, 18));
      run.onclick = () => this.install(id);
      this.gate.replaceChildren(h('code', { textContent: install }), run);
    }
    const pick = h('button', { className: 'pick', ariaLabel: 'Choose a project folder', disabled: !installed }, icon(ICON.folder, 40));
    pick.onclick = async () => { const dir = await host.call('folder'); if (dir) this.go(dir); };
    const known = this.recent.slice(0, 4).map((dir) => {
      const b = h('button', { className: 'known', disabled: !installed, title: dir }, h('span', { textContent: dir === this.home ? '~' : dir.split('/').at(-1) }));
      b.style.setProperty('--h', hueOf(dir));
      b.onclick = () => this.go(dir);
      return b;
    });
    this.where.replaceChildren(h('h2', { textContent: 'Where?' }), h('div', { className: 'row' }, pick, ...known));
  }

  install(id) {
    const screen = h('div', { className: 'term' });
    this.gate.replaceChildren(screen);
    this.face.mood('working');
    this.term = new TermTile({ id: `i-${crypto.randomUUID().slice(0, 8)}`, el: screen, dir: this.home, install: id, hue: this.hue, onDir() {} });
    this.term.focus();
  }

  write(id, data) { if (this.term?.id === id) this.term.write(data); }

  async ended(id, code) {
    if (this.term?.id !== id) return;
    const { term } = this;
    await this.load(true);
    this.face.mood(null);
    if (code === 0 && this.agent.installed) {
      this.term = null;
      term.dispose();
      this.draw();
      this.face.feel('glad');
      this.where.querySelector('.pick').focus();
      return;
    }
    // It did not work: leave what the installer said on screen, and offer another go.
    this.face.feel('worried', 2500);
    const again = h('button', { className: 'run', ariaLabel: 'Try again' }, icon(ICON.every, 18));
    again.onclick = () => { term.dispose(); this.term = null; this.draw(); };
    this.gate.append(again);
    again.focus();
  }

  go(dir) {
    if (!this.agent?.installed) return;
    host.call('agent', { id: this.chosen });
    this.onDone(dir, this.chosen);
  }

  focus() { (this.el.querySelector('.one.on') ?? this.el).focus(); }
  dispose() { this.term?.dispose(); this.tour.end(); this.face.end(); this.el.remove(); }
}
