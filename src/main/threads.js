// The thread of each app: its conversation with an agent, apart from those in the project. What is kept is where to
// take it up again with each agent, and what was asked, so that another agent can carry on.
const { isDir } = require('./terminals.js');

const KEEP = 12;
const LONG = 300;

class Threads {
  /** store: state.js, which keeps `threads`: app -> { agent, sessions: { agent: { id, dir } }, asked: [{ agent, said }] }. */
  constructor(store) { this.store = store; }

  of(app) {
    const { threads } = this.store.state;
    if (!Object.hasOwn(threads, app)) threads[app] = { agent: null, sessions: {}, asked: [] };
    return threads[app];
  }

  /** What the window asks to start, completed: the conversation there was, and what this agent has missed of it. */
  opening(t) {
    const at = this.of(t.thread);
    at.agent = t.agent;
    this.store.save();
    const was = at.sessions[t.agent];
    // An agent finds a conversation again only in the folder it began in.
    const again = !!was && isDir(was.dir);
    const missed = at.asked.slice(at.asked.findLastIndex((a) => a.agent === t.agent) + 1).map((a) => `- ${a.said}`);
    if (!t.ask) return { ...t, project: t.dir, dir: again ? was.dir : t.dir, session: again ? was.id : null, ask: '' }; // only to go on with it
    const place = again && was.dir !== t.dir ? `, open in ${t.dir}` : '';
    const before = missed.length ? `\n\n(Asked of another agent before this, and already in the app:\n${missed.join('\n')})` : '';
    return { ...t, project: t.dir, dir: again ? was.dir : t.dir, session: again ? was.id : null, ask: `About the Ion app ${t.thread}${place}: ${String(t.ask).trim()}${before}` };
  }

  /** t: the terminal an event came from. Everything asked in a thread passes here, typed into the agent or not. */
  heard(t, event) {
    if (!t?.thread || event.hook_event_name !== 'UserPromptSubmit' || !t.session || t.session !== event.session_id) return;
    const at = this.of(t.thread);
    at.sessions[t.agent] = { id: t.session, dir: t.dir };
    const said = String(event.prompt ?? '').replace(/^About the Ion app [^:]*: /, '').split('\n\n(Asked of another agent')[0].replace(/\s+/g, ' ').trim().slice(0, LONG);
    if (said) at.asked = [...at.asked, { agent: t.agent, said }].slice(-KEEP);
    this.store.save();
  }

  /** A conversation that could not be taken up again. Says whether there was one. */
  drop(app, agent) {
    const { sessions } = this.of(app);
    const had = Object.hasOwn(sessions, agent);
    delete sessions[agent];
    this.store.save();
    return had;
  }

  /** The app is gone. */
  forget(app) { delete this.store.state.threads[app]; this.store.save(); }

  /** app -> the agent it was last with, and whether that conversation can be gone on with as it is, there being nothing the agent has missed. */
  agents() {
    return Object.fromEntries(Object.entries(this.store.state.threads).map(([app, { agent, sessions, asked }]) => [app, { agent, kept: isDir(sessions[agent]?.dir) && asked.at(-1)?.agent === agent }]));
  }
}

module.exports = { Threads };
