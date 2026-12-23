// Everything waiting for you, from any project: agents with a question first, then those that have finished.
// Each opens where it is, showing that agent's own screen, so it can be answered without leaving this project.
import { ICON, icon } from '../look.mjs';
import { createPeek } from './peek.mjs';

const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const ago = (t) => { const m = Math.floor((Date.now() - t) / 60_000); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`; };

export function createInbox(el, button, { waiting, body, go, read, quiet, onQuiet, onClose }) {
  const badge = h('b', { className: 'count' });
  button.append(badge);
  let hushed = quiet;
  let resting = false; // one was just answered: no other is chosen until the user does so
  let pressed = 0; // when a key was last pressed
  let opened = null; // the one being answered: { id, state, peek }

  /** Leaves the one being answered. One that had finished has now been read. */
  function fold() {
    if (!opened) return;
    const { id, state, peek } = opened;
    opened = null;
    peek.end();
    if (state === 'done') read(id);
  }

  function unfold(t) {
    const same = opened?.id === t.id;
    fold();
    const it = !same && body(t.id);
    resting = false;
    if (it) opened = { id: t.id, state: t.state, peek: createPeek(it, { label: `${t.project}, type to answer`, onBack: () => { fold(); draw(); el.querySelector(`[data-tile="${t.id}"]`)?.focus(); } }) };
    draw();
    opened?.peek.show();
  }

  function item(t) {
    const b = h('button', { className: `letter ${t.state}` }, icon(ICON[t.agent] ?? ICON.shell, 20),
      h('span', { className: 'from' }, icon(ICON.folder, 12), t.project), h('time', { textContent: ago(t.since) }),
      h('span', { className: 'says', textContent: t.note || (t.state === 'asking' ? 'Needs an answer' : 'Finished') }));
    b.style.setProperty('--h', t.hue);
    b.dataset.tile = t.id;
    b.setAttribute('aria-expanded', opened?.id === t.id);
    b.onclick = () => unfold(t);
    return b;
  }

  function draw() {
    const all = waiting();
    const answered = opened && !all.some((t) => t.id === opened.id && t.state === opened.state);
    if (answered) { resting = document.activeElement === opened.peek.el; fold(); }
    const asking = all.filter((t) => t.state === 'asking').length;
    badge.textContent = all.length || '';
    button.classList.toggle('waiting-for-you', !!all.length);
    button.classList.toggle('urgent', !!asking);
    button.ariaLabel = all.length ? `Inbox, ${all.length} waiting` : 'Inbox';
    button.title = button.ariaLabel;
    if (el.open) {
      const at = document.activeElement?.dataset?.tile;
      const typing = opened && document.activeElement === opened.peek.el;
      el.classList.toggle('wide', !!opened);
      const bell = h('button', { className: `bell${hushed ? ' off' : ''}`, ariaLabel: `Notifications ${hushed ? 'off' : 'on'}` }, icon(ICON.bell, 16), h('span', { textContent: `Notifications ${hushed ? 'off' : 'on'}` }));
      bell.setAttribute('aria-pressed', !hushed);
      bell.onclick = () => { hushed = !hushed; onQuiet(hushed); draw(); el.querySelector('.bell').focus(); };
      const letters = all.map(item);
      const rows = letters.flatMap((l) => {
        if (l.dataset.tile !== opened?.id) return [l];
        const there = h('button', { className: 'there', textContent: 'Go to project' });
        there.onclick = () => { const { id } = opened; el.close(); go(id); };
        const part = h('div', { className: 'unfolded' }, l, opened.peek.el, there);
        part.style.setProperty('--h', l.style.getPropertyValue('--h'));
        return [part];
      });
      el.replaceChildren(...(rows.length ? rows : [h('p', { className: 'none', textContent: 'Nothing is waiting for you' })]), bell);
      if (typing) opened.peek.show();
      else if (resting && letters.length) { letters[0].classList.add('next'); el.focus(); }
      else (letters.find((l) => l.dataset.tile === at) ?? letters[0] ?? bell).focus();
    }
    return all;
  }

  el.tabIndex = -1;
  el.addEventListener('keydown', (e) => { if (opened && e.target === opened.peek.el) pressed = performance.now(); }, true);
  el.addEventListener('focusin', (e) => { if (e.target !== el) resting = false; });
  el.addEventListener('keydown', (e) => {
    const calm = performance.now() - pressed > 700;
    pressed = performance.now();
    // Enter goes on to the next, but not as the end of something typed for the one before.
    if (resting && e.target === el && e.key === 'Enter') { e.preventDefault(); if (calm && !e.repeat) el.querySelector('.letter')?.click(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.target === opened?.peek.el) return;
    e.preventDefault();
    const all = [...el.querySelectorAll('button')];
    all[Math.max(0, Math.min(all.length - 1, all.indexOf(document.activeElement) + step))].focus();
  });
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); }); // the backdrop
  el.addEventListener('close', () => { resting = false; fold(); onClose(); });
  setInterval(() => { if (el.open) draw(); }, 30_000);

  return {
    draw,
    get quiet() { return hushed; },
    set quiet(v) { hushed = v; },
    open() { if (el.open) { el.close(); return; } el.showModal(); draw(); },
    close() { if (el.open) el.close(); },
  };
}
