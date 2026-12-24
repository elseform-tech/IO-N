// A terminal's own screen, live, somewhere other than its tile. What is typed here goes to that terminal,
// so an agent in any project can be answered without leaving this one.
import { hex, palette } from '../mini.mjs';

const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const KEYS = { Backspace: '\x7f', Tab: '\t', ArrowUp: 'A', ArrowDown: 'B', ArrowRight: 'C', ArrowLeft: 'D' };
const SETTLE = 350; // nothing is passed on until the keys have been still this long, so typing meant for another never answers this one
// Characters that reorder or hide text are shown, not obeyed: what is approved here must read as it is.
const HIDDEN = /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/** One line of the screen, as pieces of text that share a look. */
function line(term, y, theme) {
  const b = term.buffer.active;
  const row = b.getLine(b.baseY + y);
  const el = h('div');
  if (!row) return el;
  const whole = row.translateToString(true);
  if (/^\s*([─━═╌-])\1{20,}\s*$/.test(whole)) { el.className = 'rule'; return el; } // drawn for another width
  const at = b.cursorY === y ? b.cursorX : -1;
  const c = b.getNullCell();
  // Counted in cells, as some characters take two.
  let end = term.cols;
  while (end > at + 1 && row.getCell(end - 1, c) && !c.getChars().trim() && c.getWidth() && c.isBgDefault() && !c.isInverse()) end -= 1;
  let last = '';
  let run = null;
  for (let x = 0; x < end; x += 1) {
    if (!row.getCell(x, c)) break;
    if (!c.getWidth()) continue;
    const colour = (named, rgb, n, none) => (named ? palette(theme, n) : rgb ? hex(n) : none);
    let fg = colour(c.isFgPalette(), c.isFgRGB(), c.getFgColor(), '');
    let bg = colour(c.isBgPalette(), c.isBgRGB(), c.getBgColor(), '');
    if (c.isInverse()) [fg, bg] = [bg || theme.background, fg || theme.foreground];
    if (c.isDim()) fg = theme.brightBlack;
    const look = [fg, bg, c.isBold(), x === at].join();
    if (look !== last || !run) {
      run = h('span', { className: x === at ? 'at' : '' });
      Object.assign(run.style, { color: fg, background: bg, fontWeight: c.isBold() ? 700 : '' });
      el.append(run);
      last = look;
    }
    run.textContent += c.getChars().replace(HIDDEN, '\ufffd') || ' ';
  }
  return el;
}

/** What a key sends to a terminal, or null if nothing. */
function sentBy(e, body) {
  if (e.key === 'Enter') return body.enter(e);
  if (e.ctrlKey) return /^[a-z]$/i.test(e.key) ? String.fromCharCode(e.key.toUpperCase().charCodeAt(0) - 64) : null;
  if (e.key.startsWith('Arrow')) return `\x1b${body.term.modes.applicationCursorKeysMode ? 'O' : '['}${KEYS[e.key]}`;
  if (e.key === 'Tab' && e.shiftKey) return '\x1b[Z';
  return KEYS[e.key] ?? ([...e.key].length === 1 ? e.key : null);
}

/** body: the terminal's tile. onBack: Escape was pressed, which leaves the question as it is. */
export function createPeek(body, { onBack, label }) {
  const { term } = body;
  const el = h('div', { className: 'peek', tabIndex: 0, ariaLabel: label });
  el.setAttribute('role', 'textbox');
  let still = performance.now();
  let ready = false;
  const settled = () => {
    ready ||= performance.now() - still > SETTLE;
    still = performance.now();
    return ready;
  };
  let soon = 0;

  function draw() {
    soon = 0;
    const { theme } = term.options;
    const lines = Array.from({ length: term.rows }, (_, y) => line(term, y, theme));
    const said = (l) => l.className === 'rule' || l.textContent.trim();
    while (lines.length && !said(lines[0])) lines.shift();
    while (lines.length && !said(lines.at(-1))) lines.pop();
    // Empty space that only fills the tile says nothing here.
    const plain = (l) => l && !said(l) && !l.querySelector('.at') && ![...l.children].some((s) => s.style.background);
    const kept = lines.filter((l, i) => !(plain(l) && plain(lines[i - 1])));
    const low = el.scrollHeight - el.scrollTop - el.clientHeight < 30;
    el.replaceChildren(...kept);
    if (low) el.scrollTop = el.scrollHeight;
  }
  const watch = term.onWriteParsed(() => { soon ||= requestAnimationFrame(draw); });
  const send = (data) => { if (settled()) term.input(data, true); };

  el.addEventListener('keydown', (e) => {
    if (e.metaKey || e.isComposing) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onBack(); return; }
    const data = sentBy(e, body);
    if (data === null) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Enter' && e.repeat) { still = performance.now(); return; }
    send(data);
  });
  el.addEventListener('paste', (e) => {
    e.preventDefault();
    if (settled()) term.paste(e.clipboardData.getData('text/plain'));
  });

  draw();
  return { el, show() { el.scrollTop = el.scrollHeight; el.focus(); }, end() { watch.dispose(); cancelAnimationFrame(soon); el.remove(); } };
}
