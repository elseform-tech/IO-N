// Getting started, and every new project after: who builds, and what it is called. With no agent here yet, it only helps to
// install one, with Ion's plugin if it takes one, in plain sight: the command, then what it says, which stays until the user
// moves on. How Ion works comes after.
import { Face } from '../brand.mjs';
import { ICON, hueOf, icon } from '../look.mjs';
import { TermTile } from '../tiles/terminal.mjs';
import { Tour } from './tour.mjs';

const { host } = window;
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

export class Welcome {
  /** onDone(dir, agent) opens a project. onLeave is given when there is a project to go back to. */
  constructor({ agent, about, home, projectsIn, hue, onDone, onLeave }) {
    Object.assign(this, { chosen: agent, about, home, projectsIn, hue, onDone, onLeave, agents: [], recent: [], name: onLeave ? '' : 'default' });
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
    this.agents = found.map((a) => ({ ...known.find((k) => k.id === a.id), ...a }));
    this.recent = recent;
    if (!this.agents.some((a) => a.id === this.chosen)) this.chosen = found.find((a) => a.installed)?.id ?? found[0].id;
    const fresher = !known.length;
    this.draw();
    if (fresher && !this.where.hidden) this.where.querySelector('input').select();
    // Whether they are signed in and current takes a moment longer, so it follows.
    this.heard(await host.call('agents:check'));
  }

  heard(all) {
    this.agents = this.agents.map((a) => { const now = all.find((x) => x.id === a.id); return now ? { ...a, ...now, checked: true } : a; });
    this.tour.about(all);
    if (!this.term) this.draw();
  }

  get agent() { return this.agents.find((a) => a.id === this.chosen); }

  /** The one thing to do next about the chosen agent: { say, act, task, command }. Nothing is said that the screen already shows. */
  next(a) {
    if (!a.installed) return { act: `Install ${a.name}`, task: 'install', command: a.install, then: a.adds };
    if (a.updating) return { say: `Updating ${a.name}` };
    if (!a.checked) return {};
    if (a.signedOut) return { act: a.signin && 'Sign in', task: 'signin', command: a.signin };
    if (a.failed) return { say: `The update did not work: ${a.failed}`, act: 'Try again', task: 'update' };
    if (a.behind) return { act: `Update to ${a.latest}`, task: 'update' };
    if (a.adding) return { say: `Adding @Ion to ${a.name}` };
    if (a.canAdd) return { say: a.notAdded ? `Adding @Ion did not work: ${a.notAdded}` : `Ask for apps with @Ion in ${a.name}`, act: a.notAdded ? 'Try again' : 'Add @Ion', task: 'add' };
    return { say: this.about.find((x) => x.id === a.id).note };
  }

  /** What stands under each agent's name. */
  word(a) {
    if (!a.installed) return 'Not installed';
    if (!a.checked) return 'Installed';
    return a.signedOut ? 'Not signed in' : a.version ?? 'Installed';
  }

  draw() {
    const held = this.el.contains(document.activeElement) && document.activeElement.ariaLabel;
    this.who.replaceChildren(h('div', { className: 'row' }, ...this.agents.map((a) => {
      const b = h('button', { className: `one${a.id === this.chosen ? ' on' : ''}${a.installed ? '' : ' missing'}`, ariaLabel: [a.name, this.word(a)].filter(Boolean).join(', ') },
        icon(ICON[a.id], 30), h('span', { textContent: a.name }), h('small', { className: a.signedOut ? 'needs' : '', textContent: this.word(a) }));
      b.setAttribute('aria-pressed', a.id === this.chosen);
      b.onclick = () => { if (this.term) return; this.chosen = a.id; this.draw(); this.face.feel('glad', 700); };
      return b;
    })));
    this.tour.for(this.chosen);
    const { installed, id } = this.agent;
    this.where.hidden = !installed || !!this.term;
    if (!this.term) this.advise(installed, id);
    if (!this.where.hidden && !this.where.contains(document.activeElement)) this.places();
    if (held) [...this.el.querySelectorAll('button')].find((b) => b.ariaLabel === held)?.focus();
  }

  /** The next thing to do about the agent, if there is one, with its command and its button. */
  advise(installed, id) {
    this.el.classList.toggle('ready', installed);
    const alone = !this.agents.some((a) => a.installed);
    this.el.classList.toggle('alone', alone);
    this.tour.show(!alone);
    const { say, act, task, command, then } = this.next(this.agent);
    this.gate.className = `need${task === 'update' || !act ? '' : ' first'}`;
    this.gate.hidden = !say && !act;
    this.gate.replaceChildren();
    if (say) this.gate.append(h('p', { textContent: say }));
    for (const c of [command, then]) if (c) this.gate.append(h('code', { textContent: c }));
    if (act) {
      const run = h('button', { className: 'run', textContent: act, ariaLabel: act.includes(this.agent.name) ? act : `${act}, ${this.agent.name}` });
      run.onclick = () => { if (task === 'update' || task === 'add') host.call(`agents:${task}`, { id }); else this.start(id, task); };
      this.gate.append(run);
    }
  }

