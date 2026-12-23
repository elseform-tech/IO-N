// Everything waiting for you, from any project: agents with a question first, then those that have finished.
import { ICON, icon } from './look.mjs';

const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const ago = (t) => { const m = Math.floor((Date.now() - t) / 60_000); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} d`; };

export function createInbox(el, button, { waiting, go, quiet, onQuiet, onClose }) {
  const badge = h('b', { className: 'count' });
  button.append(badge);
  let hushed = quiet;

  function item(t) {
    const b = h('button', { className: `letter ${t.state}` }, icon(ICON[t.agent] ?? ICON.shell, 20),
      h('span', { className: 'from' }, icon(ICON.folder, 12), t.project), h('time', { textContent: ago(t.since) }),
      h('span', { className: 'says', textContent: t.note || (t.state === 'asking' ? 'Needs an answer' : 'Finished') }));
    b.style.setProperty('--h', t.hue);
    b.dataset.tile = t.id;
    b.onclick = () => { el.close(); go(t.id); };
    return b;
  }

  function draw() {
    const all = waiting();
    const asking = all.filter((t) => t.state === 'asking').length;
    badge.textContent = all.length || '';
    button.classList.toggle('waiting-for-you', !!all.length);
    button.classList.toggle('urgent', !!asking);
    button.ariaLabel = all.length ? `Inbox, ${all.length} waiting` : 'Inbox';
    button.title = button.ariaLabel;
    if (el.open) {
      const at = document.activeElement?.dataset?.tile;
      const bell = h('button', { className: `bell${hushed ? ' off' : ''}`, ariaLabel: `Notifications ${hushed ? 'off' : 'on'}` }, icon(ICON.bell, 16), h('span', { textContent: `Notifications ${hushed ? 'off' : 'on'}` }));
      bell.setAttribute('aria-pressed', !hushed);
      bell.onclick = () => { hushed = !hushed; onQuiet(hushed); draw(); el.querySelector('.bell').focus(); };
      const letters = all.map(item);
      el.replaceChildren(...(letters.length ? letters : [h('p', { className: 'none', textContent: 'Nothing is waiting for you' })]), bell);
      (letters.find((l) => l.dataset.tile === at) ?? letters[0] ?? bell).focus();
    }
    return all;
  }

  el.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...el.querySelectorAll('button')];
    all[Math.max(0, Math.min(all.length - 1, all.indexOf(document.activeElement) + step))].focus();
  });
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); }); // the backdrop
  el.addEventListener('close', onClose);
  setInterval(() => { if (el.open) draw(); }, 30_000);

  return {
    draw,
    get quiet() { return hushed; },
    set quiet(v) { hushed = v; },
    open() { if (el.open) { el.close(); return; } el.showModal(); draw(); },
    close() { if (el.open) el.close(); },
  };
}
