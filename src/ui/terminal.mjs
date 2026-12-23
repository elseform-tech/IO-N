import { Terminal } from './vendor/xterm.mjs';
import { FitAddon } from './vendor/fit.mjs';
import { WebglAddon } from './vendor/webgl.mjs';
import { WebLinksAddon } from './vendor/links.mjs';
import { terminalTheme } from './look.mjs';

const { host } = window;
let fontSize = Number(localStorage.getItem('size')) || 13;
const open = new Set();

export function scaleText(step) {
  fontSize = step ? Math.min(24, Math.max(9, fontSize + step)) : 13;
  localStorage.setItem('size', fontSize);
  for (const t of open) { t.term.options.fontSize = fontSize; t.fitSoon(); }
}

/** A shell in a tile. onDir runs when the shell changes folder. */
export class TermTile {
  constructor({ id, el, dir, agent, session, install, task, hue, onDir, onAgent, slash }) {
    this.id = id;
    this.el = el;
    const openLink = (_e, url) => host.call('link', { url });
    this.term = new Terminal({
      fontFamily: '"Commit Mono", monospace', fontSize, lineHeight: 1.22, theme: terminalTheme(hue), cursorStyle: 'bar', cursorWidth: 2,
      cursorInactiveStyle: 'none', scrollback: 10_000, macOptionIsMeta: true, allowProposedApi: true, linkHandler: { activate: openLink },
    });
    this.fit = new FitAddon();
    this.term.loadAddon(this.fit);
    this.term.loadAddon(new WebLinksAddon(openLink));
    this.term.open(el);
    this.wake();
    // Only Ion's part of the shell holds this key, so text printed by a program cannot pose as the shell.
    const key = crypto.randomUUID();
    const trusted = (said) => (said.startsWith(`${key};`) ? said.slice(key.length + 1) : null);
    this.term.parser.registerOscHandler(7, (said) => { const path = trusted(said); if (path?.startsWith('/')) onDir(path); return true; });
    this.term.parser.registerOscHandler(7777, (said) => { const name = trusted(said); if (name !== null) onAgent?.(name || null); return true; });
    const send = (data) => host.call('term:write', { id, data });
    let held = null; // what is typed while /ion is on its way, which must come after it
    const typed = (data) => {
      if (held) { held.push(data); return; }
      const lines = data === '\r' && slash?.() === 'space' ? this.asksIon() : 0;
      if (!lines) { send(data); return; }
      // Up to the start of the message, a space, then Enter by itself: arriving together they would pass for a paste.
      held = [];
      send('\x01'.repeat(lines));
      setTimeout(send, 40, ' ');
      setTimeout(() => { send(data); const after = held; held = null; after.forEach(typed); }, 200);
    };
    this.term.onData(typed);
    if (slash) this.hint(() => slash() === 'space', send);
    this.start = { id, dir, agent, session, install, task, key };
    this.observer = new ResizeObserver(() => this.fitSoon());
    this.observer.observe(el);
    el.addEventListener('dragover', (e) => e.preventDefault());
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      const paths = [...e.dataTransfer.files].map((f) => `'${host.pathOf(f).replaceAll("'", "'\\''")}'`);
      if (paths.length) this.term.paste(`${paths.join(' ')} `);
    });
    open.add(this);
  }

  /** The browser keeps only so many GPU contexts, so one lost while out of sight is made again on return. */
  wake() {
    if (this.gl) return;
    try {
      this.gl = new WebglAddon();
      this.gl.onContextLoss(() => { this.gl?.dispose(); this.gl = null; });
      this.term.loadAddon(this.gl);
    } catch { this.gl = null; /* the DOM renderer still works */ }
  }

  // Tiles glide to their size; wait for them to land so the shell only redraws once.
  fitSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (!this.el.clientWidth || !this.el.clientHeight) return;
      this.fit.fit();
      const screen = this.el.querySelector('.xterm-screen');
      this.cell = { w: screen.clientWidth / this.term.cols, h: screen.clientHeight / this.term.rows };
      const size = { cols: this.term.cols, rows: this.term.rows };
      if (this.start) {
        host.call('term:start', { ...this.start, ...size });
        this.start = null;
      } else host.call('term:resize', { id: this.id, ...size });
    }, 90);
  }

  /** Whether the message being written starts with /ion: 0 if not, else how many lines it has so far. */
  asksIon() {
    const b = this.term.buffer.active;
    for (let up = 0; up < 30; up += 1) {
      const line = b.getLine(b.baseY + b.cursorY - up)?.translateToString(true) ?? '';
      if (/^\s*[›❯>] /.test(line)) return /^\s*[›❯>] \/ion(\s|$)/.test(line) ? up + 1 : 0;
    }
    return 0;
  }

  /** Some agents cannot list /ion among their commands, so Ion shows it as it is typed. Pressing it writes the rest. */
  hint(wanted, send) {
    const el = Object.assign(document.createElement('button'), { className: 'ion-hint', hidden: true, tabIndex: -1 });
    el.append(Object.assign(document.createElement('b'), { textContent: '/ion' }), Object.assign(document.createElement('span'), { textContent: 'make an Ion app: say what it should show' }));
    el.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    el.onclick = () => { send('/ion '.slice(this.begun().length)); this.focus(); };
    this.el.append(el);
    const look = () => {
      const begun = wanted() ? this.begun() : '';
      el.hidden = !begun;
      if (!begun || !this.cell) return;
      const b = this.term.buffer.active;
      // Under the message box, clear of the agent's own list above it.
      const row = Math.min(this.term.rows - 1, b.cursorY + 2);
      const screen = this.el.querySelector('.xterm-screen').getBoundingClientRect();
      const box = this.el.getBoundingClientRect();
      Object.assign(el.style, { top: `${screen.top - box.top + row * this.cell.h}px`, left: `${screen.left - box.left}px`, height: `${this.cell.h}px`, fontSize: `${fontSize}px`, paddingLeft: `${2 * this.cell.w}px` });
    };
    this.term.onWriteParsed(look);
    this.term.onResize(look);
  }

  /** The part of /ion written so far, when that is the whole message. */
  begun() {
    const b = this.term.buffer.active;
    const line = b.getLine(b.baseY + b.cursorY)?.translateToString(true) ?? '';
    return line.match(/^\s*[›❯>] (\/(?:i(?:on?)?)?)\s*$/)?.[1] ?? '';
  }

  tint(hue) { this.term.options.theme = terminalTheme(hue); }
  size() { return fontSize; }
  write(data) { this.term.write(data); }
  focus() { this.term.focus(); }
  dispose() {
    open.delete(this);
    clearTimeout(this.timer);
    this.observer.disconnect();
    this.term.dispose();
    host.call('term:close', { id: this.id });
  }
}
