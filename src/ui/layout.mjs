// Tiling as plain data. A tree is null, a leaf { id }, or a split { dir: 'x' | 'y', ratio, a, b }.
// Every function returns a new tree.

export const ids = (t) => (!t ? [] : t.id ? [t.id] : [...ids(t.a), ...ids(t.b)]);

export function replace(t, id, next) {
  if (!t) return t;
  if (t.id) return t.id === id ? next : t;
  return { ...t, a: replace(t.a, id, next), b: replace(t.b, id, next) };
}

export function remove(t, id) {
  if (!t) return null;
  if (t.id) return t.id === id ? null : t;
  const a = remove(t.a, id);
  const b = remove(t.b, id);
  return a && b ? { ...t, a, b } : a || b;
}

/** Put `id` on one side ('left' | 'right' | 'top' | 'bottom') of `target`. */
export function insert(t, target, id, side, share = 0.5) {
  if (!t) return { id };
  const first = side === 'left' || side === 'top';
  const split = (leaf) => ({
    dir: side === 'left' || side === 'right' ? 'x' : 'y',
    ratio: first ? share : 1 - share,
    a: first ? { id } : leaf,
    b: first ? leaf : { id },
  });
  return replace(t, target, split({ id: target }));
}

export function swap(t, one, two) {
  if (!t) return t;
  if (t.id) return { id: t.id === one ? two : t.id === two ? one : t.id };
  return { ...t, a: swap(t.a, one, two), b: swap(t.b, one, two) };
}

export const move = (t, id, target, side) => (id === target ? t : insert(remove(t, id), target, id, side));

/** Set the ratio of the split reached by a path such as 'ab'. */
export function resize(t, path, ratio) {
  if (!path) return { ...t, ratio: Math.min(0.9, Math.max(0.1, ratio)) };
  return { ...t, [path[0]]: resize(t[path[0]], path.slice(1), ratio) };
}

/** Pixel boxes for every tile, and for the seams between them. */
export function measure(t, box, gap) {
  const tiles = new Map();
  const seams = [];
  (function walk(n, r, path) {
    if (!n) return;
    if (n.id) { tiles.set(n.id, r); return; }
    const x = n.dir === 'x';
    const room = (x ? r.w : r.h) - gap;
    const first = Math.round(room * n.ratio);
    seams.push({ path, dir: n.dir, box: r, room, x: x ? r.x + first : r.x, y: x ? r.y : r.y + first, w: x ? gap : r.w, h: x ? r.h : gap });
    walk(n.a, x ? { ...r, w: first } : { ...r, h: first }, `${path}a`);
    walk(n.b, x ? { x: r.x + first + gap, y: r.y, w: room - first, h: r.h } : { x: r.x, y: r.y + first + gap, w: r.w, h: room - first }, `${path}b`);
  })(t, box, '');
  return { tiles, seams };
}

/** Split along the longer side. Terminals count as wider than tall, so columns win near-ties. */
export const sideFor = (r) => (r.w * 1.15 >= r.h ? 'right' : 'bottom');

/** The tile to split for a new app: the roomiest app, otherwise the terminal it came from. */
export function hostFor(tiles, isApp, origin) {
  const apps = [...tiles].filter(([id]) => isApp(id)).sort((a, b) => b[1].w * b[1].h - a[1].w * a[1].h);
  if (apps.length) return apps[0][0];
  return tiles.has(origin) ? origin : [...tiles.keys()].at(-1);
}

/** The nearest tile in a direction, for moving focus. */
export function neighbour(tiles, from, dir) {
  const c = (r) => [r.x + r.w / 2, r.y + r.h / 2];
  const [fx, fy] = c(tiles.get(from));
  let best = null;
  for (const [id, r] of tiles) {
    if (id === from) continue;
    const dx = c(r)[0] - fx;
    const dy = c(r)[1] - fy;
    const [along, across] = { left: [-dx, dy], right: [dx, dy], up: [-dy, dx], down: [dy, dx] }[dir];
    if (along <= 1) continue;
    const score = along + Math.abs(across) * 2;
    if (!best || score < best.score) best = { id, score };
  }
  return best?.id ?? null;
}
