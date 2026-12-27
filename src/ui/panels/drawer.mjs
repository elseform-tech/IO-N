// Every app under one icon, each with its name. Type to narrow it down.
import { arm } from '../arm.mjs';
import { dissolve } from '../tiles/forming.mjs';
import { ICON, glyphOf, hueOf, icon } from '../look.mjs';
import { closes } from '../parts.mjs';

export function createDrawer(el, { ask, make, list, open, versions, revert, remove, onArm, onClose }) {
  let typed = '';
  let looking = null; // the app whose earlier versions are on show
  let late = false; // something changed while a deletion was being confirmed

  function item(a) {
    const box = document.createElement('div');
    box.className = `app${a.shown ? ' shown' : ''}`;
    box.style.setProperty('--h', hueOf(a.dir));
    const face = Object.assign(document.createElement('button'), { className: 'face-of', ariaLabel: a.title });
    const name = Object.assign(document.createElement('span'), { textContent: a.title });
    const glyph = icon(glyphOf(a), 30);
    face.append(glyph, name);
    // One about a single project says which: opening it goes there.
    if (a.only) face.append(Object.assign(document.createElement('small'), { textContent: a.home.split('/').at(-1) || a.home }));
    const x = Object.assign(document.createElement('button'), { className: 'x', ariaLabel: `Delete ${a.title} for good` });
    x.append(icon(ICON.trash, 14));
    const calm = arm(x, box, () => { dissolve(glyph); box.classList.add('going'); remove(a.id); }, (armed) => {
      name.textContent = armed ? 'Delete for good?' : a.title;
      x.ariaLabel = armed ? `Yes, delete ${a.title} for good` : `Delete ${a.title} for good`;
      onArm(armed);
      if (!armed && late) setTimeout(refresh);
    });
    face.onclick = () => { if (box.classList.contains('armed')) { calm(); return; } el.close(); open(a.id); };
    box.append(face, x);
    if (a.past) {
      const back = Object.assign(document.createElement('button'), { className: 'x back', ariaLabel: `Earlier versions of ${a.title}` });
      back.append(icon(ICON.past, 14));
      back.onclick = () => look(a.id);
      box.append(back);
    }
    return box;
  }

  const when = (at) => {
    const d = new Date(at);
    const day = d.toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'short' };
    return d.toLocaleString([], { ...day, hour: '2-digit', minute: '2-digit' });
  };

  /** The earlier versions of one app. Pressing one goes back to it; the present one then joins the list. */
  async function look(id) {
    looking = id;
    const all = await versions(id);
    const a = list().find((x) => x.id === id);
    if (looking !== id || !el.open) return;
    if (!a) { looking = null; draw(); return; }
    const head = Object.assign(document.createElement('button'), { className: 'version now', ariaLabel: 'Back to all apps' });
    head.append(icon(glyphOf(a), 22), Object.assign(document.createElement('span'), { textContent: a.title }), icon(ICON.close, 14));
    head.onclick = () => { looking = null; draw(); [...el.querySelectorAll('.face-of')].find((f) => f.ariaLabel === a.title)?.focus(); };
    el.replaceChildren(head, ...all.map((v) => {
      const b = Object.assign(document.createElement('button'), { className: 'version', ariaLabel: `Go back to ${v.title} from ${when(v.at)}` });
      b.append(icon(glyphOf({ ...v, id }), 22), Object.assign(document.createElement('span'), { textContent: v.title }), Object.assign(document.createElement('time'), { textContent: when(v.at) }));
      b.onclick = async () => { b.disabled = true; await revert(id, v.n); if (looking === id) look(id); };
      return b;
    }));
    (el.querySelector('.version:not(.now)') ?? head).focus();
  }

  /** Not between the two presses that delete an app, or the first would be forgotten. */
  function refresh() {
    if (!el.open) return;
    if (looking) { look(looking); return; }
    late = !!el.querySelector('.app.armed');
    if (late) return;
    const at = [...el.querySelectorAll('.face-of')].indexOf(document.activeElement?.closest('.app')?.querySelector('.face-of'));
    draw();
    const left = [...el.querySelectorAll('.face-of')];
    left[Math.min(Math.max(0, at), left.length - 1)]?.focus();
  }

  function draw() {
    const all = list().sort((a, b) => a.title.localeCompare(b.title));
    const some = all.filter((a) => a.title.toLowerCase().includes(typed.toLowerCase()));
    const grid = Object.assign(document.createElement('div'), { className: 'grid' });
    if (!typed) {
      const plus = Object.assign(document.createElement('button'), { className: 'make', ariaLabel: 'New app', title: 'New app' });
      plus.append(icon(ICON.plus, 30), Object.assign(document.createElement('span'), { textContent: 'New app' }));
      plus.onclick = () => { el.close(); make(); };
      grid.append(plus);
    }
    grid.append(...some.map(item));
    const line = Object.assign(document.createElement('p'), { className: 'typed', textContent: typed });
    const none = Object.assign(document.createElement('p'), { className: 'none', textContent: `or type ${ask()} a clock to an agent` });
    el.replaceChildren(...(typed ? [line] : []), grid, ...(all.length ? [] : [none]));
  }

  /** The keys among an app's earlier versions. */
  function browse(e) {
    const rows = [...el.querySelectorAll('.version')];
    const to = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (to) rows[Math.max(0, Math.min(rows.length - 1, rows.indexOf(document.activeElement) + to))]?.focus();
    else if (e.key === 'Backspace') rows[0]?.click();
    else return;
    e.preventDefault();
  }

  el.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (looking) { browse(e); return; }
    const faces = [...el.querySelectorAll('.make, .face-of')];
    const at = faces.indexOf(document.activeElement);
    const across = getComputedStyle(el.querySelector('.grid') ?? el).gridTemplateColumns.split(' ').length;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[e.key];
    if (step) faces[Math.max(0, Math.min(faces.length - 1, at + step))]?.focus();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !typed && faces[at]?.matches('.face-of')) faces[at].nextSibling.click();
    else if (e.key === 'Backspace') { typed = typed.slice(0, -1); draw(); el.querySelector('.face-of')?.focus(); }
    else if (e.key.length === 1 && (e.key !== ' ' || typed)) { typed += e.key; draw(); (el.querySelector('.face-of') ?? el).focus(); }
    else return;
    e.preventDefault();
  });
  closes(el, () => { onArm(false); onClose(); });

  return {
    open() { if (el.open) { el.close(); return; } typed = ''; looking = null; draw(); el.showModal(); el.querySelector('.face-of')?.focus(); },
    refresh,
    close() { if (el.open) el.close(); },
  };
}
