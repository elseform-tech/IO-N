// What moves on the page, and only one thing at a time: the headline once, Ion as you scroll, an app as it arrives.
import { Face } from './ion/brand.mjs';
import { ICON, icon } from './ion/look.mjs';
import { h } from './ion/parts.mjs';
import { Tour } from './ion/welcome/tour.mjs';
import { bang } from './bang.mjs';
import { reel } from './reel.mjs';

const $ = (s) => document.querySelector(s);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement;
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const make = (mood) => { const f = new Face(100); if (mood) f.mood(mood); return f; };

// ---------- Ion itself ----------
const ion = make();
const big = $('#ion');
big.replaceChildren(ion.el);
const LINES = ['Hey, that tickles.', 'Go on, ask me for something.', 'A castle? A story? Anything.', 'I also do this at parties.', 'Okay. Scroll down, I will show you.'];
let pokes = 0;
big.addEventListener('click', () => { ion.feel('glad'); $('#speech').textContent = LINES[pokes % LINES.length]; pokes += 1; });

/** How far through one part of the way, starting and stopping softly. */
function part(way, from, to) { const t = Math.min(1, Math.max(0, (way - from) / (to - from))); return t * t * (3 - 2 * t); }

/** As the page scrolls, the large Ion becomes the small one in the title bar. */
function docking() {
  const stand = $('.stand');
  const dock = $('.dock');
  let size;
  let home;
  let to;
  const measure = () => {
    const s = stand.getBoundingClientRect();
    const d = dock.getBoundingClientRect();
    size = s.width;
    home = { x: s.x, y: s.y + scrollY };
    to = { x: d.x, y: d.y, size: d.width };
    place();
  };
  const place = () => {
    const way = calm ? Number(scrollY > innerHeight * 0.6) : Math.min(1, scrollY / (innerHeight * 0.9));
    const p = part(way, 0, 0.8);
    const over = part(way, 0.76, 0.94);
    const up = part(way, 0.93, 1);
    root.classList.toggle('flies', way > 0);
    root.classList.toggle('away', way > 0.2);
    root.classList.toggle('docked', way === 1);
    big.tabIndex = way === 1 ? -1 : 0;
    if (!way) { big.style.cssText = ''; return; }
    const scale = (to.size / size) ** p;
    // It shrinks on its own side while the headline leaves, crosses under the title bar, and hops in at the end.
    const own = home.x + (size * (1 - scale)) / 2;
    const x = own + (to.x - own) * over;
    const under = Math.max(home.y - scrollY, dock.parentElement.parentElement.offsetHeight + 10);
    const y = under + (to.y - under) * up;
    big.style.cssText = `width:${size}px;transform:translate(${x}px,${y}px) scale(${scale})`;
  };
  addEventListener('scroll', place, { passive: true });
  new ResizeObserver(measure).observe(document.body);
  addEventListener('resize', measure);
  measure();
}
docking();

/** The headline tries a few things, once, and comes to rest on what it began with. */
async function headline() {
  if (calm) return;
  const el = $('#any');
  const last = el.textContent;
  await wait(1900);
  for (const word of ['a castle', 'invaders', 'my quota', last]) {
    if (scrollY > innerHeight / 2) { el.textContent = last; return; }
    ion.mood('working');
    while (el.textContent) { el.textContent = el.textContent.slice(0, -1); await wait(34); }
    await wait(160);
    for (const c of word) { el.textContent += c; await wait(70); }
    ion.mood(null);
    await wait(1500);
  }
}
headline();

// ---------- the small Ion ----------
const agents = { claude: '/ion', codex: '/ion' };
const tour = new Tour('claude', agents);
$('#tour').append(tour.el);
new IntersectionObserver(([e]) => tour.show(e.isIntersecting), { threshold: 0.15 }).observe($('#tour'));

// ---------- the apps ----------
reel(calm);

// ---------- why ----------
const still = (mood) => { const f = make(); f.el.classList.add(mood); return f.el; };
$('#show-plan').append(icon(ICON.claude), make().el, icon(ICON.codex));
for (const i of document.querySelectorAll('#show-plan > svg:not(.face)')) i.setAttribute('class', 'plan');
$('#show-agents').append(...[['working', 'working'], ['asking', 'asking'], ['glad', 'done']].map(([mood, name]) => h('figure', {}, still(mood), h('figcaption', { textContent: name }))));
const guard = make('asking');
const allow = h('button', {
  textContent: 'Allow',
  onclick() {
    const yes = allow.classList.toggle('yes');
    allow.textContent = yes ? 'Allowed' : 'Allow';
    allow.setAttribute('aria-pressed', yes);
    guard.mood(yes ? 'glad' : 'asking');
  },
});
allow.setAttribute('aria-pressed', 'false');
allow.setAttribute('aria-label', 'Allow the example app to read api.tides.example');
$('#show-keys').append(guard.el, h('div', { className: 'wants' }, h('span', { textContent: 'Read api.tides.example?' }), allow));

// ---------- the colour of the room, and where you are ----------
const links = [...document.querySelectorAll('nav a')];
const where = new IntersectionObserver((seen) => {
  for (const { target, isIntersecting } of seen) {
    if (!isIntersecting) continue;
    if (target.dataset.hue) root.style.setProperty('--h', target.dataset.hue);
    const id = target.closest('section').id;
    for (const a of links) { a.classList.toggle('on', a.hash === `#${id}`); if (a.hash === `#${id}`) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
  }
}, { rootMargin: '-50% 0px -50% 0px' });
document.querySelectorAll('[data-hue], .app').forEach((el) => where.observe(el));

// ---------- get it ----------
const last = make('asleep');
$('.peek').replaceChildren(last.el);
new IntersectionObserver(([e]) => last.mood(e.isIntersecting ? null : 'asleep'), { threshold: 0.7 }).observe($('.peek'));

const tabs = [...document.querySelectorAll('[role=tab]')];
function pick(tab) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
  }
}
tabs.forEach((t, i) => {
  const way = document.getElementById(t.getAttribute('aria-controls'));
  way.setAttribute('role', 'tabpanel');
  way.setAttribute('aria-labelledby', t.id);
  t.addEventListener('click', () => pick(t));
  t.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = tabs[(i + step + tabs.length) % tabs.length];
    pick(next);
    next.focus();
  });
});
$('.tabs').hidden = false;
const { userAgent } = navigator;
pick($(/Ubuntu|Debian/.test(userAgent) ? '#tab-deb' : /Linux/.test(userAgent) && !/Android/.test(userAgent) ? '#tab-linux' : '#tab-mac'));

const copy = $('#copy');
copy.hidden = false;
copy.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('.command code').textContent); } catch {
    getSelection().selectAllChildren($('.command code'));
    $('#copied').textContent = 'Selected. Copy it with your keyboard.';
    return;
  }
  copy.textContent = 'Copied';
  $('#copied').textContent = 'Copied. Paste it into your terminal.';
  last.feel('glad', 2400);
  if (!calm) bang(last.el);
  setTimeout(() => { copy.textContent = 'Copy'; }, 2400);
});
