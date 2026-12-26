# Releasing Ion

`.github/workflows/release.yml` builds, tries and publishes. Nobody builds a release on their own computer.

## A version

1. In a pull request, raise `version` in `package.json` (`npm version 0.2.0 --no-git-tag-version`), and merge it.
2. Tag it on `main`: `git tag v0.2.0 && git push origin v0.2.0`.

Installed copies find it within six hours. The website needs nothing: each download is also published under a name without
the version, such as `Ion-mac-arm64.dmg`, and `releases/latest/download/<name>` always leads to the newest. Keep those names.

## Nightly

Each night, if `main` has changed, `0.2.1-nightly.<date>` is published as a pre-release, and the last seven are kept.
`gh workflow run release.yml` makes one now. Its number lies between the last version and the next. Nightly copies follow
only nightly ones, and the others never see them.

## What is tried first

Nothing is published unless all of this works on new computers, without Claude Code or Codex, on macOS (Apple and Intel
chips) and Ubuntu (deb and AppImage):

- `test/release/move.mjs`: opened from the dmg, Ion moves itself to Applications.
- `test/release/first-run.mjs`: both agents are installed with their real installers, up to signing in, then a project
  is made and Claude Code runs in it.
- `test/release/update.mjs`: Ion fetches a newer build, shows how far it is, installs
  nothing when closed, and relaunches as the new one when that is pressed.

Signing in to an agent needs an account, so that is tried by hand. The pictures taken are kept with each run.

## Signing

Mac builds are signed with a certificate of our own, *Ion Private Signing*. Apple does not know it, so the first opening of a
downloaded dmg has to be allowed by hand. What it does give: macOS accepts an update only if the same certificate signed
it, and what the user allowed Ion, such as its key in the keychain, outlasts updates.

It is in the secrets `ION_CERT` (the `.p12`, in base64) and `ION_CERT_PASSWORD` of the environment `release`, which only `main`
and version tags can use; a pull request is signed with a certificate made for that run. GitHub never shows a secret again, so
**keep a copy elsewhere**: without it, installed Macs can take no further update and Ion has to be installed anew.

**Moving to a certificate from Apple** needs a version in between, as installed copies accept only what the present one signed:

1. Still signing with the present certificate, publish a version whose designated requirement also allows Apple's: in
   `scripts/sign.mjs`, pass `requirements` with
   `designated => identifier "dev.ion.workspace" and (certificate leaf = H"<present>" or (anchor apple generic and certificate leaf[subject.OU] = "<team id>"))`.
2. Once most people have it, sign with Apple's certificate, turn on `hardenedRuntime` with its entitlements, and notarize.
   Whoever skipped the version in between installs Ion once more.

On Linux an update is checked against the checksum in the release, fetched over HTTPS.
