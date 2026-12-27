// Ion's face in the corner of an app. Press it and say what you need: the app's own thread gets it, or an agent in the
// project, as chosen under the text. While that thread runs, its screen is here, to follow it, answer it and write on.
// Drawn by Ion, outside the sandbox, so an app can neither press it nor read what is written.
import { Face, wearOf } from '../brand.mjs';
import { ICON, icon } from '../look.mjs';
import { h } from '../parts.mjs';

const WHY = { busy: (n) => `Waiting for ${n} to finish`, asking: (n) => `Waiting for your answer to ${n}`, box: (n) => `Waiting for ${n}'s message box to be empty` };
const SAYS = {
  held: (n, why) => WHY[why]?.(n) ?? '',
  typed: (n) => `Press Enter in ${n} to send it`,
  stuck: (n) => `${n} needs you before it can start`,
  asking: (n) => `${n} is asking you something`,
  cut: (n) => `${n} stopped before it had finished`,
  lost: (n, why) => (why ? `${n} could not start: ${why}` : `${n} closed before this was sent`),
};
// Both the app's thread and an agent in the project may be at work for one app. What needs the user is shown first.
const PRESSING = ['asking', 'stuck', 'typed', 'lost', 'cut', 'working', 'sent', 'held'];
const MOOD = { sent: 'working', working: 'working', typed: 'asking', stuck: 'asking', asking: 'asking' };
const FEELS = { done: 'glad', lost: 'worried', cut: 'worried' };
const ASK = 'Ask about this app';
const IDEAS = ['A tide clock', 'This project\'s latest commits', 'A focus timer'];

