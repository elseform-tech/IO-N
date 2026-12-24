// How a Mac build is signed. With ION_CERT (a .p12, in base64) and ION_CERT_PASSWORD it is Ion's private certificate, which
// macOS uses to tell that an update comes from the same place. Without them the build only runs on its own: it cannot update.
// docs/releasing.md explains the certificate, and how to move to one from Apple.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { signAsync } from '@electron/osx-sign';

export default async function sign(options) {
  const { ION_CERT, ION_CERT_PASSWORD = '', HOME } = process.env;
  if (!ION_CERT) return signAsync(options);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ion-sign-'));
  const keychain = path.join(dir, 'ion.keychain-db');
  const security = (...args) => execFileSync('security', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    // codesign looks only through the list of keychains, which is kept in the home folder. With another one for the
    // moment, nothing of the user's is changed.
    process.env.HOME = dir;
    fs.mkdirSync(path.join(dir, 'Library/Preferences'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'ion.p12'), Buffer.from(ION_CERT, 'base64'), { mode: 0o600 });
    security('create-keychain', '-p', 'ion', keychain);
    security('set-keychain-settings', keychain); // never locks by itself
    security('unlock-keychain', '-p', 'ion', keychain);
    security('import', path.join(dir, 'ion.p12'), '-k', keychain, '-P', ION_CERT_PASSWORD, '-T', '/usr/bin/codesign');
    security('set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', 'ion', keychain);
    security('list-keychains', '-d', 'user', '-s', keychain);
    const identity = /\b[0-9A-F]{40}\b/.exec(security('find-identity', '-p', 'codesigning', keychain))?.[0];
    if (!identity) throw new Error('ION_CERT holds no certificate for signing code');
    const { optionsForFile } = options;
    // Apple's clock is only for Apple's certificates.
    return await signAsync({ ...options, identity, keychain, optionsForFile: (file) => ({ ...optionsForFile?.(file), timestamp: 'none' }) });
  } catch (e) {
    throw new Error(`Signing failed: ${String(e.stderr || e.message).trim().split('\n').at(-1)}`); // the command itself would show the password
  } finally {
    process.env.HOME = HOME;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
