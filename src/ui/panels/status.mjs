// Ion's version, and how the coding agents are: version, whether a newer one is out, and what they are doing now.
import { ICON, icon } from '../look.mjs';

const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/** What there is to know about its version or Ion's plugin: only the one thing that matters most. */
function standing(a, checking) {
  if (a.behind) return `${a.latest} is out`;
  if (a.canAdd) return 'Type @Ion to ask for an app';
  if (a.latest) return 'Up to date';
  return checking ? '' : 'Could not check for updates';
}

export function createStatus(el, button, { check, update, add, setup, tiles, ion, onClose }) {
  let all = [];
  let checking = false;
  const wasRunning = new Set(); // agents updated while some of their tiles were running

  function words(a) {
    if (a.installed === undefined) return '';
    if (!a.installed) return 'Not installed';
    if (a.updating) return 'Updating';
    if (a.failed) return a.failed;
    if (a.adding) return 'Installing Ion plugin';
    if (a.notAdded) return a.notAdded;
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
    const line = h('div', { className: `agent${a.updating || a.adding ? ' busy' : ''}${a.failed || a.notAdded ? ' failed' : ''}${a.installed === false ? ' missing' : ''}` },
      icon(ICON[a.id], 26),
      h('strong', { textContent: a.name }),
      h('span', { className: 'version', textContent: a.version ?? '' }),
      h('p', { textContent: words(a) }));
    if (a.installed === false || a.behind || a.canAdd) {
      const does = !a.installed ? 'Install' : a.behind ? 'Update' : 'Install Ion plugin';
      const act = h('button', { className: 'act', textContent: does, ariaLabel: does === 'Install Ion plugin' ? `Install Ion plugin in ${a.name}` : `${does} ${a.name}`, disabled: !!(a.updating || a.adding) });
      act.onclick = () => {
        if (!a.installed) { el.close(); setup(a.id); return; }
        if (tiles().some((t) => t.agent === a.id)) wasRunning.add(a.id);
        if (a.behind) update(a.id); else add(a.id);
      };
      line.append(act);
    }
    return line;
  }

  /** Whether to point out that Ion's plugin can be installed: only to who uses the agent here, and once for each version of it. */
  const isNew = (a) => tiles().some((t) => t.agent === a.id) && localStorage.getItem(`offered:${a.id}`) !== a.plugin;

  function draw() {
    const offers = all.filter((a) => a.canAdd && !a.adding);
    if (el.open) for (const a of offers) localStorage.setItem(`offered:${a.id}`, a.plugin);
    const offer = offers.find(isNew);
    const news = all.some((a) => a.behind) ? 'an update is out' : offer && `the Ion plugin can be installed in ${offer.name}`;
    button.classList.toggle('news', !!news);
    button.title = button.ariaLabel = news ? `Agents, ${news}` : 'Agents';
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

  el.addEventListener('click', (e) => { if (e.target === el) el.close(); }); // the backdrop
  el.addEventListener('close', onClose);

  return {
    look,
    missing: (id) => all.find((a) => a.id === id)?.installed === false,
    open() { if (el.open) { el.close(); return; } el.showModal(); look(); },
    close() { if (el.open) el.close(); },
    heard(found) { all = found; draw(); },
    redraw: draw,
  };
}
