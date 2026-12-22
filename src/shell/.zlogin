# Ion: run the user's own .zlogin as if ZDOTDIR had never been changed.
ZDOTDIR="${ION_USER_ZDOTDIR:-$HOME}"
[[ -r "$ZDOTDIR/.zlogin" ]] && source "$ZDOTDIR/.zlogin"
[[ "$ZDOTDIR" == "$HOME" ]] && unset ZDOTDIR
