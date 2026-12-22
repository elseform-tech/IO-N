// The space an app will fill. Particles drift while Claude works, then gather into the app's own icon.
const COUNT = 220;

export class Forming {
  constructor(el) {
    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, { position: 'absolute', inset: 0, width: '100%', height: '100%', borderRadius: 'inherit', pointerEvents: 'none' });
    el.append(this.canvas);
    this.el = el;
    this.pen = this.canvas.getContext('2d');
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.bits = Array.from({ length: COUNT }, (_, i) => ({
      a: i * 2.39996, r: Math.sqrt((i + 0.5) / COUNT), s: 0.5 + ((i * 7919) % 100) / 100, x: null, y: null, vx: 0, vy: 0,
    }));
    this.start = performance.now();
    this.frame = requestAnimationFrame((t) => this.draw(t));
  }

  /** Resolves once the icon has been drawn and the particles have let go. */
  gather(d) {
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
    const since = this.gathered ? (now - this.gathered) / 1000 : 0;
    const reach = Math.min(w, h) * 0.36;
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
        // Three slow tilted orbits.
        const turn = this.calm ? 0 : t * (0.16 + 0.22 * (1 - b.r));
        const tilt = ((i % 3) * Math.PI) / 3 + 0.3;
        const ox = Math.cos(b.a + turn) * reach * (0.35 + b.r * 0.75);
        const oy = Math.sin(b.a + turn) * reach * (0.35 + b.r * 0.75) * 0.36;
        tx = w / 2 + ox * Math.cos(tilt) - oy * Math.sin(tilt);
        ty = h / 2 + ox * Math.sin(tilt) + oy * Math.cos(tilt);
      }
      if (b.x === null) { b.x = this.calm ? tx : w / 2; b.y = this.calm ? ty : h / 2; }
      const pull = this.points ? 0.05 + b.s * 0.05 : 0.02;
      b.vx = (b.vx + (tx - b.x) * pull) * 0.76;
      b.vy = (b.vy + (ty - b.y) * pull) * 0.76;
      b.x += b.vx;
      b.y += b.vy;
      pen.globalAlpha = Math.max(0, (this.points ? 0.9 : 0.18 + 0.5 * (1 - b.r)) - leaving * 3) * Math.min(1, t * 1.5);
      const s = this.points ? 1.9 : 0.8 + b.s;
      pen.beginPath();
      pen.arc(b.x, b.y, s * (0.6 + leaving * 2), 0, 7);
      pen.fill();
    });
    if (leaving > 0.32) { this.end(); this.done?.(); return; }
    this.frame = requestAnimationFrame((n) => this.draw(n));
  }

  end() {
    cancelAnimationFrame(this.frame);
    this.canvas.remove();
    this.done?.();
  }
}
