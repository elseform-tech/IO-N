// Every app under one icon, each with its name. Type to narrow it down.
import { arm } from './arm.mjs';
import { dissolve } from './forming.mjs';
import { ICON, glyphOf, hueOf, icon } from './look.mjs';

export function createDrawer(el, { ask, list, open, remove, onArm, onClose }) {
  let typed = '';
  let late = false; // something changed while a deletion was being confirmed

  function item(a) {
    const box = document.createElement('div');
    box.className = `app${a.shown ? ' shown' : ''}`;
    box.style.setProperty('--h', hueOf(a.dir));
    const face = Object.assign(document.createElement('button'), { className: 'face-of', ariaLabel: a.title });
    const name = Object.assign(document.createElement('span'), { textContent: a.title });
    const glyph = icon(glyphOf(a), 30);
    face.append(glyph, name);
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
    return box;
  }

  /** Not between the two presses that delete an app, or the first would be forgotten. */
  function refresh() {
    if (!el.open) return;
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
    grid.append(...some.map(item));
    const line = Object.assign(document.createElement('p'), { className: 'typed', textContent: typed });
    const none = Object.assign(document.createElement('p'), { className: 'none', textContent: `${ask()} a clock` });
    el.replaceChildren(...(typed ? [line] : []), all.length ? grid : none);
  }

  el.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const faces = [...el.querySelectorAll('.face-of')];
    const at = faces.indexOf(document.activeElement);
    const across = getComputedStyle(el.querySelector('.grid') ?? el).gridTemplateColumns.split(' ').length;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[e.key];
    if (step) faces[Math.max(0, Math.min(faces.length - 1, at + step))]?.focus();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && !typed && at >= 0) faces[at].nextSibling.click();
    else if (e.key === 'Backspace') { typed = typed.slice(0, -1); draw(); el.querySelector('.face-of')?.focus(); }
    else if (e.key.length === 1 && (e.key !== ' ' || typed)) { typed += e.key; draw(); (el.querySelector('.face-of') ?? el).focus(); }
    else return;
    e.preventDefault();
  });
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); }); // the backdrop
  el.addEventListener('close', () => { onArm(false); onClose(); });

  return {
    open() { if (el.open) { el.close(); return; } typed = ''; draw(); el.showModal(); },
    refresh,
    close() { if (el.open) el.close(); },
  };
}
