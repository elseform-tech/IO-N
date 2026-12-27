// Colour from folders, and the icons.

/** A steady hue for a folder, skipping the olives, which turn to mud this dark. */
export function hueOf(dir) {
  let h = 2166136261;
  for (const c of dir) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0;
  return (135 + (h % 300)) % 360;
}

const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
function rgb(l, c, h) {
  pen.fillStyle = `oklch(${l} ${c} ${h})`;
  pen.fillRect(0, 0, 1, 1);
  return `#${[...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Terminal colours: the folder's own ink, with the sixteen ANSI colours leaning slightly towards it. */
export function terminalTheme(h) {
  const pair = (hue, c = 0.115) => [rgb(0.75, c, hue), rgb(0.85, c * 0.9, hue)];
  const [red, brightRed] = pair(22, 0.135);
  const [green, brightGreen] = pair(150);
  const [yellow, brightYellow] = pair(85);
  const [blue, brightBlue] = pair(255);
  const [magenta, brightMagenta] = pair(320);
  const [cyan, brightCyan] = pair(200);
  return {
    background: rgb(0.25, 0.048, h), foreground: rgb(0.93, 0.022, h), cursor: rgb(0.9, 0.115, h + 55), cursorAccent: rgb(0.25, 0.048, h),
    selectionBackground: rgb(0.42, 0.06, h), scrollbarSliderBackground: rgb(0.32, 0.04, h), scrollbarSliderHoverBackground: rgb(0.4, 0.04, h), scrollbarSliderActiveBackground: rgb(0.45, 0.04, h),
    overviewRulerBorder: rgb(0.25, 0.048, h),
    black: rgb(0.2, 0.03, h), brightBlack: rgb(0.62, 0.035, h), white: rgb(0.86, 0.02, h), brightWhite: rgb(0.98, 0.01, h),
    red, brightRed, green, brightGreen, yellow, brightYellow, blue, brightBlue, magenta, brightMagenta, cyan, brightCyan,
  };
}

export const ICON = {
  relaunch: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9.4M20 4.6v4.8h-4.8',
  claude: 'M12 3v6M12 15v6M3 12h6M15 12h6M5.6 5.6l4.3 4.3M14.1 14.1l4.3 4.3M18.4 5.6l-4.3 4.3M9.9 14.1l-4.3 4.3',
  shell: 'M5 6l6 6-6 6M13 18h6',
  folder: 'M3 18.5v-12a1 1 0 0 1 1-1h5l2.5 3H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 21.2h4',
  close: 'M6 6l12 12M18 6L6 18',
  run: 'M8 5l11 7-11 7z',
  key: 'M14.5 9.5a4.5 4.5 0 1 0-3.2 4.3L13 15.5h2.5V18H18v2.5h2.5v-3.2l-6.3-6.3c.2-.5.3-1 .3-1.5zM8.7 8.7v.01',
  site: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM3.5 12h17M12 3.5c-5 5-5 12 0 17M12 3.5c5 5 5 12 0 17',
  codex: 'M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9zM12 8.2l3.3 1.9v3.8L12 15.8l-3.3-1.9v-3.8z',
  agents: 'M3 12h4l3-7.5 4 15 3-7.5h4',
  apps: 'M4 4h6v6H4zM4 14h6v6H4zM14 14h6v6h-6zM17 3.6a3.4 3.4 0 1 0 0 6.8a3.4 3.4 0 1 0 0-6.8',
  projects: 'M8 6h8a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H8a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 8 6zM3 8.5v7M21 8.5v7',
  plus: 'M12 5v14M5 12h14',
  send: 'M12 19.5v-15M5.5 11L12 4.5l6.5 6.5',
  trash: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5',
  past: 'M4 12a8 8 0 1 0 2.6-5.9M4 3v4h4M12 8v4.5l3 1.8',
  every: 'M20 12a8 8 0 1 1-2.6-5.9M20 3v4h-4',
};

/** Apps without a drawn icon get an atom of their own: an orbit tilted by their id. */
export function glyphOf(app) {
  if (app.glyph) return app.glyph;
  const a = (hueOf(app.id) * Math.PI) / 180;
  const x = Math.cos(a) * 9;
  const y = Math.sin(a) * 9;
  const n = (v) => (12 + v).toFixed(2);
  const tilt = hueOf(app.id);
  return `M${n(-x)} ${n(-y)}A9 4 ${tilt} 1 0 ${n(x)} ${n(y)}A9 4 ${tilt} 1 0 ${n(-x)} ${n(-y)}M12 11.9v.2`;
}

export function icon(d, size = 16) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(svg.namespaceURI, 'path');
  p.setAttribute('d', d);
  svg.append(p);
  return svg;
}
