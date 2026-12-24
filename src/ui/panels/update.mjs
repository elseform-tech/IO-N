// Ion's own version: beside the agents' in their panel, and as an icon at the top edge while there is something to do.
import { Face } from '../brand.mjs';
import { ICON, icon } from '../look.mjs';

const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const PLACE = 'Move Ion to Applications to get updates';

/** What there is to say, and what its button does. */
function standing({ why, phase, next, percent, failed }) {
  if (why === 'source') return { say: 'Updates come with the released app' };
  if (why === 'place') return { say: PLACE, act: 'Move', call: 'ion:move' };
  if (phase === 'downloading') return { say: `Downloading ${next}, ${percent}%` };
  if (phase === 'placing') return { say: `Installing ${next}` };
  if (phase === 'ready') return { say: next ? `${next} is ready` : 'An update is ready', act: 'Relaunch', call: 'ion:relaunch' };
  if (phase === 'failed') return { say: failed, bad: true };
  return { say: phase === 'current' ? 'Up to date' : 'Looking for updates' };
}

/** busy: how many agents are at work or waiting for an answer. Relaunching would interrupt them, so it is then asked twice. */
export function createUpdate(chip, { call, busy, onChange }) {
  let it = { phase: 'idle' };
  let armed;
  const face = new Face(26).el;
  const calm = () => { clearTimeout(armed); armed = null; draw(); };
  /** Copying Ion takes seconds in which its window cannot change, so what is going on has to be there first. */
  function move(does) {
    Object.assign(chip, { className: 'busy', title: 'Moving Ion', ariaLabel: 'Moving Ion', disabled: true });
    setTimeout(async () => { try { await call(does); } finally { draw(); } }, 60);
  }
  function press({ call: does }) {
    if (does === 'ion:move') { move(does); return; }
    const n = busy();
    if (armed || !n) { calm(); call(does); return; }
    armed = setTimeout(calm, 5000);
    draw();
  }
  const warning = () => `Interrupt ${busy() === 1 ? 'an agent' : `${busy()} agents`}?`;

  /** What stands at the top edge: how much is here, an icon like the others, or a question. Null for nothing. */
  function shows(now) {
    if (it.phase === 'downloading') return 'loading';
    if (it.phase === 'placing') return 'busy';
    return armed ? 'armed' : now.act ? 'ready' : null;
  }
  function draw() {
    const now = standing(it);
    const as = shows(now);
    chip.hidden = !as;
    chip.className = as ?? '';
    chip.replaceChildren(as === 'loading' ? `${it.percent}%` : as === 'armed' ? warning() : icon(ICON.relaunch));
    chip.title = chip.ariaLabel = as === 'armed' ? `${warning()} Press again to relaunch` : now.act === 'Relaunch' ? `Relaunch to update, Ion ${now.say}` : `Ion: ${now.say}`;
    chip.style.setProperty('--done', (it.percent ?? 0) / 100);
    chip.disabled = as === 'loading' || as === 'busy';
    chip.onclick = () => press(now);
    onChange();
  }

  return {
    heard(state) { it = state; draw(); },
    get version() { return it.version; },
    /** Its line in the panel. */
    row() {
      const { say, act, bad } = standing(it);
      const line = h('div', { className: `agent ion${it.phase === 'downloading' ? ' busy' : ''}${bad ? ' failed' : ''}` },
        face, h('strong', { textContent: 'Ion' }), h('span', { className: 'version', textContent: it.version ?? '' }),
        h('p', { textContent: armed ? warning() : say }));
      if (act) line.append(h('button', { className: 'act', textContent: act, ariaLabel: act === 'Move' ? PLACE : 'Relaunch Ion to update', onclick: () => press(standing(it)) }));
      return line;
    },
  };
}
