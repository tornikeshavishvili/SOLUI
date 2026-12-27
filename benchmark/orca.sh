#!/usr/bin/env bash
set -euo pipefail

mkdir -p .solui
workspace="$(mktemp -d "$PWD/.solui/orca-XXXXXX")"
export XDG_RUNTIME_DIR="$workspace/runtime"
export XDG_CONFIG_HOME="$workspace/config"
export XDG_DATA_HOME="$workspace/data"
export ACCESSIBILITY_ENABLED=1
export GTK_MODULES=gail:atk-bridge
export LC_ALL=C.UTF-8
mkdir -m 700 "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$workspace/prefs"
if command -v dpkg-query >/dev/null 2>&1; then
  export SOLUI_ORCA_VERSION="$(dpkg-query -W -f='${Version}' orca)"
fi

# Keep automatic page reading from competing with focus and live-region checks.
if [[ "$(gsettings list-relocatable-schemas)" == *org.gnome.Orca.Document* ]]; then
  dbus-update-activation-environment XDG_RUNTIME_DIR XDG_CONFIG_HOME XDG_DATA_HOME
  gsettings set org.gnome.Orca.Document:/org/gnome/orca/default/document/ say-all-on-load false
  gsettings set org.gnome.Orca.Document:/org/gnome/orca/default/document/ page-summary-on-load false
  preferences=()
  if [[ "${GITHUB_ACTIONS:-}" == true ]]; then preferences+=(--replace); fi
else
  preferences=(--user-prefs="$workspace/prefs")
  cat >"$workspace/prefs/user-settings.conf" <<'JSON'
{
  "general": { "sayAllOnLoad": false, "pageSummaryOnLoad": false },
  "profiles": { "default": { "profile": ["Default", "default"] } },
  "pronunciations": {},
  "keybindings": {}
}
JSON
fi

pulseaudio --start --exit-idle-time=-1
openbox >"$workspace/openbox.log" 2>&1 &
manager=$!
# Orca uses a buffered Python file for --debug-file. A terminal line-buffers
# those writes so a quiet period cannot hide an announcement from the audit.
printf -v reader_command '%q ' exec orca "${preferences[@]}" --debug-file=/dev/stderr
SHELL=/bin/bash script --quiet --flush --return --command "$reader_command" \
  --log-out "$workspace/speech.log" >/dev/null 2>"$workspace/orca.log" &
reader=$!
trap 'kill "$reader" "$manager" 2>/dev/null || true; pulseaudio --kill || true' EXIT

if ! timeout --kill-after=10s 240s node benchmark/screen-reader.mjs "$workspace"; then
  if ! kill -0 "$reader" 2>/dev/null; then
    tail -n 15 "$workspace/speech.log" "$workspace/orca.log"
  fi
  exit 1
fi
