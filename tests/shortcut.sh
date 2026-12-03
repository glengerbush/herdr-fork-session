#!/bin/sh
# Run in Herdr Desktop with the updated mod and keybinding installed.
# The shipped main layout has no fork-session header to receive mod commands.
set -eu
layout=$(herdr-app status | jq -r .layout)
[ "$layout" = main ] || { echo "Select the stock main layout to run this check." >&2; exit 2; }
binding=$(jq -er '.terminal["cmd-shift-s"]' "${HERDR_APP_HOME:-$HOME/.config/herdr-app}/keys.json")
tab=$(herdr-app do tab.new --name "Shortcut smoke test" | jq -er .tab)
trap 'herdr-app do tab.close --id "$tab" --confirmed true >/dev/null' EXIT
herdr-app do "$binding"
# A plain shell should dismiss the shortcut without opening a side chat.
for attempt in 1 2 3 4 5 6 7 8 9 10; do
  if herdr-app status | jq -e '(.overlays | index("fork-session")) == null' >/dev/null; then
    herdr-app ls | jq -e --arg tab "$tab" '[.spaces[].tabs[] | select(.id == $tab) | .terminals | length] == [1]' >/dev/null
    exit 0
  fi
  sleep 0.2
done
exit 1
