// Ion's own version: beside the agents' in their panel, and as a word at the top edge while there is something to know.
import { Face } from '../brand.mjs';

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
    Object.assign(chip, { textContent: 'Moving', disabled: true });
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

  function draw() {
    const now = standing(it);
    const loading = it.phase === 'downloading';
    const placing = it.phase === 'placing';
    chip.hidden = !loading && !placing && !now.act;
    chip.className = loading ? 'loading' : armed ? 'armed' : '';
    chip.textContent = loading ? `${it.percent}%` : placing ? 'Relaunching' : armed ? warning() : now.act === 'Move' ? 'Move to Applications' : 'Relaunch to update';
    chip.title = chip.ariaLabel = armed ? `${warning()} Press again to relaunch` : `Ion: ${now.say}`;
    chip.style.setProperty('--done', (it.percent ?? 0) / 100);
    chip.disabled = loading || placing;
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
