import { Terminal } from '../vendor/xterm.mjs';
import { FitAddon } from '../vendor/fit.mjs';
import { WebglAddon } from '../vendor/webgl.mjs';
import { WebLinksAddon } from '../vendor/links.mjs';
import { terminalTheme } from '../look.mjs';

const { host } = window;
let fontSize = Number(localStorage.getItem('size')) || 13;
const open = new Set();
const SPECKS = /[\u2800-\u28ff]/g;

export function scaleText(step) {
  fontSize = step ? Math.min(24, Math.max(9, fontSize + step)) : 13;
  localStorage.setItem('size', fontSize);
  for (const t of open) { t.term.options.fontSize = fontSize; t.fitSoon(); }
}

/** A shell in a tile. onDir runs when the shell changes folder. running: the agent in it now, if any, as the catalog has it. */
export class TermTile {
  constructor({ id, el, dir, agent, session, install, task, thread, ask, hue, onDir, onAgent, running }) {
    this.id = id;
    this.running = running;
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
    // Agents ask whether the terminal tells more keys apart. Without an answer Claude's hints name other keys than Ctrl+Enter.
    this.term.parser.registerCsiHandler({ prefix: '?', final: 'u' }, () => { if (running?.()) send('\x1b[?0u'); return true; });
    const typed = (data) => {
      if (this.held) { this.held.push(data); return; }
      const lines = data === '\r' && running?.()?.slash === 'space' ? this.asksIon() : 0;
      if (!lines) { send(data); return; }
      // Up to the start of the message, a space, then Enter by itself: arriving together they would pass for a paste.
      this.held = [];
      send('\x01'.repeat(lines));
      setTimeout(send, 40, ' ');
      this.later(data);
    };
    // What is typed while Ion's own part is on its way is held, as it must come after it.
    this.later = (last, still = () => true) => setTimeout(() => { if (still()) send(last); const after = this.held; this.held = null; after.forEach(typed); }, 200);
    this.term.onData(typed);
    this.term.attachCustomKeyEventHandler((e) => {
      const data = e.key === 'Enter' && !e.isComposing ? this.enter(e) : '\r';
      if (data === '\r') return true;
      if (e.type === 'keydown') { e.preventDefault(); this.term.input(data, true); }
      return false;
    });
    this.start = { id, dir, agent, session, install, task, thread, ask, key };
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

  /** What Enter sends. xterm.js leaves out Shift and Ctrl, which agents tell apart: a new line, or send now. A shell does not know these. */
  enter({ shiftKey, ctrlKey, altKey, metaKey }) {
    const agent = this.running?.();
    if (!agent || altKey || metaKey) return '\r';
    if (ctrlKey) return agent.ctrlEnter ? '\x1b[13;5u' : '\r';
    return shiftKey ? '\x1b[13;2u' : '\r';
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

  /**
   * Whether the agent's message box is on screen and empty: the cursor right after its mark, then at most a dim hint.
   * Codex lets specks of braille drift over its empty box, which count as nothing. */
  clear() {
    const b = this.term.buffer.active;
    const line = b.getLine(b.baseY + b.cursorY);
    const mark = /^\s*[›❯>](\s|$)/.exec(line?.translateToString(true).replace(SPECKS, ' ') ?? '');
    if (this.held || !mark || b.cursorX !== mark[0].trimEnd().length + 1) return false;
    for (let x = b.cursorX; x < this.term.cols; x += 1) {
      const c = line.getCell(x);
      if (c?.getChars().replace(SPECKS, '').trim() && !c.isDim()) return false;
    }
    return true;
  }

  /** Puts a message in the agent's box and, with enter, sends it: a moment later, as together they would pass for a paste. */
  say(text, enter) {
    this.term.paste(text);
    if (!enter) return;
    this.held = [];
    this.later('\r', () => !!this.running?.()); // had it ended meanwhile, Enter would run the text in its shell
  }

  tint(hue) { this.term.options.theme = terminalTheme(hue); }
  size() { return fontSize; }
  /** The last thing on the screen, such as why a program ended. */
  lastLine() {
    const b = this.term.buffer.active;
    for (let y = b.length - 1; y >= 0; y -= 1) { const s = b.getLine(y).translateToString(true).trim(); if (s) return s.slice(0, 140); }
    return '';
  }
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
