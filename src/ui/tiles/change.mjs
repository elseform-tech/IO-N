// Ion's face in the corner of an app. Press it and say what should change; the agent chosen under the text gets it.
// Drawn by Ion, outside the sandbox, so an app can neither press it nor read what is written.
import { Face, wearOf } from '../brand.mjs';
import { ICON, icon } from '../look.mjs';
import { h } from '../parts.mjs';

const WHY = { busy: (n) => `Waiting for ${n} to finish`, asking: (n) => `Waiting for your answer to ${n}`, box: (n) => `Waiting for ${n}'s message box to be empty` };
const SAYS = { held: (n, why) => WHY[why]?.(n) ?? '', typed: (n) => `Press Enter in ${n} to send it`, asking: (n) => `${n} is asking you something`, lost: (n) => `${n} closed before this was sent` };
const MOOD = { sent: 'working', working: 'working', typed: 'asking', asking: 'asking' };

export class Change {
  /**
   * app: decides what the face wears.
   * agents(): who it can go to, the likeliest first: { id, agent, name, fresh }, fresh being one still to be started.
   * send(to, text), recall(), aim(id or null) to point one out, visit(id), nameOf(agent), leave() when the box closes.
   */
  constructor(el, app, calls) {
    Object.assign(this, { calls, draft: '', box: null, letter: null });
    this.face = new Face(20, wearOf(app.id));
    this.button = h('button', { className: 'ask', ariaLabel: 'Ask about this app', title: 'Ask about this app' }, this.face.el);
    this.button.onclick = () => this.press();
    this.says = h('p');
    this.says.setAttribute('role', 'status');
    this.el = h('div', { className: 'change' }, this.says, this.button);
    el.append(this.el);
  }

  /** Nothing is asked of an app that is itself waiting to be allowed. */
  hold(held) { this.el.hidden = held; if (held) this.close(); }

  press() {
    if (this.box) { this.close(); this.calls.leave(); return; }
    if (['typed', 'asking'].includes(this.letter?.stage)) { this.calls.visit(this.letter.to); return; }
    this.open();
  }

  open() {
    if (this.el.hidden) return;
    if (this.box) { this.focus(); return; }
    if (this.letter?.stage === 'held') { this.calls.recall(); this.told(null); }
    const agents = this.calls.agents();
    const text = h('textarea', { rows: 2, value: this.draft, ariaLabel: 'What do you need?', placeholder: 'What do you need?' });
    const go = h('button', { type: 'button', className: 'go', ariaLabel: 'Send' }, icon(ICON.send));
    const name = h('span');
    const choices = agents.map((a) => {
      const b = h('button', { type: 'button', ariaLabel: a.name, title: a.name }, icon(ICON[a.agent], 18));
      b.onclick = () => { choose(a); text.focus(); };
      return b;
    });
    const choose = (a) => {
      this.to = a;
      choices.forEach((b, i) => b.setAttribute('aria-pressed', agents[i] === a));
      name.textContent = a?.name ?? 'No agent is installed';
      go.title = a ? `Send to ${a.name}` : '';
      this.calls.aim(a && !a.fresh ? a.id : null);
    };
    const ready = () => { this.draft = text.value; go.disabled = !this.to || !text.value.trim(); };
    text.oninput = ready;
    go.onclick = () => this.send();
    text.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!e.repeat) this.send(); } };
    this.box = h('div', { className: 'box' }, text, h('div', { className: 'to' }, ...choices, name, go));
    this.box.onkeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.close(); this.calls.leave(); } };
    this.el.prepend(this.box);
    choose(agents[0]);
    ready();
    this.button.setAttribute('aria-expanded', true);
    this.focus();
  }

  close() {
    this.box?.remove();
    this.box = null;
    this.button.setAttribute('aria-expanded', false);
    this.calls.aim(null);
  }

  focus() { this.box?.querySelector('textarea').focus(); }

  send() {
    const { draft, to } = this;
    if (!to || !draft.trim()) return;
    this.close();
    this.calls.leave();
    this.calls.send(to, draft.trim());
  }

  /** How what was sent is doing, as courier.mjs reports it. What never arrived is still in the box. */
  told(letter) {
    this.letter = letter;
    const stage = letter?.stage;
    const says = SAYS[stage]?.(this.calls.nameOf(letter.agent), letter.why) ?? '';
    if (stage && stage !== 'held' && stage !== 'lost') this.draft = '';
    this.says.textContent = says;
    this.button.title = says || 'Ask about this app';
    this.el.className = `change ${stage ?? ''}`;
    this.face.mood(MOOD[stage] ?? null);
    if (stage === 'done') this.face.feel('glad');
    if (stage === 'lost') this.face.feel('worried');
  }

  dispose() { this.calls.aim(null); this.face.end(); this.el.remove(); }
}
