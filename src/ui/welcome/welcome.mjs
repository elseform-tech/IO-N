// Getting started. Ion has no default project: it shows how it works, then asks who builds, and where. Agents that are missing
// can be installed here, in plain sight and only after the command has been shown.
import { Face } from '../brand.mjs';
import { ICON, hueOf, icon } from '../look.mjs';
import { TermTile } from '../tiles/terminal.mjs';
import { Tour } from './tour.mjs';

const { host } = window;
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const SHELL = { id: 'shell', name: 'Terminal', installed: true };

export class Welcome {
  /** onDone(dir, agent) opens a project. onLeave is given when there is a project to go back to. */
  constructor({ agent, about, home, hue, onDone, onLeave }) {
    Object.assign(this, { chosen: agent, about, home, hue, onDone, onLeave, agents: [SHELL], recent: [] });
    this.face = new Face(150);
    this.who = h('div', { className: 'who' });
    this.gate = h('div', { className: 'need' });
    this.where = h('div', { className: 'where' });
    this.el = h('section', { id: 'welcome', ariaLabel: 'Get started' }, h('div', { className: 'setup' }, this.face.el, this.who, this.gate, this.where));
    this.tour = new Tour(about.some((a) => a.id === agent) ? agent : about[0].id, Object.fromEntries(about.map((a) => [a.id, a.ask])));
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
    const known = this.agents;
    this.agents = [...found.map((a) => ({ ...known.find((k) => k.id === a.id), ...a })), SHELL];
    this.recent = recent;
    if (!this.agents.some((a) => a.id === this.chosen)) this.chosen = found.find((a) => a.installed)?.id ?? 'claude';
    this.draw();
    // Whether they are signed in and current takes a moment longer, so it follows.
    this.heard(await host.call('agents:check'));
  }

  heard(all) {
    this.agents = this.agents.map((a) => { const now = all.find((x) => x.id === a.id); return now ? { ...a, ...now, checked: true } : a; });
    this.tour.about(all);
    if (!this.term) this.draw();
  }

  get agent() { return this.agents.find((a) => a.id === this.chosen); }

  /** The one thing to do next about the chosen agent: { say, act, task, command }. */
  next(a) {
    if (a.id === 'shell') return { say: 'A plain terminal, with no agent. You can start one later from the top right.' };
    const { account, note } = this.about.find((x) => x.id === a.id);
    if (!a.installed) {
      const none = !this.agents.some((x) => x.installed && x.id !== 'shell');
      return {
        say: `${none ? 'There is no coding agent on this computer yet, and Ion needs one to build with.' : `${a.name} is not on this computer yet.`} This installs ${a.name}. Then you sign in with your ${account} account.`,
        act: 'Install', task: 'install', command: a.install,
      };
    }
    if (a.updating) return { say: `Updating ${a.name}` };
    if (!a.checked) return { say: `Found ${a.name}. Checking it` };
    if (a.signedOut) return { say: `${a.name} is installed. Sign in with your ${account} account to use it.`, act: a.signin && 'Sign in', task: 'signin', command: a.signin };
    if (a.failed) return { say: `The update did not work: ${a.failed}`, act: 'Try again', task: 'update' };
    if (a.behind) return { say: `${a.name} is ready to use. Version ${a.latest} is out.`, act: 'Update', task: 'update' };
    if (a.adding) return { say: `Adding @Ion to ${a.name}` };
    if (a.canAdd) return { say: `${a.name} is ready to use. ${a.notAdded ? `Adding @Ion did not work: ${a.notAdded}` : 'Add Ion to its @ list, so you can ask for apps with @Ion.'}${note ? ` ${note}` : ''}`, act: a.notAdded ? 'Try again' : 'Add @Ion', task: 'add' };
    return { say: `${a.name} is ready to use.${note ? ` ${note}` : ''}` };
  }

  /** What stands under each agent's name. */
  word(a) {
    if (a.id === 'shell') return 'No agent';
    if (!a.installed) return 'Not installed';
    if (!a.checked) return 'Installed';
    return a.signedOut ? 'Not signed in' : a.version ?? 'Installed';
  }

