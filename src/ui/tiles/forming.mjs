// The space an app will fill, there from the moment the agent starts on it. Particles circle Ion's face while
// the agent works, beside what was asked and a running clock, then gather into the app's own icon.
import { Face } from '../brand.mjs';
import { ICON, icon } from '../look.mjs';

const COUNT = 220;

export class Forming {
  /** wear: what Ion wears, if this is the Ion of one app. */
  constructor(el, ask = '', onClose, wear) {
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: 'inherit', pointerEvents: 'none' });
    this.face = new Face(76, wear);
    this.face.mood('working');
    this.clock = Object.assign(document.createElement('time'), { textContent: '0:00' });
    this.wait = Object.assign(document.createElement('div'), { className: 'waiting', role: 'status', ariaLabel: `Making ${ask || 'an app'}` });
    this.wait.append(this.face.el, Object.assign(document.createElement('p'), { textContent: ask }), this.clock, Object.assign(document.createElement('i'), { className: 'bar' }));
    const x = Object.assign(document.createElement('button'), { className: 'x', ariaLabel: 'Put this away', onclick: onClose });
    x.append(icon(ICON.close, 16));
    this.wait.append(x);
    el.append(this.canvas, this.wait);
    this.el = el;
    this.pen = this.canvas.getContext('2d');
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.bits = Array.from({ length: COUNT }, (_, i) => ({
      a: i * 2.39996, r: Math.sqrt((i + 0.5) / COUNT), s: 0.5 + ((i * 7919) % 100) / 100, x: null, y: null, vx: 0, vy: 0,
    }));
    this.start = performance.now();
    this.seconds = 0;
    this.turned = 0; // how far the orbits have come, which stands still while paused
    this.ticking = setInterval(() => {
      if (!this.paused) this.seconds += 1;
      this.clock.textContent = `${Math.floor(this.seconds / 60)}:${String(this.seconds % 60).padStart(2, '0')}`;
    }, 1000);
    this.frame = requestAnimationFrame((t) => this.draw(t));
  }

  /** The agent was stopped. The place is kept, asleep, for whatever is said next. */
  pause() { this.paused = true; this.wait.classList.add('paused'); this.face.mood('asleep'); }
  resume() { this.paused = false; this.wait.classList.remove('paused'); this.face.mood('working'); }

  /** Resolves once the icon has been drawn and the particles have let go. */
  gather(d) {
    this.quiet();
    if (this.calm) { this.end(); return Promise.resolve(); }
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    const length = path.getTotalLength();
    this.points = this.bits.map((_, i) => path.getPointAtLength((length * i) / COUNT));
    this.gathered = performance.now();
    return new Promise((done) => { this.done = done; });
  }

  draw(now) {
    const { clientWidth: w, clientHeight: h } = this.el;
    const dpr = devicePixelRatio;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    const t = (now - this.start) / 1000;
    this.pace = (this.pace ?? 1) + ((this.paused ? 0 : 1) - (this.pace ?? 1)) * 0.04; // slows to a stop and gathers speed again
    this.turned += Math.min(0.05, (now - (this.last ?? now)) / 1000) * this.pace;
    this.last = now;
    const since = this.gathered ? (now - this.gathered) / 1000 : 0;
    const reach = Math.min(w, h) * 0.4;
    const size = Math.min(w, h, 420) * 0.4;
    const { pen } = this;
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.clearRect(0, 0, w, h);
    const css = getComputedStyle(this.el);
    pen.fillStyle = css.getPropertyValue('--light');
    const leaving = Math.max(0, since - 1.05);
    this.bits.forEach((b, i) => {
      let tx;
      let ty;
      if (this.points) {
        tx = w / 2 + (this.points[i].x / 24 - 0.5) * size;
        ty = h / 2 + (this.points[i].y / 24 - 0.5) * size;
      } else {
        // Three slow tilted orbits, kept clear of the face at their centre.
        const turn = this.calm ? 0 : this.turned * (0.3 + 0.35 * (1 - b.r));
        const tilt = ((i % 3) * Math.PI) / 3 + 0.3;
        const ox = Math.cos(b.a + turn) * reach * (0.7 + b.r * 0.5);
        const oy = Math.sin(b.a + turn) * reach * (0.7 + b.r * 0.5) * 0.36;
        tx = w / 2 + ox * Math.cos(tilt) - oy * Math.sin(tilt);
        ty = h / 2 + ox * Math.sin(tilt) + oy * Math.cos(tilt);
      }
      if (b.x === null) { b.x = this.calm ? tx : w / 2; b.y = this.calm ? ty : h / 2; }
      const pull = this.points ? 0.05 + b.s * 0.05 : 0.02;
      b.vx = (b.vx + (tx - b.x) * pull) * 0.76;
      b.vy = (b.vy + (ty - b.y) * pull) * 0.76;
      b.x += b.vx;
      b.y += b.vy;
      pen.globalAlpha = Math.max(0, (this.points ? 0.9 : 0.25 + 0.5 * (1 - b.r)) - leaving * 3) * Math.min(1, t * 1.5) * (this.points ? 1 : 0.35 + 0.65 * this.pace);
      const s = this.points ? 1.9 : 0.8 + b.s;
      pen.beginPath();
      pen.arc(b.x, b.y, s * (0.6 + leaving * 2), 0, 7);
      pen.fill();
    });
    if (leaving > 0.32) { this.end(); return; }
    this.frame = requestAnimationFrame((n) => this.draw(n));
  }

  /** For previews. */
  paint(pen, w, h) { if (this.canvas.width && this.canvas.height) pen.drawImage(this.canvas, 0, 0, w, h); }

  quiet() { clearInterval(this.ticking); this.face.end(); this.wait.remove(); }

  end() {
    this.quiet();
    cancelAnimationFrame(this.frame);
    this.canvas.remove();
    this.done?.();
  }
}

/** Something deleted for good: its icon comes apart where it stood. */
export function dissolve(svg) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const path = svg.querySelector('path');
  const r = svg.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  const pad = 70;
  const dpr = devicePixelRatio;
  Object.assign(canvas.style, { position: 'fixed', left: `${r.x - pad}px`, top: `${r.y - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`, pointerEvents: 'none', zIndex: 50 });
  canvas.width = (r.width + pad * 2) * dpr;
  canvas.height = (r.height + pad * 2) * dpr;
  const pen = canvas.getContext('2d');
  pen.scale(dpr, dpr);
  pen.fillStyle = getComputedStyle(svg).color;
  const length = path.getTotalLength();
  const bits = Array.from({ length: 90 }, (_, i) => {
    const p = path.getPointAtLength((length * i) / 90);
    const a = Math.atan2(p.y - 12, p.x - 12) + (Math.random() - 0.5);
    return { x: pad + (p.x / 24) * r.width, y: pad + (p.y / 24) * r.height, vx: Math.cos(a) * (0.3 + Math.random() * 1.3), vy: Math.sin(a) * (0.3 + Math.random() * 1.3) - 0.2 };
  });
  (svg.closest('dialog') ?? document.body).append(canvas); // a modal dialog paints above everything else
  const start = performance.now();
  (function step(now) {
    const t = Math.max(0, now - start) / 750;
    if (t >= 1) { canvas.remove(); return; }
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.globalAlpha = 1 - t;
    for (const b of bits) { b.x += b.vx; b.y += b.vy; pen.beginPath(); pen.arc(b.x, b.y, 1.3 * (1 - t * 0.6), 0, 7); pen.fill(); }
    requestAnimationFrame(step);
  })(start);
}
