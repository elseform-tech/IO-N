// Pictures of apps. Everything else can be drawn at will, but an app is sandboxed, so its preview is a picture of the window.
const { host } = window;
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** onShow: the app tiles in sight. covered: whether something lies over the board. repaint: there are new pictures. */
export function createPreviews({ onShow, covered, repaint }) {
  let photo;
  let last = 0;

  /** Keeps the pictures recent, so a project left by any route still has them. Only while nothing covers the board. */
  function photograph(after = 700) {
    clearTimeout(photo);
    photo = setTimeout(() => { if (!covered()) ready(() => null, 1500); }, after);
  }

  /** Resolves once it is safe to cover the board. `cover` says what is covering it, if this ran late. */
  async function ready(cover, patience = 120) {
    const seen = onShow();
    if (!seen.length) return;
    const rects = seen.map((t) => t.el.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }));
    let late = false;
    const taken = host.call('shoot').then(async (id) => {
      const over = late ? cover() : null;
      if (late && !over) return;
      const urls = await host.call('shots', { id, width: innerWidth, rects });
      await Promise.all(urls.map(async (url, i) => {
        const r = rects[i];
        if (over && r.x < over.right + 20 && r.x + r.w > over.left - 20 && r.y < over.bottom + 20) return;
        const image = new Image();
        image.src = url;
        await image.decode();
        seen[i].shot = image;
      }));
      repaint();
    }).catch(() => {});
    await Promise.race([taken, pause(patience).then(() => { late = true; })]);
  }

  return {
    ready,
    photograph,
    /** An app on show has new data: often enough, and no more. */
    refresh() { if (performance.now() - last > 8000) { last = performance.now(); photograph(400); } },
  };
}
