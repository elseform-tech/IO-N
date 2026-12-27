// What agents report, made visible: on their tiles, in Ion's face, in notifications and as room for a new app.
import { endForming, now, openForming, setState, tiles } from './board.mjs';

const { host } = window;

/** The thread of an app says on the app itself that it has finished. */
const watched = (t) => document.hasFocus() && (t.kind === 'thread' ? now === t.board : now?.focus === t.id);

/** A notification, if Ion is not in front to show it. It is taken back once it no longer holds. */
function call(t, state, title) {
  const called = (state === 'asking' || state === 'done') && !document.hasFocus();
  if (called) host.call('notify', { id: t.id, title, body: t.note });
  else if (t.called) host.call('notify', { id: t.id });
  t.called = called;
}

/** What an agent is doing, as its hooks report it. ui: { face, map, nameOf }. */
export function agentSays({ id, agent: who, state, forming, ask, note }, ui) {
  const t = tiles.get(id);
  if (!t) return;
  t.agent = state === null ? null : who;
  if (state === 'done' && t.state !== 'done') ui.face.feel('glad');
  t.note = note;
  call(t, state, `${ui.nameOf(who)} ${state === 'asking' ? 'needs you' : 'has finished'} in ${t.board.name}`);
  setState(t, state === 'done' && watched(t) ? 'idle' : state);
  if (forming === 'paused') tiles.get(`f-${id}`)?.body.pause();
  else if (forming) openForming(id, ask);
  else if (forming === false) endForming(id);
  ui.map.redraw();
}
