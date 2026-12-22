# Ion: run the user's own .zshrc, then attach Ion to claude in this shell.
ZDOTDIR="${ION_USER_ZDOTDIR:-$HOME}"
[[ "$HISTFILE" == "$ION_SHELL_DIR/"* ]] && HISTFILE="$ZDOTDIR/.zsh_history" # /etc/zshrc derives it from ZDOTDIR
[[ -r "$ZDOTDIR/.zshrc" ]] && source "$ZDOTDIR/.zshrc"

# Keep whatever the user's `claude` is (alias, function or program) and call it with Ion attached.
if (( ${+aliases[claude]} )); then
  functions[_ion_claude]="${aliases[claude]/#claude/command claude} \"\$@\""
  unalias claude
elif (( ${+functions[claude]} )); then
  functions[_ion_claude]="${functions[claude]}"
else
  functions[_ion_claude]='command claude "$@"'
fi
source "$ION_SHELL_DIR/claude.sh"

# Tell Ion which folder this shell is in.
_ion_cwd() { printf '\e]7;%s\a' "$PWD" }
autoload -Uz add-zsh-hook && add-zsh-hook chpwd _ion_cwd
_ion_cwd
[[ -o login ]] && ZDOTDIR="$ION_SHELL_DIR" # .zlogin still has to run
