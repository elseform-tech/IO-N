// Ion's face in the corner of an app. Press it and say what you need: the app's own thread gets it, with the
// agent chosen under the text. While that thread runs, its screen is here, to follow it, answer it and write on.
// Drawn by Ion, outside the sandbox, so an app can neither press it nor read what is written.
import { Face, wearOf } from '../brand.mjs';
import { ICON, icon } from '../look.mjs';
import { h } from '../parts.mjs';

const SAYS = {
  stuck: (n) => `${n} needs you before it can start`,
  asking: (n) => `${n} is asking you something`,
  cut: (n) => `${n} stopped before it had finished`,
  lost: (n, why) => (why ? `${n} could not start: ${why}` : `${n} closed before this was sent`),
};
const MOOD = { sent: 'working', working: 'working', stuck: 'asking', asking: 'asking' };
const FEELS = { done: 'glad', lost: 'worried', cut: 'worried' };
const ASK = 'Change, fix or ask about this app';
const BROKEN = 'Press Ion to fix this';
const FIX = 'Fix what is wrong with this app';
const IDEAS = ['A tide clock', 'This project\'s latest commits', 'A focus timer'];

export class Change {
  /**
   * app: decides what the face wears.
   * agents(): who the app's thread can be with, the likeliest first: { agent, name }, live if it runs with this one,
   * barred if it is busy with another, waking while its conversation is opened again. send(agent, text), nameOf(agent),
   * bring(again) for the thread to come to this tile, again: with the conversation there was, if it has ended,
   * leave() when the box closes, closed() when the tile does, heard(news) for the tile itself.
   */
  constructor(el, app, calls) {
    Object.assign(this, { calls, draft: '', stage: null });
    this.face = new Face(22, wearOf(app.id));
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
    this.open();
  }

  /** grab: whether to take the keyboard, which is not Ion's to do unasked. */
  open(grab = true) {
    if (this.shown) { if (grab) this.focus(); return; }
    if (!this.fresh && ['lost', 'cut'].includes(this.stage)) this.told(null);
    // What is still to be sent is shown first; sending it goes on with the same conversation.
    this.calls.bring(grab && !this.fresh && !this.bad && !this.draft);
    const agents = this.calls.agents();
    const name = this.name = h('span');
    this.agents = agents;
    const choices = agents.map((a) => {
      const b = h('button', { ariaLabel: a.name, title: a.barred ? `${a.name}, once this one has finished` : a.name, disabled: !!a.barred }, icon(ICON[a.agent], 18));
      b.onclick = () => { choose(a); this.focus(); };
      return b;
    });
    const choose = (a) => {
      this.to = a;
      choices.forEach((b, i) => b.setAttribute('aria-pressed', agents[i] === a));
      name.textContent = a?.waking ? `${a.name}, picking up where you left off` : a?.name ?? 'No agent is installed';
      this.box.classList.toggle('talking', !!a?.live);
      this.ready();
    };
    this.who.replaceChildren(...choices, name, this.go);
    if (this.bad && !this.draft) this.draft = FIX;
    this.text.value = this.draft;
    if (this.draft === FIX) this.text.select(); // writing something else replaces it
    this.box.classList.remove('away');
    this.el.classList.add('open');
    choose(agents[0]);
    this.button.setAttribute('aria-expanded', true);
    if (grab) this.focus();
  }

  /** The conversation there was is on its screen again. */
  woken() {
    for (const a of this.agents ?? []) a.waking = false;
    if (this.to) this.name.textContent = this.to.name;
  }

  /** It could not be opened again, so there is the box to write in instead. held: whether the keyboard was here. */
  unwoken(why, held) {
    if (!this.shown) return;
    this.close();
    this.open(false);
    this.name.textContent = this.name.title = `The conversation could not be opened${why ? `: ${why}` : ''}`;
    if (held) this.focus();
  }

  ready() { this.draft = this.text.value; this.go.disabled = !this.to || !this.draft.trim(); }

  close() {
    this.box.classList.add('away');
    this.el.classList.remove('open');
    this.button.setAttribute('aria-expanded', false);
  }

  focus() { (this.to?.live ? this.slot.querySelector('textarea') : this.text)?.focus(); }

  send() {
    const { draft, to } = this;
    if (!to || to.live || !draft.trim()) return;
    this.fresh = false;
    this.close();
    this.calls.send(to.agent, draft.trim());
    this.calls.leave();
  }

  /** How what was sent is doing, from threads.mjs. What never arrived is still in the box. */
  told(news) {
    // What was written stays until it has arrived. Something new may be in the box by the time it is done.
    if (news?.stage === 'lost') this.draft = news.ask ?? this.draft; else if (news?.stage === 'sent' && news.ask === this.draft.trim()) this.draft = '';
    this.stage = news?.stage;
    this.news = news;
    this.show();
    if (FEELS[news?.stage]) this.face.feel(FEELS[news.stage]);
    this.calls.heard(news);
  }

  /** The app itself broke, or no longer is. */
  broken(bad) {
    if (!bad && this.draft === FIX && !this.shown) this.draft = '';
    this.bad = bad;
    this.show();
  }

  show() {
    const { stage, agent, why } = this.news ?? {};
    const bad = this.bad && !MOOD[stage];
    const says = SAYS[stage]?.(this.calls.nameOf(agent), why) ?? (bad ? BROKEN : '');
    this.says.textContent = says;
    this.button.title = says || ASK;
    this.el.className = `change ${stage ?? ''}${this.shown ? ' open' : ''}${this.fresh ? ' new' : ''}`;
    this.face.mood(MOOD[stage] ?? (bad ? 'hurt' : null));
  }

  dispose() { this.calls.closed(); this.face.end(); this.el.remove(); }
}