  draw() {
    const held = this.el.contains(document.activeElement) && document.activeElement.ariaLabel;
    this.who.replaceChildren(h('h2', { textContent: 'Who builds?' }), h('div', { className: 'row' }, ...this.agents.map((a) => {
      const b = h('button', { className: `one${a.id === this.chosen ? ' on' : ''}${a.installed ? '' : ' missing'}`, ariaLabel: `${a.name}, ${this.word(a)}` },
        icon(ICON[a.id], 30), h('span', { textContent: a.name }), h('small', { className: a.signedOut ? 'needs' : '', textContent: this.word(a) }));
      b.setAttribute('aria-pressed', a.id === this.chosen);
      b.onclick = () => { if (this.term) return; this.chosen = a.id; this.draw(); this.face.feel('glad', 700); };
      return b;
    })));
    this.tour.for(this.chosen);
    const { installed, id } = this.agent;
    this.el.classList.toggle('ready', installed);
    if (!this.term) {
      const { say, act, task, command } = this.next(this.agent);
      this.gate.className = `need${task === 'update' || task === 'add' || !act ? '' : ' first'}`;
      this.gate.replaceChildren(h('p', { textContent: say }));
      if (command) this.gate.append(h('code', { textContent: command }));
      if (act) {
        const run = h('button', { className: 'run', textContent: act, ariaLabel: `${act}, ${this.agent.name}` });
        run.onclick = () => { if (task === 'update' || task === 'add') host.call(`agents:${task}`, { id }); else this.start(id, task); };
        this.gate.append(run);
      }
    }
    const pick = h('button', { className: 'pick', ariaLabel: 'Choose a project folder', disabled: !installed }, icon(ICON.folder, 40));
    pick.onclick = async () => { const dir = await host.call('folder'); if (dir) this.go(dir); };
    const known = this.recent.slice(0, 4).map((dir) => {
      const b = h('button', { className: 'known', disabled: !installed, title: dir, ariaLabel: dir }, h('span', { textContent: dir === this.home ? '~' : dir.split('/').at(-1) }));
      b.style.setProperty('--h', hueOf(dir));
      b.onclick = () => this.go(dir);
      return b;
    });
    this.where.replaceChildren(h('h2', { textContent: 'Where?' }), h('div', { className: 'row' }, pick, ...known), h('p', { textContent: installed ? 'Choose the folder of a project' : 'First, an agent' }));
    if (held) [...this.el.querySelectorAll('button')].find((b) => b.ariaLabel === held)?.focus();
  }

  /** Installing and signing in both run in plain sight, in a terminal that takes the place of the button. */
  start(id, task) {
    const screen = h('div', { className: 'term' });
    const stop = h('button', { className: 'stop', textContent: 'Cancel' });
    stop.onclick = () => { this.finish(); this.load(true); };
    this.gate.className = 'need';
    this.gate.replaceChildren(h('p', { textContent: task === 'signin' ? 'Your browser opens to sign in. Come back here after.' : `Installing ${this.agent.name}. It may ask you something here.` }), screen, stop);
    this.face.mood('working');
    this.term = new TermTile({ id: `i-${crypto.randomUUID().slice(0, 8)}`, el: screen, dir: this.home, install: id, task, hue: this.hue, onDir() {} });
    this.term.focus();
  }

  finish() { const { term } = this; this.term = null; term?.dispose(); this.face.mood(null); }

  write(id, data) { if (this.term?.id === id) this.term.write(data); }

  async ended(id, code) {
    if (this.term?.id !== id) return;
    this.face.mood(null);
    if (code === 0) {
      await this.load(true);
      if (this.term?.id !== id) return;
      if (this.agent.installed) {
        this.finish();
        this.draw();
        this.face.feel('glad');
        (this.agent.signedOut ? this.gate.querySelector('.run') : this.where.querySelector('.pick'))?.focus();
        return;
      }
    }
    // It did not work: leave what it said on screen, and offer another go.
    this.face.feel('worried', 2500);
    this.gate.querySelector('p').textContent = 'That did not work. What it said is below.';
    const again = this.gate.querySelector('.stop');
    Object.assign(again, { className: 'run', textContent: 'Try again', onclick: () => { this.finish(); this.draw(); } });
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
