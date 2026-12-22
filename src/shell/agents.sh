# Shared by zsh and bash. _ion_claude, _ion_codex and _ion_opencode are the user's own commands.
# /ion comes as a plugin for the session: unlike --add-dir, that gives no access to a folder, so Claude need not ask.
# Ion is attached to one session at a time through flags and variables; no config file is ever changed.
claude() {
  case "$1" in
    # Subcommands such as `claude mcp list` do not take session flags.
    accept-program|agents|attach|auth|auto-mode|doctor|gateway|import|install|logs|mcp|plugin|plugins|purge|respawn|rm|setup-token|stop|kill|ultrareview|update|upgrade) _ion_claude "$@" ;;
    *) _ion_claude "--mcp-config=$ION_MCP" "--settings=$ION_SETTINGS" "--plugin-dir=$ION_PLUGIN" "--allowedTools=$ION_TOOLS" "$@" ;;
  esac
}

# Tells the tile which agent is running in it, then that it has ended.
_ion_ran() { printf '\e]7777;%s;%s\a' "$_ion_key" "$1"; }

codex() {
  local r
  case "$1" in
    ''|-*|resume|fork|*' '*) ;;
    *) _ion_codex "$@"; return ;;
  esac
  _ion_ran codex
  _ion_codex -c "mcp_servers.ion.command=\"$ION_NODE\"" -c "mcp_servers.ion.args=[\"$ION_MCP_SCRIPT\"]" \
    -c "mcp_servers.ion.env={ELECTRON_RUN_AS_NODE=\"1\",ION_SOCKET=\"$ION_SOCKET\",ION_TILE=\"$ION_TILE\"}" "$@"
  r=$?
  _ion_ran ''
  return $r
}

opencode() {
  local r
  case "$1" in
    ''|-*|.*|/*) ;;
    *) _ion_opencode "$@"; return ;;
  esac
  _ion_ran opencode
  OPENCODE_CONFIG_CONTENT="${OPENCODE_CONFIG_CONTENT:-$ION_OPENCODE}" _ion_opencode "$@"
  r=$?
  _ion_ran ''
  return $r
}