export class Change {
  /**
   * app: decides what the face wears.
   * agents(): who it can go to, the likeliest first: { agent, name }, with an id if it is one in the project, and
   * otherwise own, for the app's thread: live if that runs with this agent, barred if it is busy with another.
   * send(to, text), recall(), aim(id or null) to point one out, visit(id), nameOf(agent), bring() for the thread to come
   * to this tile, leave() when the box closes, closed() when the tile does, heard(news) for the tile itself.
   */
  constructor(el, app, calls) {
    Object.assign(this, { calls, draft: '', letter: null, letters: { own: null, tile: null } });
    this.face = new Face(20, wearOf(app.id));
    this.button = h('button', { className: 'ask', ariaLabel: ASK, title: ASK }, this.face.el);
    this.button.onclick = () => this.press();
    this.says = h('p');
    this.says.setAttribute('role', 'status');
    this.slot = h('div', { className: 'talk' });
    this.text = h('textarea', { rows: 2, ariaLabel: 'What do you need?', placeholder: app.blank ? 'A clock, a chart, a game…' : 'What do you need?' });
    this.text.oninput = () => this.ready();
    this.text.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!e.repeat) this.send(); } };
    this.go = h('button', { className: 'go', ariaLabel: 'Send' }, icon(ICON.send));
    this.go.onclick = () => this.send();
    this.who = h('div', { className: 'to' });
    // Out of sight rather than gone, so that the screen of a thread keeps its size.
    this.box = h('div', { className: 'box away' }, this.slot, this.text, this.who);
    this.box.onkeydown = (e) => { if (e.key === 'Escape' && !this.fresh && !this.slot.contains(e.target)) { e.preventDefault(); e.stopPropagation(); this.close(); this.calls.leave(); } };
    this.el = h('div', { className: 'change' }, this.box, this.says, this.button, ...(app.blank ? this.opening() : []));
    el.append(this.el);
  }

  get shown() { return !this.box.classList.contains('away'); }

  /** What a new app shows besides the box, while Ion stands in the middle of its tile. */
  opening() {
    const idea = (textContent) => {
      const b = h('button', { textContent });
      b.onclick = () => { this.text.value = textContent; this.ready(); this.focus(); };
      return b;
    };
    return [h('h2', { textContent: 'What shall we make?' }), h('div', { className: 'ideas' }, ...IDEAS.map(idea))];
  }

  /** A new app is still to be thought of. said: what was asked before, if that came to nothing. */
  begin(said) {
    this.close();
    this.draft = said ?? this.draft;
    this.fresh = true;
    this.el.classList.add('new');
    this.open(false);
  }

  /** The app is there, so nothing is to stand before it. */
  settle() {
    const had = this.box.contains(document.activeElement);
    this.fresh = false;
    this.el.classList.remove('new');
    this.close();
    if (had) this.calls.leave();
  }

  press() {
    if (this.fresh) { this.focus(); return; }
    if (this.shown) { this.close(); this.calls.leave(); return; }
    if (['typed', 'asking'].includes(this.letter?.stage) && this.letter !== this.letters.own) { this.calls.visit(this.letter.to); return; }
    this.open();
  }

  /** grab: whether to take the keyboard, which is not Ion's to do unasked. */
  open(grab = true) {
    if (this.shown) { if (grab) this.focus(); return; }
    if (this.letters.tile?.stage === 'held') { this.calls.recall(); this.told(null); }
    if (!this.fresh && ['lost', 'cut'].includes(this.letters.own?.stage)) this.told(null, 'own');
    this.calls.bring();
    const agents = this.calls.agents();
    const name = h('span');
    const choices = agents.map((a) => {
      const b = h('button', { ariaLabel: a.name, title: a.barred ? `${a.name}, once this one has finished` : a.name, disabled: !!a.barred, className: a.own ? 'own' : '' }, icon(ICON[a.agent], 18));
      b.onclick = () => { choose(a); this.focus(); };
      return b;
    });
    const choose = (a) => {
      this.to = a;
      choices.forEach((b, i) => b.setAttribute('aria-pressed', agents[i] === a));
      name.textContent = a?.name ?? 'No agent is installed';
      this.box.classList.toggle('talking', !!a?.live);
      this.calls.aim(a?.id ?? null);
      this.ready();
    };
    this.who.replaceChildren(...choices, name, this.go);
    this.text.value = this.draft;
    this.box.classList.remove('away');
    this.el.classList.add('open');
    choose(agents[0]);
    this.button.setAttribute('aria-expanded', true);
    if (grab) this.focus();
  }

  ready() { this.draft = this.text.value; this.go.disabled = !this.to || !this.draft.trim(); }

  close() {
    this.box.classList.add('away');
    this.el.classList.remove('open');
    this.button.setAttribute('aria-expanded', false);
    this.calls.aim(null);
  }

  focus() { (this.to?.live ? this.slot.querySelector('textarea') : this.text)?.focus(); }

  send() {
    const { draft, to } = this;
    if (!to || to.live || !draft.trim()) return;
    this.fresh = false;
    this.close();
    this.calls.leave();
    this.calls.send(to, draft.trim());
  }

  /** How what was sent is doing, from courier.mjs or threads.mjs. What never arrived is still in the box. */
  told(news, from = 'tile') {
    // What was written stays until it has arrived, and only then: something new may be in the box by the time it is done.
    if (news?.stage === 'lost') this.draft = news.ask ?? this.draft; else if (['sent', 'typed'].includes(news?.stage)) this.draft = '';
    this.letters[from] = news && { ...news };
    const both = [this.letters.own, this.letters.tile];
    this.letter = PRESSING.map((s) => both.find((l) => l?.stage === s)).find(Boolean) ?? news;
    this.show(this.letter ?? {});
    if (FEELS[news?.stage]) this.face.feel(FEELS[news.stage]);
    this.calls.heard(news);
  }

  show({ stage, agent, why }) {
    const says = SAYS[stage]?.(this.calls.nameOf(agent), why) ?? '';
    this.says.textContent = says;
    this.button.title = says || ASK;
    this.el.className = `change ${stage ?? ''}${this.shown ? ' open' : ''}${this.fresh ? ' new' : ''}`;
    this.face.mood(MOOD[stage] ?? null);
  }

  dispose() { this.calls.aim(null); this.calls.closed(); this.face.end(); this.el.remove(); }
}
