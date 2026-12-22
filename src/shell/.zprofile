# Ion: run the user's own .zprofile as if ZDOTDIR had never been changed.
ZDOTDIR="${ION_USER_ZDOTDIR:-$HOME}"
[[ -r "$ZDOTDIR/.zprofile" ]] && source "$ZDOTDIR/.zprofile"
ZDOTDIR="$ION_SHELL_DIR"
