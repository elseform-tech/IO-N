# Ion: run the user's own .zshrc, then attach Ion to the agents in this shell.
_ion_key=$ION_KEY; unset ION_KEY # proves to the tile that a message is from here; programs never see it
ZDOTDIR="${ION_USER_ZDOTDIR:-$HOME}"
[[ "$HISTFILE" == "$ION_SHELL_DIR/"* ]] && HISTFILE="$ZDOTDIR/.zsh_history" # /etc/zshrc derives it from ZDOTDIR
[[ -r "$ZDOTDIR/.zshrc" ]] && source "$ZDOTDIR/.zshrc"

# Keep whatever each command is for the user (alias, function or program) and call it with Ion attached.
for _ion_n in ${=ION_AGENT_IDS}; do
  if (( ${+aliases[$_ion_n]} )); then
    functions[_ion_$_ion_n]="${aliases[$_ion_n]/#$_ion_n/command $_ion_n} \"\$@\""
    unalias $_ion_n
  elif (( ${+functions[$_ion_n]} )); then
    functions[_ion_$_ion_n]="${functions[$_ion_n]}"
  else
    functions[_ion_$_ion_n]="command $_ion_n \"\$@\""
  fi
done
unset _ion_n
source "$ION_SHELL_DIR/agents.sh"

# Tell Ion which folder this shell is in.
_ion_cwd() { printf '\e]7;%s;%s\a' "$_ion_key" "$PWD" }
autoload -Uz add-zsh-hook && add-zsh-hook chpwd _ion_cwd && add-zsh-hook precmd _ion_back
_ion_cwd
[[ -o login ]] && ZDOTDIR="$ION_SHELL_DIR" # .zlogin still has to run
