import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";

const directories = process.argv.slice(2);
if (!directories.length) throw new Error("Provide one or more Orca session directories containing findings.json, speech.log and audio.json.");

const checks = [
  "Grouped native date label",
  "Native Arabic date label",
  "Native localized status",
  "Arabic date label",
  "Arabic out-of-range status",
  "Arabic success status",
];

function millisecondsOfDay(time) {
  const [hours, minutes, seconds] = time.split(":").map(Number);
  return (hours * 3600 + minutes * 60 + seconds) * 1000;
}

async function report(directory) {
  const [findingsText, speech, audioText] = await Promise.all(
    ["findings.json", "speech.log", "audio.json"].map(file => readFile(join(directory, file), "utf8")),
  );
  const { distribution, engine, browser, screenReader, controls, references, probes, findings } = JSON.parse(findingsText);
  const lines = speech.split(/\r?\n/);
  const utterances = [];
  let current;
  for (const [index, line] of lines.entries()) {
    if (line.includes(" - SPEECH OUTPUT: ")) {
      const output = line.match(/^(\d\d:\d\d:\d\d\.\d+) - SPEECH OUTPUT: '(.+)'\s+\{(.*)\}$/u);
      current = undefined;
      if (!output) continue;
      const [, time, text, metadata] = output;
      current = { time, text, line: index + 1,
        voiceLanguage: metadata.match(/'lang': '([^']+)'/u)?.[1] ?? null,
        voiceName: metadata.match(/'name': '([^']+)'/u)?.[1] ?? null,
        dispatcherLanguage: null };
      utterances.push(current);
    }
    const language = line.match(/^\s+SD rate .*?, language (\S+)\s*$/u);
    if (current && language) {
      current.dispatcherLanguage = language[1];
      current.dispatcherLine = index + 1;
      current = undefined;
    }
  }
  const dayMs = 86_400_000;
  return {
    session: basename(directory), distribution, engine, browser, screenReader,
    capturedAudio: JSON.parse(audioText),
    checks: checks.map(check => {
      const observed = [...controls, ...references, ...(probes ?? []), ...findings].find(entry => entry.check === check);
      if (!observed) return { check, status: "not-audited" };
      const { attemptedAt, announced, latencyMs, expected, heard, browserEvidence } = observed;
      const matches = new RegExp(expected, "u");
      const started = Date.parse(attemptedAt) % dayMs;
      const observedUtterances = announced ? utterances.filter(utterance => {
        const elapsed = (millisecondsOfDay(utterance.time) - started + dayMs) % dayMs;
        return elapsed <= latencyMs + 1 && matches.test(utterance.text) && heard.includes(utterance.text);
      }) : [];
      const status = !announced ? "no-announcement"
        : observedUtterances.length && observedUtterances.every(utterance => utterance.dispatcherLanguage)
          ? "dispatcher-language-recorded" : "dispatcher-language-unverified";
      return { check, attemptedAt, status, browserEvidence, utterances: observedUtterances };
    }),
  };
}

const { GITHUB_SHA, GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
const run = GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_RUN_ID
  ? GITHUB_SERVER_URL + "/" + GITHUB_REPOSITORY + "/actions/runs/" + GITHUB_RUN_ID
  : undefined;
console.log(JSON.stringify({ commit: GITHUB_SHA, run, sessions: await Promise.all(directories.map(report)) }, null, 2));
