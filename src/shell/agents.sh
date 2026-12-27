# Shared by zsh and bash. _ion_claude and _ion_codex are the user's own commands.
# /ion comes as a plugin for the session: unlike --add-dir, that gives no access to a folder, so Claude need not ask.
# Ion is attached to one session at a time through flags and variables; no config file is ever changed.
# Tells the tile which agent is running in it, then that it has ended.
# It goes to the screen itself, so that `claude -p ... > file` keeps a clean file.
_ion_ran() { _ion_now=$1; { printf '\e]7777;%s;%s\a' "$_ion_key" "$1" > /dev/tty; } 2>/dev/null; }

# At a prompt the shell is in front, even if its agent was only suspended and never ended.
_ion_back() { [ -z "$_ion_now" ] || _ion_ran ''; }

# Installers put agents in ~/.local/bin, which a new computer does not look in. Last, so nothing of the user's is hidden.
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) PATH="$PATH:$HOME/.local/bin" ;; esac

claude() {
  local r
  case "$1" in
    # Subcommands such as `claude mcp list` do not take session flags.
    accept-program|agents|attach|auth|auto-mode|doctor|gateway|import|install|logs|mcp|plugin|plugins|purge|respawn|rm|setup-token|stop|kill|ultrareview|update|upgrade) _ion_claude "$@"; return ;;
  esac
  _ion_ran claude
  # An app's own thread may read the project but not change it. What its commands may write is in ION_SETTINGS: see limited in bridge.js.
  [ -n "$ION_THREAD" ] && set -- --strict-mcp-config --disallowedTools=Edit,Write,NotebookEdit "$@"
  _ion_claude "--mcp-config=$ION_MCP" "--settings=$ION_SETTINGS" "--plugin-dir=$ION_PLUGIN" "--allowedTools=$ION_TOOLS" "$@"
  r=$?
  _ion_ran ''
  return $r
}

# Whether Codex keeps to the limits given first in "$@": seven settings, each after a -c.
_ion_limits() { _ion_codex sandbox -P ion "${@:1:14}" -- /usr/bin/true >/dev/null 2>&1; }

codex() {
  local r
  case "$1" in
    # Subcommands other than resume and fork do not open a session.
    agents|exec|e|review|login|logout|mcp|plugin|app-server|remote-control|app|completion|update|doctor|sandbox|debug|queue|archive|delete|migrate-rollouts|migrate-nfs-db|unarchive|exec-server|features|help) _ion_codex "$@"; return ;;
  esac
  _ion_ran codex
  if [ -n "$ION_THREAD" ]; then
    # It may read, use the internet, and write in the scratch folder only. The internet goes through Codex's own filter:
    # without that, commands could also reach other programs on this computer, such as Docker, and change the project through them.
    set -- -c 'default_permissions="ion"' -c 'permissions.ion.extends=":read-only"' \
      -c "permissions.ion.filesystem={\"$ION_SCRATCH\"=\"write\",\"$HOME/.ssh\"=\"deny\",\"$HOME/.aws\"=\"deny\",\"$HOME/.gnupg\"=\"deny\"}" \
      -c 'permissions.ion.network.enabled=true' -c 'features.network_proxy=true' -c 'permissions.ion.network.allow_local_binding=false' \
      -c 'permissions.ion.network.domains={"*"="allow","localhost"="deny","127.0.0.1"="deny"}' "$@"
    # A Codex that does not know such limits would go by the user's own settings instead. Then it gets the older, tighter ones.
    _ion_limits "$@" || { shift 14; set -- -c 'sandbox_mode="read-only"' "$@"; }
    set -- -c 'approval_policy="never"' "$@"
    export TMPDIR="$ION_SCRATCH"
  fi
  # Ion's own tools need no asking, as with Claude: they open sandboxed apps, and any command an app wants still waits for you.
  _ion_codex -c 'mcp_servers.ion.default_tools_approval_mode="approve"' -c "mcp_servers.ion.command=\"$ION_NODE\"" -c "mcp_servers.ion.args=[\"$ION_MCP_SCRIPT\"]" \
    -c "mcp_servers.ion.env={ELECTRON_RUN_AS_NODE=\"1\",ION_SOCKET=\"$ION_SOCKET\",ION_TILE=\"$ION_TILE\",ION_THREAD=\"$ION_THREAD\"}" -c "$ION_CODEX_HOOKS" "$@"
  r=$?
  _ion_ran ''
  return $r
}
