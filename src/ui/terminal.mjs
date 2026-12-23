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
  constructor({ id, el, dir, agent, session, install, task, hue, onDir, onAgent }) {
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
    this.term.onData((data) => host.call('term:write', { id, data }));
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
