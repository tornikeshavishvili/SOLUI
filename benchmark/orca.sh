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

# Keep automatic page reading from competing with focus and live-region checks.
cat >"$workspace/prefs/user-settings.conf" <<'JSON'
{
  "general": { "sayAllOnLoad": false },
  "profiles": { "default": { "profile": ["Default", "default"] } },
  "pronunciations": {},
  "keybindings": {}
}
JSON

pulseaudio --start --exit-idle-time=-1
openbox >"$workspace/openbox.log" 2>&1 &
manager=$!
orca --user-prefs="$workspace/prefs" --debug-file="$workspace/speech.log" >"$workspace/orca.log" 2>&1 &
reader=$!
trap 'kill "$reader" "$manager" 2>/dev/null || true; pulseaudio --kill || true' EXIT

if ! node benchmark/screen-reader.mjs "$workspace"; then
  tail -n 15 "$workspace/orca.log"
  exit 1
fi
