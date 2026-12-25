/** One burst of light from Ion, when its install line is copied. */
export function bang(from) {
  const r = from.getBoundingClientRect();
  const canvas = Object.assign(document.createElement('canvas'), { id: 'bang' });
  const dpr = Math.min(2, devicePixelRatio);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  document.body.append(canvas);
  const pen = canvas.getContext('2d');
  pen.scale(dpr, dpr);
  const colours = [340, 285, 48, 165, 235].map((hue) => `oklch(.86 .14 ${hue})`);
  const x = r.x + r.width / 2;
  const y = Math.min(innerHeight, r.y + r.height * 0.4);
  const force = Math.hypot(innerWidth, innerHeight) / 62;
  const bits = Array.from({ length: 420 }, (_, i) => {
    const a = i * 2.39996;
    const v = force * (0.25 + Math.random());
    return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - force * 0.35, s: 1.5 + Math.random() * 4, c: colours[i % colours.length] };
  });
  const start = performance.now();
  let before = start;
  requestAnimationFrame(function step(now) {
    const t = Math.max(0, now - start) / 1800;
    const dt = Math.min(3, Math.max(0, now - before) / 16.7);
    before = now;
    if (t >= 1) { canvas.remove(); return; }
    pen.clearRect(0, 0, innerWidth, innerHeight);
    pen.globalAlpha = Math.min(1, 2 * (1 - t));
    for (const b of bits) {
      b.vx *= 0.965 ** dt;
      b.vy = b.vy * 0.965 ** dt + 0.12 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      pen.fillStyle = b.c;
      pen.beginPath();
      pen.arc(b.x, b.y, b.s * (1 - t * 0.6), 0, 7);
      pen.fill();
    }
    requestAnimationFrame(step);
  });
}
