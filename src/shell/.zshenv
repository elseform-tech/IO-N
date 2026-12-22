# Ion: run the user's own .zshenv as if ZDOTDIR had never been changed.
ZDOTDIR="${ION_USER_ZDOTDIR:-$HOME}"
[[ -r "$ZDOTDIR/.zshenv" ]] && source "$ZDOTDIR/.zshenv"
export ION_USER_ZDOTDIR="$ZDOTDIR" # their .zshenv may have moved it
ZDOTDIR="$ION_SHELL_DIR"
