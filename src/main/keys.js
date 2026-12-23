// The user's API keys, one per app and site, encrypted with a key the system keeps for Ion.
// Nothing here is ever sent to a window, an app or an agent; net.js adds a key to a request as it leaves.
const fs = require('node:fs');
const path = require('node:path');

function openKeys(dir, safe) {
  const file = path.join(dir, 'keys.json');
  let kept = {}; // app -> site -> encrypted key
  const plain = new Map(); // what has been used or entered since Ion started
  try { kept = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  const write = () => fs.writeFileSync(file, JSON.stringify(kept), { mode: 0o600 });
  const name = (app, host) => `${app} ${host}`;
  return {
    /** Without unlocking it, which can make the system ask the user. */
    has: (app, host) => plain.has(name(app, host)) || !!(Object.hasOwn(kept, app) && kept[app][host]),
    get(app, host) {
      const known = plain.get(name(app, host));
      if (known) return known;
      const locked = Object.hasOwn(kept, app) && Object.hasOwn(kept[app], host) ? kept[app][host] : null;
      if (!locked) return null;
      try {
        const key = safe.decryptString(Buffer.from(locked, 'base64'));
        plain.set(name(app, host), key);
        return key;
      } catch { return null; } // the system did not give it up: the user is asked for the key again
    },
    set(app, host, key) {
      plain.set(name(app, host), key);
      if (!safe.isEncryptionAvailable()) return; // then only until Ion quits, rather than in the open
      (kept[app] ??= {})[host] = safe.encryptString(key).toString('base64');
      write();
    },
    /** Forgets an app's keys, other than for the sites given. */
    drop(app, but) {
      const gone = Object.keys(kept[app] ?? {}).filter((h) => !but.includes(h));
      for (const k of [...plain.keys()]) if (k.startsWith(`${app} `) && !but.includes(k.slice(app.length + 1))) plain.delete(k);
      if (!gone.length) return;
      for (const h of gone) delete kept[app][h];
      if (!Object.keys(kept[app]).length) delete kept[app];
      write();
    },
  };
}

module.exports = { openKeys };
