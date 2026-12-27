#!/usr/bin/env bash
set -euo pipefail

mkdir -p .solui
workspace="$(mktemp -d "$PWD/.solui/orca-XXXXXX")"
printf 'Screen-reader evidence: %s\n' "$workspace"
export XDG_RUNTIME_DIR="$workspace/runtime"
export XDG_CONFIG_HOME="$workspace/config"
export XDG_DATA_HOME="$workspace/data"
unset PULSE_SERVER PULSE_RUNTIME_PATH PULSE_STATE_PATH PULSE_CLIENTCONFIG PULSE_COOKIE
export ACCESSIBILITY_ENABLED=1
export GTK_MODULES=gail:atk-bridge
export LC_ALL=C.UTF-8
export TZ=UTC
export SOLUI_ORCA_CAPTURE_AUDIO=1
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
export PULSE_SINK=solui_audit
pactl load-module module-null-sink sink_name="$PULSE_SINK" rate=16000 channels=1 >/dev/null
pactl set-default-sink "$PULSE_SINK"
parec --device="$PULSE_SINK.monitor" --raw --format=s16le --rate=16000 --channels=1 \
  >"$workspace/speech.pcm" 2>"$workspace/audio.log" &
recorder=$!
openbox >"$workspace/openbox.log" 2>&1 &
manager=$!
# Orca uses a buffered Python file for --debug-file. A terminal line-buffers
# those writes so a quiet period cannot hide an announcement from the audit.
printf -v reader_command '%q ' exec orca "${preferences[@]}" --debug-file=/dev/stderr
SHELL=/bin/bash script --quiet --flush --return --command "$reader_command" \
  --log-out "$workspace/speech.log" >/dev/null 2>"$workspace/orca.log" &
reader=$!
trap 'kill "$reader" "$manager" "$recorder" 2>/dev/null || true; pulseaudio --kill || true' EXIT

result=0
if timeout --kill-after=10s 240s node benchmark/screen-reader.mjs "$workspace"; then
  :
else
  result=$?
  if ! kill -0 "$reader" 2>/dev/null; then
    tail -n 15 "$workspace/speech.log" "$workspace/orca.log"
  fi
fi
sleep 1
kill "$recorder" 2>/dev/null || true
wait "$recorder" 2>/dev/null || true
python3 - "$workspace" <<'PY'
import json
import re
import struct
import sys
import wave
from pathlib import Path

directory = Path(sys.argv[1])
pcm = (directory / "speech.pcm").read_bytes()
sample_rate = 16000
peak = max((abs(sample) for sample, in struct.iter_unpack("<h", pcm)), default=0)

def write_wave(path, frames):
    with wave.open(str(path), "wb") as audio:
        audio.setparams((1, 2, sample_rate, 0, "NONE", "not compressed"))
        audio.writeframes(frames)

write_wave(directory / "speech.wav", pcm)
result = {"sampleRate": sample_rate, "samples": len(pcm) // 2, "peak": peak}
(directory / "audio.json").write_text(json.dumps(result) + "\n")
print(json.dumps(result))

findings = directory / "findings.json"
if findings.is_file():
    report = json.loads(findings.read_text(encoding="utf-8"))
    clips = []
    for section in ("controls", "probes", "findings"):
        for check in report.get(section, []):
            if "audio" not in check:
                continue
            start = check["audio"]["startSample"]
            end = check["audio"]["endSample"]
            if not 0 <= start < end <= result["samples"]:
                raise ValueError(f"Invalid audio sample range for {check['check']}")
            frames = pcm[start * 2 : end * 2]
            samples = [abs(sample) for sample, in struct.iter_unpack("<h", frames)]
            filename = f"{len(clips) + 1:02d}-{re.sub('[^a-z0-9]+', '-', check['check'].lower())}.wav"
            folder = directory / "audio-clips"
            folder.mkdir(exist_ok=True)
            write_wave(folder / filename, frames)
            clips.append({"check": check["check"], "file": f"audio-clips/{filename}",
                          "announced": check["announced"], "startSample": start, "endSample": end,
                          "peak": max(samples), "samplesAbove100": sum(sample >= 100 for sample in samples)})
    (directory / "audio-clips.json").write_text(json.dumps({"sampleRate": sample_rate, "clips": clips},
                                                          indent=2) + "\n")

if peak < 100:
    raise SystemExit("The screen-reader output monitor did not receive an audible signal.")
PY
if [[ -f "$workspace/findings.json" ]]; then
  node benchmark/orca-voice-routing.mjs "$workspace" >"$workspace/voice-routing.json"
fi
exit "$result"
