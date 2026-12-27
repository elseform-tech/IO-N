// Takes what is written on an app's tile to the agent it is for. An agent that works or asks something is left alone
// until it is free, and so is one whose message box holds a draft or a menu: Enter there would mean something else.
const SURE = 3000; // an agent that says nothing of itself has to look ready for this long
const GIVE_UP = 60_000; // sent, but the agent never said that it began

/** One line, so that no part of it is sent before the rest. */
export const oneLine = (text) => String(text).replace(/[\s\p{Cc}]+/gu, ' ').trim();

/** The agents in a project, the likeliest first: the one that made the app, then the one used last. */
export const candidates = (tiles, board, maker) => [...tiles]
  .filter((t) => t.kind === 'term' && t.agent && t.board === board)
  .sort((a, b) => (b.id === maker) - (a.id === maker) || (b.used ?? 0) - (a.used ?? 0));

/**
 * tiles: every tile by id. told(from, letter): how a letter is doing. Its stage is 'held' (why: 'busy', 'asking' or
 * 'box'), 'typed' (the user has to press Enter), 'sent', 'working', 'asking', 'done', or 'lost' if it never got there.
 */
export function createCourier({ tiles, told, clock = Date.now, every = 250 }) {
  const letters = new Map(); // the tile it was written on -> { to, agent, text, stage, why, at, clear }
  let timer = null;

  function mark(from, letter, stage, why = null) {
    if (letter.stage === stage && letter.why === why) return;
    Object.assign(letter, { stage, why });
    if (stage === 'done' || stage === 'lost') letters.delete(from);
    told(from, letter);
  }

  /** Why it cannot be handed over yet. */
  function obstacle(letter, t) {
    if (t.state === 'asking') return 'asking';
    const another = [...letters.values()].some((l) => l !== letter && l.to === letter.to && (l.stage === 'sent' || l.stage === 'typed'));
    if (t.state === 'working' || another) return 'busy';
    return t.body.clear() ? null : 'box';
  }

  function deliver(from, letter, t) {
    const why = obstacle(letter, t);
    if (why) { letter.clear = null; mark(from, letter, 'held', why); return; }
    letter.clear ??= clock();
    // Without its hooks Ion cannot tell whether an agent is free, so pressing Enter is left to the user.
    if (!t.state && clock() - letter.clear < SURE) { mark(from, letter, 'held', 'box'); return; }
    letter.at = clock();
    t.body.say(letter.text, !!t.state);
    mark(from, letter, t.state ? 'sent' : 'typed');
  }

  function follow(from, letter, t) {
    const begun = letter.stage === 'working' || letter.stage === 'asking';
    if (t.state === 'working' || t.state === 'asking') mark(from, letter, t.state);
    else if (begun || (t.state === 'done' && t.since > letter.at) || clock() - letter.at > GIVE_UP) mark(from, letter, 'done');
  }

  function step() {
    for (const [from, letter] of [...letters]) {
      const t = tiles.get(letter.to);
      if (!tiles.has(from)) letters.delete(from);
      else if (!t?.agent) mark(from, letter, letter.stage === 'held' ? 'lost' : 'done');
      else if (letter.stage === 'held') deliver(from, letter, t);
      else follow(from, letter, t);
    }
    if (!letters.size) { clearInterval(timer); timer = null; }
  }

  return {
    step,
    send(from, to, text) {
      letters.set(from, { to, agent: tiles.get(to)?.agent, text: oneLine(text), stage: 'held', why: null, at: 0, clear: null });
      timer ??= setInterval(step, every);
      step();
    },
    /** Takes back what has not been handed over. */
    recall(from) { if (letters.get(from)?.stage === 'held') letters.delete(from); },
    stop() { clearInterval(timer); timer = null; },
  };
}
