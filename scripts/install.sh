#!/bin/sh
# Installs or updates Ion on macOS or Linux:
#   curl -fsSL https://raw.githubusercontent.com/elseform-tech/IO-N/main/scripts/install.sh | sh
# For the nightly build, put `-s nightly` after sh. Everything comes from the project's GitHub releases and is checked
# against their list of checksums.
set -eu
repo=https://github.com/elseform-tech/IO-N

say() { printf '%s\n' "$*"; }
fail() { say "ion: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null || fail "this needs $1"; }

main() {
  need curl
  case ${1-} in
    '') tag=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$repo/releases/latest") && tag=${tag##*/} ;;
    nightly) tag=$(curl -fsSL "$repo/releases.atom" | sed -n 's|.*/releases/tag/\(v[^"]*-nightly[^"]*\)".*|\1|p' | head -1) ;;
    v*) tag=$1 ;;
    *) fail "unknown version $1" ;;
  esac
  case ${tag-} in v[0-9]*) ;; *) fail 'no release was found' ;; esac
  dir=$(mktemp -d)
  trap 'rm -rf "$dir"' EXIT
  trap 'exit 1' INT TERM
  case $(uname -s) in Darwin) mac ;; Linux) linux ;; *) fail 'Ion runs on macOS and Linux' ;; esac
}

# fetch <file>: gets one file of the release, and checks it.
fetch() {
  say "Downloading $1"
  curl -fL --progress-bar -o "$dir/$1" "$repo/releases/download/$tag/$1"
  curl -fsSL -o "$dir/sums" "$repo/releases/download/$tag/SHA256SUMS"
  sum=$( (sha256sum "$dir/$1" 2>/dev/null || shasum -a 256 "$dir/$1") | cut -d' ' -f1)
  grep -q "^$sum  $1\$" "$dir/sums" || fail "$1 is not the file that was released, so it was not installed"
}

mac() {
  # Under Rosetta uname says x86_64 on an Apple chip.
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then arch=arm64; else arch=x64; fi
  fetch "Ion-${tag#v}-mac-$arch.zip"
  to=/Applications; [ -w $to ] || { to=$HOME/Applications; mkdir -p "$to"; }
  if pgrep -f "^$to/Ion.app/Contents/MacOS/Ion" >/dev/null; then fail 'Ion is open. Quit it first, or use its own Relaunch to update'; fi
  ditto -xk "$dir/Ion-${tag#v}-mac-$arch.zip" "$dir/new"
  codesign --verify --deep --strict "$dir/new/Ion.app" || fail 'the app is damaged, so it was not installed'
  rm -rf "$to/Ion.app"
  mv "$dir/new/Ion.app" "$to/Ion.app"
  say "Ion ${tag#v} is in $to"
  [ -n "${ION_NO_OPEN-}" ] || open "$to/Ion.app"
}

linux() {
  case $(uname -m) in
    x86_64) deb=amd64; image=x86_64 ;;
    aarch64|arm64) deb=arm64; image=arm64 ;;
    *) fail "there is no Ion for $(uname -m)" ;;
  esac
  if command -v apt-get >/dev/null; then
    fetch "Ion-${tag#v}-linux-$deb.deb"
    chmod 755 "$dir"; chmod 644 "$dir"/*.deb # apt reads it as a user of its own
    if [ "$(id -u)" = 0 ]; then sudo=; else need sudo; sudo=sudo; say 'Installing a package needs your password'; fi
    $sudo apt-get install -y --allow-downgrades "$dir/Ion-${tag#v}-linux-$deb.deb"
    say 'Ion is with your other apps'
  else
    fetch "Ion-${tag#v}-linux-$image.AppImage"
    mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications"
    chmod +x "$dir"/*.AppImage
    mv "$dir/Ion-${tag#v}-linux-$image.AppImage" "$HOME/.local/bin/Ion.AppImage" # without a version, as it updates itself
    printf '[Desktop Entry]\nType=Application\nName=Ion\nComment=A tiling workspace for coding agents\nExec="%s" %%U\nCategories=Development;\n' "$HOME/.local/bin/Ion.AppImage" > "$HOME/.local/share/applications/ion-workspace.desktop"
    say "Ion is with your other apps, and in $HOME/.local/bin/Ion.AppImage"
  fi
}

main "$@" # last, so that half a download does nothing
