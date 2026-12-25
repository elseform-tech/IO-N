// How Ion works: one ask followed from the terminal to a live app, and an app that tries to get out.
import { Face } from './ion/brand.mjs';
import { h } from './ion/parts.mjs';

const $ = (s) => document.querySelector(s);
const MOODS = [null, 'working', 'working', null, null];
const CARRIED = ['a hook', 'a new tile', 'the app', 'the app', 'tide times'];

function follow() {
  const scene = $('#scene');
  const face = new Face(100);
  $('#scene .s-ion').append(face.el);
  const steps = [...document.querySelectorAll('#steps li')];
  const next = $('#next');
  const carried = $('#scene .carried');
  let now = 0;
  function go(i) {
    now = i;
    scene.dataset.step = i + 1;
    carried.textContent = CARRIED[i];
    face.mood(MOODS[i]);
    if (i === 4) face.feel('glad', 2200);
    steps.forEach((li, n) => {
      li.classList.toggle('on', n === i);
      if (n === i) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    next.textContent = i === 4 ? 'Again' : 'Next';
  }
  steps.forEach((li, i) => {
    const title = li.querySelector('h3');
    title.replaceChildren(h('button', { textContent: title.textContent, onclick: () => go(i) }));
  });
  next.addEventListener('click', () => go((now + 1) % steps.length));
  $('#steps').classList.add('live');
  go(0);
}

function escape() {
  const face = new Face(100);
  $('#box .s-ion').append(face.el);
  const said = $('#box .said');
  const why = $('#box .because');
  const wants = $('#box .wants');
  const say = (words, because) => { said.textContent = words; why.textContent = because; };
  const TRIES = {
    files() { say('Nope.', 'You have no way to open files.'); face.mood(null); face.feel('worried', 1800); },
    site() { say('Let me ask them first.', 'I only open the sites they allow.'); face.mood('asking'); wants.hidden = false; },
    key() { say('You never get to see it.', 'I add the key as the request leaves, only for its own site.'); face.mood(null); face.feel('glad', 1800); },
  };
  for (const b of document.querySelectorAll('#tries button')) {
    b.addEventListener('click', () => { wants.hidden = true; TRIES[b.dataset.try](); });
  }
  wants.querySelector('button').addEventListener('click', () => {
    wants.hidden = true;
    say('Okay. That one site.', 'Want another? I ask them again.');
    face.mood(null);
    face.feel('glad', 1800);
    $('#tries [data-try=site]').focus({ preventScroll: true });
  });
}

export function inside() { follow(); escape(); }
