# Shared by zsh and bash. _ion_claude is the user's own claude.
claude() {
  case "$1" in
    # Subcommands such as `claude mcp list` do not take session flags.
    accept-program|agents|attach|auth|auto-mode|doctor|gateway|import|install|logs|mcp|plugin|plugins|purge|respawn|rm|setup-token|stop|kill|ultrareview|update|upgrade) _ion_claude "$@" ;;
    *) _ion_claude "--mcp-config=$ION_MCP" "--settings=$ION_SETTINGS" "--add-dir=$ION_AGENT" "--allowedTools=$ION_TOOLS" "$@" ;;
  esac
}
