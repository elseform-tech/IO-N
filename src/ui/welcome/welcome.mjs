// Getting started, and every new project after: who builds, and what it is called. With no agent here yet, it only helps to
// install one: a spinner says what is being done, through signing in and adding Ion's plugin, and what the programs
// themselves say is behind Details. Neither commands nor paths are shown. How Ion works comes after.
import { Face } from '../brand.mjs';
import { ICON, hueOf, icon } from '../look.mjs';
import { TermTile } from '../tiles/terminal.mjs';
import { Tour } from './tour.mjs';
import { h } from '../parts.mjs';

const { host } = window;
/** What is being done, for as long as it takes. */
function working(text) {
  const p = h('p', { className: 'working' }, h('i', { className: 'spin' }), text);
  p.setAttribute('role', 'status');
  return p;
}

/** The next thing to do about Ion's plugin in an agent, which has none or an older one. */
function plugin(a) {
  const doing = a.oldPlugin ? 'Updating' : 'Installing';
  if (a.adding) return { busy: `${doing} Ion plugin in ${a.name}` };
  if (a.notAdded) return { say: `${doing} the Ion plugin did not work: ${a.notAdded}`, act: 'Try again', task: 'add' };
  if (a.oldPlugin) return { say: 'A newer Ion plugin is out', act: 'Update Ion plugin', task: 'add' };
  return { say: `Type @Ion to ask ${a.name} for an app`, act: 'Install Ion plugin', task: 'add' };
}

export class Welcome {
  /** onDone(dir, agent) opens a project. onLeave is given when there is a project to go back to. */
  constructor({ agent, about, version, home, hue, onDone, onLeave }) {
    Object.assign(this, { chosen: agent, about, home, hue, onDone, onLeave, agents: [], recent: [], name: onLeave ? '' : 'default' });
    this.face = new Face(150);
    this.who = h('div', { className: 'who' });
    this.gate = h('div', { className: 'need' });
    this.where = h('div', { className: 'where' });
    this.el = h('section', { id: 'welcome', ariaLabel: 'Get started' }, h('div', { className: 'setup' }, this.face.el, this.who, this.gate, this.where));
    this.tour = new Tour(about.some((a) => a.id === agent) ? agent : about[0].id, Object.fromEntries(about.map((a) => [a.id, a.ask])));
    this.el.prepend(this.tour.el);
    this.el.append(h('small', { className: 'build', textContent: `Ion ${version}` }));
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
    if (!this.term && this.agents.length) this.draw(); // news can come before the list has
  }

  get agent() { return this.agents.find((a) => a.id === this.chosen); }

  /** The one thing to do next about the chosen agent: { say, act, task }, or { busy } while it is being done. Nothing is said that the screen already shows. */
  next(a) {
    const gives = 'Comes with the Ion plugin, so you can ask it for apps'; // said before the press that installs it
    if (!a.installed) return { say: gives, act: `Install ${a.name}`, task: 'install' };
    if (a.updating) return { busy: `Updating ${a.name}` };
    if (!a.checked) return {};
    if (a.signedOut) return { say: a.signin && gives, act: a.signin && 'Sign in', task: 'signin' };
    if (a.failed) return { say: `The update did not work: ${a.failed}`, act: 'Try again', task: 'update' };
    if (a.behind) return { act: `Update to ${a.latest}`, task: 'update' };
    if (a.adding || a.canAdd) return plugin(a);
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

  /** The next thing to do about the agent if there is one, and its button. */
  advise(installed, id) {
    this.el.classList.toggle('ready', installed);
    const alone = !this.agents.some((a) => a.installed);
    this.el.classList.toggle('alone', alone);
    this.tour.show(!alone);
    const { say, busy, act, task } = this.next(this.agent);
    this.gate.className = `need${task === 'update' || !act ? '' : ' first'}`;
    this.gate.hidden = !say && !busy && !act;
    this.gate.replaceChildren();
    if (busy) this.gate.append(working(busy));
    if (say) this.gate.append(h('p', { textContent: say }));
    if (act) {
      const run = h('button', { className: 'run', textContent: act, ariaLabel: act.includes(this.agent.name) ? act : `${act}, ${this.agent.name}` });
      run.onclick = () => { if (task === 'update' || task === 'add') host.call(`agents:${task}`, { id }); else this.start(id, task); };
      this.gate.append(run);
    }
  }

  /** What the project is called, which is all that Ion needs. A folder of one's own is there for who wants it. */
  places() {
    const name = h('input', { id: 'project-name', value: this.name, placeholder: 'my-project', spellcheck: false, autocomplete: 'off', maxLength: 100 });
    const said = h('p', { className: 'said' });
    said.setAttribute('role', 'status');
    const start = h('button', { className: 'run', textContent: 'Start' });
    const form = h('form', {}, name, start);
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
    this.where.replaceChildren(h('label', { htmlFor: 'project-name', textContent: 'Name your project' }), form, said, h('div', { className: 'row' }, ...known, pick));
  }

  /**
   * Installs or signs in, in a terminal that stays out of sight until it is asked for or something goes wrong. It is a
   * real one, as signing in can ask for a code to be pasted.
   */
  start(id, task) {
    this.screen = h('div', { className: 'term away' });
    const details = h('button', { className: 'details', textContent: 'Details' });
    details.onclick = () => this.reveal(this.screen.classList.contains('away'));
    const stop = h('button', { className: 'stop', textContent: 'Cancel' });
    stop.onclick = () => { this.finish(); this.load(true); };
    this.gate.className = 'need';
    this.gate.hidden = false;
    this.where.hidden = true;
    this.said = working(task === 'signin' ? 'Sign in in your browser' : `Installing ${this.agent.name}`);
    this.gate.replaceChildren(this.said, this.screen, h('div', { className: 'row' }, details, stop));
    this.task = task;
    this.face.mood('working');
    this.term = new TermTile({ id: `i-${crypto.randomUUID().slice(0, 8)}`, el: this.screen, dir: this.home, install: id, task, hue: this.hue, onDir() {} });
    stop.focus();
  }

  reveal(on) {
    this.screen.classList.toggle('away', !on);
    this.gate.querySelector('.details').textContent = on ? 'Hide details' : 'Details';
    if (on) this.term.focus();
  }

  finish() { const { term } = this; this.term = null; term?.dispose(); this.face.mood(null); }

  write(id, data) { if (this.term?.id === id) this.term.write(data); }

  /** One press on Install does all there is to do: install, sign in, and add Ion's plugin where the agent takes one. */
  async ended(id, code) {
    if (this.term?.id !== id) return;
    if (code === 0) {
      await this.load(true);
      if (this.term?.id !== id) return;
      const { agent, task } = this;
      if (agent.installed) {
        this.finish();
        if (task === 'install' && agent.signedOut && agent.signin) { this.start(agent.id, 'signin'); return; }
        this.face.feel('glad');
        this.draw();
        this.where.querySelector('input').select();
        if (agent.canAdd) host.call('agents:add', { id: agent.id }); // it says how that goes, and nothing waits for it
        return;
      }
    }
    // It did not work: show what it said, and offer another go.
    this.face.mood(null);
    this.face.feel('worried', 2500);
    this.reveal(true);
    this.said.replaceChildren('That did not work');
    this.gate.querySelector('.details').remove();
    const again = this.gate.querySelector('.stop');
    Object.assign(again, { className: 'run', textContent: 'Try again', onclick: () => { this.finish(); this.draw(); } });
    again.focus();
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
