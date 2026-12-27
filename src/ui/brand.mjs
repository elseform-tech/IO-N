// Ion's face. The n is the body, an arch on two legs; the I and the O are its eyes. There is no mouth,
// so everything is said with the eyes: the I is a caret that types, the O a ring that turns.
const SVG = 'http://www.w3.org/2000/svg';
const node = (tag, attrs, ...kids) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};
const faces = new Set();

// What the small Ion on an app wears, so that each is told from the others and from Ion itself, which wears nothing.
const WARDROBE = {
  sprout: 'M15 3V-2M15-1.5c0-3.6 2.6-5.4 6.5-5.4c0 3.6-2.6 5.4-6.5 5.4zM15 0c0-2.8-2.2-4.2-5.4-4.2c0 2.8 2.2 4.2 5.4 4.2z',
  antenna: 'M15 3V-3M15-7.6a2.3 2.3 0 1 0 0 4.6a2.3 2.3 0 1 0 0-4.6z',
  hat: 'M5.5 3h19M9.5 3V-6h11V3z',
  crown: 'M7.5 4L5.5-4.5l5.3 3.6L15-7l4.2 6.1l5.3-3.6L22.5 4z',
  bow: 'M21 1.5l-6.5-4.5v9zM21 1.5l6.5-4.5v9z',
  beanie: 'M4.5 7.5C5.5-1.5 24.5-1.5 25.5 7.5zM15-6.2a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 1 0 0-4.4z',
  cone: 'M8.5 3.6L17.5-8l4 12z',
};
/** The same for an app every time. */
export const wearOf = (id) => Object.keys(WARDROBE)[[...id].reduce((n, c) => (n * 31 + c.codePointAt(0)) >>> 0, 7) % Object.keys(WARDROBE).length];

export class Face {
  constructor(size, wear) {
    this.i = node('g', { class: 'i' }, node('path', { d: 'M9.3 10v7.2' }));
    this.o = node('g', { class: 'o' }, node('circle', { cx: 18.3, cy: 13.6, r: 3.5, pathLength: 100 }));
    this.el = node('svg', { class: 'face', viewBox: '0 0 30 30', width: size, height: size, 'aria-hidden': 'true' },
      node('path', { class: 'n', d: 'M3 28V14.5a12 12 0 0 1 24 0V28h-7.5v-2.5a4.5 4.5 0 0 0-9 0V28z' }),
      node('g', { class: 'eyes' }, this.i, this.o),
      node('g', { class: 'glad' }, node('path', { d: 'M6.8 15.2l2.7-3.2 2.7 3.2M15.3 15.2l3-3.2 3 3.2' })));
    if (wear) this.el.append(node('path', { class: 'wear', d: WARDROBE[wear] }));
    faces.add(this);
    this.blink();
  }

  /** null, 'working', 'asking' or 'asleep'. It stays until changed. */
  mood(m) { this.resting = m; this.show(); }

  /** 'glad' or 'worried', for a moment. */
  feel(what, ms = 1500) {
    clearTimeout(this.feeling);
    this.passing = what;
    this.show();
    this.feeling = setTimeout(() => { this.passing = null; this.show(); }, ms);
  }

  show() { this.el.setAttribute('class', ['face', this.passing ?? this.resting].filter(Boolean).join(' ')); }

  look(x, y) {
    const r = this.el.getBoundingClientRect();
    if (!r.width) return;
    const dx = x - r.x - r.width / 2;
    const dy = y - r.y - r.height / 2;
    const far = Math.hypot(dx, dy) || 1;
    const reach = Math.min(1, far / 160) / far;
    this.el.style.setProperty('--gx', `${(dx * reach * 1.7).toFixed(2)}px`);
    this.el.style.setProperty('--gy', `${(dy * reach * 1.5).toFixed(2)}px`);
  }

  blink() {
    this.timer = setTimeout(() => {
      this.el.classList.add('blink');
      setTimeout(() => this.el.classList.remove('blink'), 130);
      this.blink();
    }, 2400 + Math.random() * 4600);
  }

  end() { clearTimeout(this.timer); clearTimeout(this.feeling); faces.delete(this); this.el.remove(); }
}

let queued = false;
addEventListener('pointermove', (e) => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; faces.forEach((f) => f.look(e.clientX, e.clientY)); });
});
