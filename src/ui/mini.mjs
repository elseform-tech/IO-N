// Small, always-current drawings of tiles. Terminals are drawn from their own text rather than from
// a screenshot, so a preview is instant, never stale, and works for projects that are out of sight.
const CUBE = [0, 95, 135, 175, 215, 255];
const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
export const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

export function palette(theme, n) {
  if (n < 8) return theme[NAMES[n]];
  if (n < 16) return theme[`bright${NAMES[n - 8][0].toUpperCase()}${NAMES[n - 8].slice(1)}`];
  if (n > 231) return hex((8 + (n - 232) * 10) * 0x10101);
  const c = n - 16;
  return hex((CUBE[Math.floor(c / 36)] << 16) | (CUBE[Math.floor(c / 6) % 6] << 8) | CUBE[c % 6]);
}

function paintTerm(pen, body, h) {
  const { term, cell } = body;
  const { theme } = term.options;
  const buffer = term.buffer.active;
  const colour = (palettes, rgb, n, fallback) => (palettes ? palette(theme, n) : rgb ? hex(n) : fallback);
  const rows = Math.min(term.rows, Math.ceil((h - 12) / cell.h));
  const c = buffer.getNullCell();
  pen.font = `${body.size()}px "Commit Mono"`;
  pen.textBaseline = 'middle';
  for (let y = 0; y < rows; y++) {
    const line = buffer.getLine(buffer.viewportY + y);
    if (!line) break;
    const top = 12 + y * cell.h;
    let run = { text: '', x: 0, n: 0, fg: null, bg: null };
    const flush = () => {
      if (run.bg) { pen.fillStyle = run.bg; pen.fillRect(14 + run.x * cell.w, top, run.n * cell.w, cell.h + 0.5); }
      if (run.text.trim()) { pen.fillStyle = run.fg; pen.fillText(run.text, 14 + run.x * cell.w, top + cell.h / 2); }
    };
    for (let x = 0; x < term.cols; x++) {
      if (!line.getCell(x, c)) break;
      if (!c.getWidth()) continue;
      let fg = colour(c.isFgPalette(), c.isFgRGB(), c.getFgColor(), theme.foreground);
      let bg = colour(c.isBgPalette(), c.isBgRGB(), c.getBgColor(), null);
      if (c.isInverse()) [fg, bg] = [bg ?? theme.background, fg];
      if (c.isDim()) fg = theme.brightBlack;
      if (fg !== run.fg || bg !== run.bg || c.getWidth() > 1) {
        flush();
        run = { text: '', x, n: 0, fg, bg };
      }
      run.text += c.getChars() || ' ';
      run.n += c.getWidth();
    }
    flush();
  }
}

/** Draw tile `t` into a canvas of w by h CSS pixels, at `k` times its real size. */
export function paintTile(canvas, t, w, h, k) {
  const dpr = devicePixelRatio;
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const pen = canvas.getContext('2d');
  pen.scale(dpr, dpr);
  if (t.kind === 'term' && t.body?.cell) {
    pen.scale(k, k);
    paintTerm(pen, t.body, h / k);
  } else if (t.kind === 'forming' && t.body) {
    t.body.paint(pen, w, h);
  } else if (t.shot) {
    const s = Math.max(w / t.shot.width, h / t.shot.height);
    pen.drawImage(t.shot, 0, 0, t.shot.width * s, t.shot.height * s);
  } else if (t.glyph) {
    const s = Math.min(w, h) * 0.26;
    pen.translate((w - s) / 2, (h - s) / 2);
    pen.scale(s / 24, s / 24);
    pen.strokeStyle = getComputedStyle(canvas).color;
    pen.lineWidth = 1.5;
    pen.lineCap = pen.lineJoin = 'round';
    pen.stroke(new Path2D(t.glyph));
  }
}
