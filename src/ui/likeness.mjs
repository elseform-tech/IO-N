// Small likenesses of Claude Code and Codex, so the agent in the guide is recognisably the one people then meet.
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const line = (text, className = '') => h('p', { className, textContent: text });

function mascot() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 14 10');
  svg.setAttribute('class', 'mascot');
  const p = document.createElementNS(svg.namespaceURI, 'path');
  p.setAttribute('d', 'M2 0h10v3h2v2h-2v3h-1v2h-1V8H9v2H8V8H6v2H5V8H4v2H3V8H2V5H0V3h2zM4 2v2h1V2zM9 2v2h1V2z');
  svg.append(p);
  return svg;
}

const dim = (textContent) => h('span', { className: 'dim', textContent });
/** How each agent looks: its header, prompt, bullet, what it says while it works, and its class in style.css. */
export const LOOKS = {
  claude: {
    head: (v) => [mascot(), [h('strong', { textContent: 'Claude Code' }), v ? ` v${v}` : '']],
    prompt: '❯', bullet: '⏺', busy: '✻ Working…',
  },
  codex: {
    head: (v) => [null, [dim('>_ '), h('strong', { textContent: 'OpenAI Codex' }), v ? dim(` (v${v})`) : '']],
    prompt: '›', bullet: '•', busy: '• Working (esc to interrupt)',
  },
};

export class Likeness {
  constructor(agent, version, dir) {
    this.look = LOOKS[agent];
    this.typed = h('span');
    this.log = h('div', { className: 'l-log' });
    const [picture, title] = this.look.head(version);
    const head = h('div', { className: 'l-head' }, ...(picture ? [picture] : []), h('div', {}, h('p', {}, ...title), line(dir, 'dim')));
    const input = h('div', { className: 'l-input' }, h('b', { textContent: `${this.look.prompt} ` }), this.typed);
    this.el = h('div', { className: `likeness ${agent}` }, head, this.log, input, line('? for shortcuts', 'dim l-foot'));
  }

  type(c) { this.typed.textContent += c; }
  /** Enter: what was typed moves up into the conversation. */
  enter(text = this.typed.textContent) {
    this.typed.textContent = '';
    this.log.append(h('p', { className: 'l-said' }, h('b', { textContent: `${this.look.prompt} ` }), h('span', { textContent: text })));
  }

  busy() { this.doing = line(this.look.busy, 'l-busy'); this.log.append(this.doing); }
  reply(text) { this.doing?.remove(); this.log.append(line(`${this.look.bullet} ${text}`)); }
  ask(text) {
    this.doing?.remove();
    this.el.classList.add('choosing');
    this.question = h('div', { className: 'l-ask' }, line(text), line(`${this.look.prompt} 1. Yes`, 'l-pick'), line('  2. No', 'dim'));
    this.log.append(this.question);
  }

  answered(text) { this.question.remove(); this.el.classList.remove('choosing'); this.reply(text); }
}
