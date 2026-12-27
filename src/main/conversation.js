// What the user and an agent in the project lately said to each other, read from the record the agent keeps itself.
// Only their words: no commands, results or files.
const fs = require('node:fs');

const TAIL = 4 * 1024 * 1024; // of the record, the part that is looked at
const LONG = 3000; // characters of one message
const ALL = 16_000; // characters of them together

const wordsOf = (content) => (typeof content === 'string' ? content : (content ?? []).filter((c) => /^(input_|output_)?text$/.test(c.type)).map((c) => c.text).join('\n')).trim();

/** One line of a record, as { who, said }, if it is something either of them said. Claude's and Codex's differ. */
function lineOf(text) {
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  const m = j.type === 'response_item' && j.payload?.type === 'message' ? j.payload : ['user', 'assistant'].includes(j.type) && !j.isMeta && !j.isSidechain ? j.message : null;
  if (!['user', 'assistant'].includes(m?.role)) return null;
  const said = wordsOf(m.content);
  // What the programs add in the user's name begins with a tag or is the project's own instructions.
  return !said || (m.role === 'user' && /^(<|# AGENTS\.md)/.test(said)) ? null : { who: m.role === 'user' ? 'user' : 'agent', said: said.slice(0, LONG) };
}

/** The latest of a conversation, oldest first. */
function recent(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const from = Math.max(0, size - TAIL);
    const part = Buffer.alloc(size - from);
    fs.readSync(fd, part, 0, part.length, from);
    const lines = part.toString('utf8').split('\n').map(lineOf).filter(Boolean);
    let room = ALL;
    const first = lines.findLastIndex((l) => { room -= l.said.length; return room < 0; });
    return lines.slice(first + 1);
  } finally { fs.closeSync(fd); }
}

module.exports = { recent };