  /** What the project is called, which is all that Ion needs. A folder of one's own is there for who wants it. */
  places() {
    const name = h('input', { value: this.name, placeholder: 'name', spellcheck: false, autocomplete: 'off', maxLength: 100, ariaLabel: 'Project name' });
    const said = h('p', { className: 'said' });
    said.setAttribute('role', 'status');
    const start = h('button', { className: 'run', textContent: 'Start' });
    const short = (dir) => (dir.startsWith(`${this.home}/`) ? `~${dir.slice(this.home.length)}` : dir);
    const form = h('form', {}, h('label', {}, h('span', { textContent: `${short(this.projectsIn)}/` }), name), start);
    let warned = null; // the name for which it was said that git is missing
    name.oninput = () => { this.name = name.value; said.textContent = ''; };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (start.disabled) return;
      start.disabled = true;
      const { dir, git, error } = await host.call('named', { name: name.value });
      start.disabled = false;
      if (error) { said.textContent = error; name.focus(); return; }
      if (!git && warned !== name.value) { warned = name.value; said.textContent = 'Git did not work here, so changes cannot be undone. Press Start again to go on without it.'; return; }
      this.go(dir);
    };
    const known = [...new Set([...(this.asked ? [this.asked] : []), ...this.recent])].slice(0, 4).map((dir) => {
      const b = h('button', { className: 'known', title: dir, ariaLabel: dir }, h('span', { textContent: dir === this.home ? '~' : dir.split('/').at(-1) }));
      b.style.setProperty('--h', hueOf(dir));
      b.onclick = () => this.go(dir);
      return b;
    });
    const pick = h('button', { className: 'pick', ariaLabel: 'Choose another folder' }, icon(ICON.folder, 16), h('span', { textContent: 'Other folder' }));
    pick.onclick = async () => { const dir = await host.call('folder'); if (dir) this.go(dir); };
    this.where.replaceChildren(form, said, h('div', { className: 'row' }, ...known, pick));
  }

  /** Installing and signing in both run in plain sight: the command stays, with a terminal under it. */
  start(id, task) {
    const screen = h('div', { className: 'term' });
    const stop = h('button', { className: 'stop', textContent: 'Cancel' });
    stop.onclick = () => { this.finish(); this.load(true); };
    this.gate.className = 'need';
    this.where.hidden = true;
    this.said = h('p', { textContent: task === 'signin' ? 'Your browser opens to sign in' : `Installing ${this.agent.name}` });
    this.said.setAttribute('role', 'status');
    this.gate.replaceChildren(...[this.agent[task], task === 'install' && this.agent.adds].filter(Boolean).map((c) => h('code', { textContent: c })), screen, this.said, stop);
    this.task = task;
    this.face.mood('working');
    this.term = new TermTile({ id: `i-${crypto.randomUUID().slice(0, 8)}`, el: screen, dir: this.home, install: id, task, hue: this.hue, onDir() {} });
    this.term.focus();
  }

  finish() { const { term } = this; this.term = null; term?.dispose(); this.face.mood(null); }

  write(id, data) { if (this.term?.id === id) this.term.write(data); }

  async ended(id, code) {
    if (this.term?.id !== id) return;
    this.face.mood(null);
    // Installed but without Ion's plugin is still installed: adding that is then the next thing to do.
    if (code === 0 || this.task === 'install') {
      await this.load(true);
      if (this.term?.id !== id) return;
      if (this.agent.installed) {
        this.face.feel('glad');
        const on = () => {
          this.finish();
          this.draw();
          (this.agent.signedOut ? this.gate.querySelector('.run') : this.where.querySelector('input'))?.focus();
        };
        if (this.task === 'signin') { on(); return; }
        // What the installer said stays on screen until it has been read.
        this.offer(`${this.agent.name} is installed`, 'Continue', on);
        this.gate.classList.add('first');
        return;
      }
    }
    // It did not work: leave what it said on screen, and offer another go.
    this.face.feel('worried', 2500);
    this.offer('That did not work', 'Try again', () => { this.finish(); this.draw(); });
  }

  /** Once a command has ended: how it went, and the way on in place of Cancel. */
  offer(said, act, onclick) {
    this.said.textContent = said;
    const b = this.gate.querySelector('.stop');
    Object.assign(b, { className: 'run', textContent: act, onclick });
    b.focus();
  }

  go(dir) {
    // Asked for before there is anyone to work in it: it is kept, as the first to choose from.
    if (!this.agent?.installed) { this.asked = dir; if (this.agent) this.draw(); return; }
    host.call('agent', { id: this.chosen });
    this.onDone(dir, this.chosen);
  }

  focus() { (this.el.querySelector('.one.on') ?? this.el).focus(); }
  dispose() { this.term?.dispose(); this.tour.end(); this.face.end(); this.el.remove(); }
}
