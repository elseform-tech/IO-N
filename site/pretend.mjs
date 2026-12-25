// Ion's side of the conversation with an app, answered here with made-up numbers. The app's side is Ion's own.
const MB = 1024;
const page = 16384;
const near = (v, by) => v + (Math.random() - 0.5) * by;
const PROGRAMS = [['Browser', 9, 3900], ['Editor', 14, 2700], ['Claude', 6, 1400], ['Ion', 4, 900], ['Music', 2, 640], ['Photos', 1, 820], ['Mail', 0.4, 480], ['Calendar', 0.2, 210], ['Notes', 0.1, 180]];

let wave = 0;
let bytes = 4e9;
const cpu = () => { wave += 0.32; return `CPU usage: 20% user, 9% sys, ${near(68 - 20 * Math.sin(wave) * Math.sin(wave * 0.37), 9).toFixed(2)}% idle`; };
const readings = {
  spec: () => '25769803776\n10',
  mem: () => `Mach Virtual Memory Statistics: (page size of ${page} bytes)\nAnonymous pages: ${Math.round(near(690000, 9000))}.\nPages purgeable: 9000.\nPages wired down: 150000.\nPages occupied by compressor: 90000.`,
  procs: () => PROGRAMS.map(([name, load, size]) => `${near(load, load / 2).toFixed(1)} ${size * MB} ${name}`).join('\n'),
  net: () => { bytes += near(3.4e6, 2e6); return `en0 1500 <Link#4> 00:00:00:00:00:00 1 0 ${Math.round(bytes)} 1 0 90000000 0`; },
  disk: () => 'Filesystem 1024-blocks Used Available Capacity\n/dev/disk3s5 971350180 540000000 402000000 58% /System/Volumes/Data',
  power: () => "Now drawing from 'Battery Power'\n -InternalBattery-0 82%; discharging; 6:10 remaining present: true",
  cpu,
};

/** A day and time as Claude Code writes it. */
function at(ms) {
  const d = new Date(ms);
  const day = d.toLocaleString('en-US', { month: 'short', day: 'numeric' });
  return `${day}, ${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}${d.getHours() < 12 ? 'am' : 'pm'}`;
}
const HOUR = 3600_000;
const quota = () => JSON.stringify({ result: [
  `Current session: 38% used, resets ${at(Date.now() + 2.6 * HOUR)}`,
  `Current week (all models): 24% used, resets ${at(Date.now() + 101 * HOUR)}`,
].join('\n') });

/** Answers one app until told to stop. What it saves is kept only while the page is open. */
const kept = {};
export function serveApp(frame, name, touched) {
  const timers = [];
  const post = (m) => frame.contentWindow?.postMessage(m, '*');
  const feed = (feedId, data) => post({ type: 'feed', feedId, data });
  const begin = () => {
    if (name === 'quota') feed('usage', JSON.parse(quota()));
    if (name !== 'load') return;
    for (const id of Object.keys(readings)) feed(id, readings[id]());
    for (let i = 0; i < 90; i += 1) feed('cpu', cpu());
    for (const [id, ms] of [['cpu', 2000], ['mem', 4000], ['procs', 4000], ['net', 2000]]) timers.push(setInterval(() => feed(id, readings[id]()), ms));
  };
  const hear = ({ source, data }) => {
    if (source !== frame.contentWindow || !data) return;
    if (data.type === 'ready') begin();
    if (data.type === 'focus') touched();
    if (data.type !== 'ask') return;
    const key = `${name}/${data.params?.name}`;
    if (data.what === 'save') kept[key] = data.params.value;
    post({ type: 'answer', pass: 'site', n: data.n, value: data.what === 'load' ? kept[key] ?? null : null });
  };
  addEventListener('message', hear);
  return () => { removeEventListener('message', hear); timers.forEach(clearInterval); };
}
