// The agents that work on one app each, on that app's tile instead of one of their own. To the rest of the window such
// a thread is a tile without a place on the board, so the inbox, notifications and Ion's face know it like any other.
import { h } from './parts.mjs';
import { TermTile } from './tiles/terminal.mjs';

const SILENT = 8000; // an agent that has said nothing for this long is asking something Ion cannot hear, such as whether to trust the folder
const REST = 10 * 60_000; // then a thread nobody looks at is ended; it is taken up again when next needed

const { host } = window;

/** board: board.mjs. running(agent): the agent as the catalog has it. told(seat, letter): see told in change.mjs. */
export function createThreads({ board, running, told, counted }) {
  const live = new Map(); // app -> its thread, while an agent runs in it
  const agents = new Map(); // app -> the agent its thread was last with
  const byId = (id) => [...live.values()].find((t) => t.id === id);
  const changeOf = (seat) => board.tiles.get(seat)?.body?.change;
  const tell = (t, stage, why) => told(t.seat, stage && { agent: t.agent, stage, why, ask: t.ask });
  // One that is still starting has yet to do what it was asked, unless it is stuck.
  const busy = (t) => !!t && (t.state === 'working' || t.state === 'asking' || (t.state === null && !t.stuck));
  // A message half written there is not to be lost.
  const resting = (t) => (t.state === 'idle' || t.state === 'done') && Date.now() - t.since > REST && !changeOf(t.seat)?.shown && t.body.clear();

  function drop(t) {
    clearTimeout(t.silent);
    live.delete(t.app);
    board.tiles.delete(t.id);
    t.body.dispose();
    t.el.remove();
    board.mood();
    counted();
  }

  function begin(app, seat, agent, ask, { passed = false, again = false } = {}) {
    if (busy(live.get(app))) return; // it is in the middle of something
    if (live.has(app)) drop(live.get(app));
    const id = `h-${crypto.randomUUID().slice(0, 8)}`;
    const t = { id, kind: 'thread', app, seat: seat.id, board: seat.board, el: h('div', { className: 'screen' }), edge: h('div'), dir: seat.board.dir, hue: seat.hue, state: null, agent, ask, passed, again };
    live.set(app, t);
    agents.set(app, agent);
    board.tiles.set(id, t);
    changeOf(t.seat).slot.append(t.el);
    t.body = new TermTile({ id, el: t.el, dir: t.dir, agent, thread: app, ask, passed, hue: t.hue, onDir() {}, running: () => running(agent) });
    t.silent = setTimeout(() => { if (t.state === null) { t.stuck = true; tell(t, 'stuck'); } }, SILENT);
    tell(t, 'sent');
  }

  setInterval(() => {
    for (const t of [...live.values()]) if (resting(t)) drop(t);
  }, 60_000);

  return {
    begin,
    of: (app) => live.get(app),
    busy: (app) => busy(live.get(app)),
    agentOf: (app) => live.get(app)?.agent ?? agents.get(app),
    /** Known from last time: app -> agent. */
    restore(all) { for (const [app, agent] of Object.entries(all)) agents.set(app, agent); },
    /** An app can be open in several projects. Its thread is shown on the tile it is asked for on. */
    bring(app, seat) {
      const t = live.get(app);
      if (!t) return;
      if (t.seat !== seat.id) {
        tell(t, null);
        changeOf(t.seat)?.close();
        Object.assign(t, { seat: seat.id, board: seat.board });
        changeOf(seat.id).slot.append(t.el);
        host.call('term:at', { id: t.id, project: seat.board.dir });
      }
      if (busy(t)) tell(t, t.state ?? 'sent');
      if (t.state === 'done') board.setState(t, 'idle');
    },
    /** What its agent is doing, once the rest of the window knows. */
    heard({ id, state }) {
      const t = byId(id);
      if (!t || state === null) return;
      const was = t.did;
      t.did = state;
      if (state !== 'idle') tell(t, state); else if (was) tell(t, null);
    },
    /** Its agent has ended. If it never began, the conversation it was to take up may be gone, so it gets a new one, once. */
    async ended(id) {
      const t = byId(id);
      if (!t) return;
      const last = t.body.lastLine();
      const cut = busy(t) || t.did === 'working' || t.did === 'asking';
      drop(t);
      if (t.did) { tell(t, cut ? 'cut' : null); return; }
      const had = await host.call('thread:drop', { app: t.app, agent: t.agent });
      const seat = board.tiles.get(t.seat);
      if (had && !t.again && seat && !live.has(t.app)) begin(t.app, seat, t.agent, t.ask, { passed: t.passed, again: true }); else tell(t, 'lost', last);
    },
    /** The tile it was on is closed. The conversation is kept. */
    leave(seat) { for (const t of [...live.values()]) if (t.seat === seat) drop(t); },
  };
}
