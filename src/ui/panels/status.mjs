// Ion's version, and how the coding agents are: version, whether a newer one is out, and what they are doing now.
import { ICON, icon } from '../look.mjs';
import { h, panel } from '../parts.mjs';

/** What there is to know about its version: only the one thing that matters most. */
function standing(a, checking) {
  if (a.behind) return `${a.latest} is out`;
  if (a.latest) return 'Up to date';
  return checking ? '' : 'Could not check for updates';
}

export function createStatus(el, button, { check, update, setup, tiles, ion, onClose }) {
  let all = [];
  let checking = false;
  const wasRunning = new Set(); // agents updated while some of their tiles were running

  function words(a) {
    if (a.installed === undefined) return '';
    if (!a.installed) return 'Not installed';
    if (a.updating) return 'Updating';
    if (a.failed) return a.failed;
    const mine = tiles().filter((t) => t.agent === a.id);
    const asking = mine.filter((t) => t.state === 'asking').length;
    return [
      standing(a, checking),
      a.signedOut && 'Not signed in',
      mine.length && `${mine.length} running${asking ? `, ${asking} asking` : ''}`,
      wasRunning.has(a.id) && mine.length && 'Restart running tiles to use it',
    ].filter(Boolean).join('\n');
  }

  function row(a) {
    const line = h('div', { className: `agent${a.updating ? ' busy' : ''}${a.failed ? ' failed' : ''}${a.installed === false ? ' missing' : ''}` },
      icon(ICON[a.id], 26),
      h('strong', { textContent: a.name }),
      h('span', { className: 'version', textContent: a.version ?? '' }),
      h('p', { textContent: words(a) }));
    if (a.installed === false || a.behind) {
      const does = a.installed ? 'Update' : 'Install';
      const act = h('button', { className: 'act', textContent: does, ariaLabel: `${does} ${a.name}`, disabled: !!a.updating });
      act.onclick = () => {
        if (!a.installed) { el.close(); setup(a.id); return; }
        if (tiles().some((t) => t.agent === a.id)) wasRunning.add(a.id);
        update(a.id);
      };
      line.append(act);
    }
    return line;
  }

  function draw() {
    const news = all.some((a) => a.behind);
    button.classList.toggle('news', news);
    button.title = button.ariaLabel = news ? 'Agents, an update is out' : 'Agents';
    if (!el.open) return;
    const at = document.activeElement?.ariaLabel;
    el.replaceChildren(ion.row(), ...all.map(row));
    ([...el.querySelectorAll('.act')].find((b) => b.ariaLabel === at) ?? el).focus();
  }

  async function look() {
    checking = true;
    ion.check();
    draw();
    try { all = await check(); } finally { checking = false; draw(); }
  }

  return {
    ...panel(el, look, onClose),
    look,
    missing: (id) => all.find((a) => a.id === id)?.installed === false,
    heard(found) { all = found; draw(); },
    redraw: draw,
  };
}
