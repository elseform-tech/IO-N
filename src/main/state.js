// What Ion remembers between runs: projects, their tiles, and the few preferences.
const os = require('node:os');
const path = require('node:path');
const { AGENTS } = require('./agents.js');
const files = require('./files.js');
const { about, log } = require('./log.js');

const leaves = (t) => (t?.id ? [t.id] : t ? [...leaves(t.a), ...leaves(t.b)] : []);

/** snapshot: what is known of the terminals running now. */
function openState({ dir, snapshot }) {
  const stateFile = path.join(dir, 'state.json');
  const state = { projects: [], now: null, agent: null, folders: [], terms: {}, bounds: null, quiet: false, threads: {} };
  Object.assign(state, files.read(stateFile)); // nothing on a first run
  // Before projects there was one board, and Claude was the only agent.
  for (const t of Object.values(state.terms)) if (t.claude !== undefined) { t.agent = t.claude ? 'claude' : null; delete t.claude; }
  if (state.tree) {
    const dir = state.terms[state.focus]?.dir ?? state.folders[0] ?? os.homedir();
    state.projects = [{ id: 'p-first', dir, tree: state.tree, focus: state.focus }];
    Object.assign(state, { now: 'p-first', agent: 'claude' });
  }
  delete state.tree;
  delete state.focus;
  // An agent Ion no longer offers leaves a plain terminal behind.
  const offered = (id) => (Object.hasOwn(AGENTS, id ?? '') ? id : null);
  for (const t of Object.values(state.terms)) t.agent = offered(t.agent);
  if (state.agent !== 'shell') state.agent = offered(state.agent);

  let saving;
  let stopped = false;
  function write() {
    clearTimeout(saving);
    // Terminals in projects not yet visited have not started, so keep what is known about them.
    const kept = new Set(state.projects.flatMap((p) => leaves(p.tree)));
    state.terms = { ...Object.fromEntries(Object.entries(state.terms).filter(([id]) => kept.has(id))), ...snapshot() };
    try { files.write(stateFile, JSON.stringify(state)); } catch (e) { log('error', `The layout was not saved: ${about(e)}`); }
  }
  function save() {
    if (stopped) return;
    clearTimeout(saving);
    saving = setTimeout(write, 300);
  }

  return {
    state,
    save,
    /** Saves a last time, before the shells end and take their sessions with them. */
    stop() { write(); stopped = true; },
    remember(folder) {
      state.folders = [folder, ...state.folders.filter((d) => d !== folder)].slice(0, 9);
      save();
    },
    /** The folder of the project a tile is in, or of the one on show. */
    projectOf(tile) {
      const p = state.projects.find((x) => leaves(x.tree).includes(tile)) ?? state.projects.find((x) => x.id === state.now);
      return p?.dir;
    },
    /** The names of projects in the order they were opened, which is what their number keys follow. */
    numbered: () => [...state.projects].sort((a, b) => (a.made ?? 0) - (b.made ?? 0)).slice(0, 9).map((p) => (p.dir === os.homedir() ? '~' : path.basename(p.dir) || p.dir)),
    /** An app had one tile, named after it, before it could be in several projects. */
    seatApps(isApp) {
      const renamed = (p, t) => (!t ? t : t.id ? { ...t, id: isApp(t.id) ? `${t.id}@${p.id}` : t.id } : { ...t, a: renamed(p, t.a), b: renamed(p, t.b) });
      for (const p of state.projects) Object.assign(p, { tree: renamed(p, p.tree), focus: isApp(p.focus) ? `${p.focus}@${p.id}` : p.focus });
    },
  };
}

module.exports = { openState };
