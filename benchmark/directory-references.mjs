import { directoryCopy as copy } from "./directory-case.mjs";

export function directoryReferences(description, explicitContrast = false, persistentStatus = false, canonicalService = false) {
  return {
    solui: {
      source: [
        'app directory "' + copy.title + '" version=1 lang=ar dir=rtl {',
        '  state status value=idle; state busy value=false; state problem value=""; collection people {}',
        (canonicalService
          ? '  service directorySearch status=status result=people busy=busy feedback=problem loadingMessage="' + copy.loading +
            '" emptyMessage="' + copy.empty + '" failure="' + copy.error + '";'
          : '  service directorySearch status=status busy=busy ' + (persistentStatus
            ? 'feedback=problem loadingMessage="' + copy.loading + '" emptyMessage="' + copy.empty + '"'
            : 'error=problem') + ' result=people failure="' + copy.error + '";'),
        '  action lookup { request directorySearch q="$form.term"; }',
        '  page home "' + copy.title + '" {',
        '    heading title "' + copy.title + '"; text description "' + description + '";',
        '    form search action=lookup { input term "' + copy.field + '" type=search required=true;',
        '      button submit "' + copy.submit + '" submit=true disabledWhen=busy; }',
        ...(persistentStatus ? ['    text feedbackText bind=problem live=true;'] : [
          '    when waiting state=status equals=loading { text loadMessage "' + copy.loading + '" live=true; }',
          '    when invalid state=status equals=error { text errorMessage bind=problem live=true; }',
          '    when noResults state=status equals=empty { text emptyMessage "' + copy.empty + '" live=true; }',
        ]),
        '    when ready state=status equals=success { repeat results collection=people {',
        '      card person { heading name field=name level=2; text team field=team; } } }',
        '  }',
        '}',
      ].join("\n"),
      host: 'window.solui.provide("directorySearch", ["q"], async ({q}, signal) => {' +
        'const response = await fetch("/api/directory?" + new URLSearchParams({q}), {signal});' +
        'if (!response.ok) throw new Error("Search failed"); return response.json(); });',
    },
    "html-css-js": {
      html: '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>' + copy.title + '</title><link rel="stylesheet" href="./app.css"></head><body><main>' +
        '<h1>' + copy.title + '</h1><p>' + description + '</p>' +
        '<form><label for="query">' + copy.field + '</label><input type="search" id="query" name="q" required>' +
        '<button type="submit">' + copy.submit + '</button></form><p role="status"></p><div id="results"></div></main>' +
        '<script src="./app.js" defer></script></body></html>',
      css: "body{font:1rem system-ui;color:#201b24;background:#fff;margin:0}main{max-width:40rem;margin:auto;padding:1.5rem}" +
        "form{display:grid;gap:.75rem}input,button{font:inherit;padding:.75rem}button{color:#fff;background:#40356c;border:0;border-radius:.5rem}" +
        "button:disabled{opacity:.8}article{border:1px solid #8d8798;border-radius:.5rem;padding:1rem;margin-block:.75rem}" +
        "article h2{margin:0}article p{margin-block:.5rem 0}",
      js: [
        'const form = document.querySelector("form");',
        'const status = document.querySelector("[role=status]");',
        'const results = document.getElementById("results");',
        'const button = form.querySelector("button");',
        'form.addEventListener("submit", async event => {',
        '  event.preventDefault(); if (button.disabled) return;',
        '  button.disabled = true; results.replaceChildren(); status.textContent = ' + JSON.stringify(copy.loading) + ';',
        '  const q = new FormData(form).get("q");',
        '  try {',
        '    const response = await fetch("/api/directory?" + new URLSearchParams({q}));',
        '    if (!response.ok) throw new Error("Search failed");',
        '    const rows = await response.json();',
        '    status.textContent = rows.length ? "" : ' + JSON.stringify(copy.empty) + ';',
        '    for (const {fields} of rows) {',
        '      const card = document.createElement("article");',
        '      const name = document.createElement("h2"); name.textContent = fields.name;',
        '      const team = document.createElement("p"); team.textContent = fields.team;',
        '      card.append(name, team); results.append(card);',
        '    }',
        '  } catch { status.textContent = ' + JSON.stringify(copy.error) + '; }',
        '  finally { button.disabled = false; }',
        '});',
      ].join("\n"),
    },
    "react-mui": {
      jsx: [
        'import React, {useState} from "react";',
        'import {createRoot} from "react-dom/client";',
        'import {Box, Button, Container, OutlinedInput, Paper, Stack, Typography' + (explicitContrast ? ', CssBaseline' : '') + '} from "@mui/material";',
        'document.documentElement.lang = "ar"; document.documentElement.dir = "rtl";',
        'function App() {',
        '  const [busy, setBusy] = useState(false);',
        '  const [status, setStatus] = useState("");',
        '  const [rows, setRows] = useState([]);',
        '  async function search(event) {',
        '    event.preventDefault(); if (busy) return;',
        '    const q = new FormData(event.currentTarget).get("q");',
        '    setBusy(true); setRows([]); setStatus("' + copy.loading + '");',
        '    try {',
        '      const response = await fetch("/api/directory?" + new URLSearchParams({q}));',
        '      if (!response.ok) throw new Error("Search failed");',
        '      const matches = await response.json();',
        '      setRows(matches); setStatus(matches.length ? "" : "' + copy.empty + '");',
        '    } catch { setStatus("' + copy.error + '"); }',
        '    finally { setBusy(false); }',
        '  }',
        '  return <Container component="main" maxWidth="sm" sx={{py: 3}}>',
        '    <Typography variant="h4" component="h1">' + copy.title + '</Typography><p>' + description + '</p>',
        '    <Stack component="form" onSubmit={search} spacing={1}>',
        '      <Typography component="label" htmlFor="query">' + copy.field + '</Typography>',
        '      <OutlinedInput id="query" type="search" name="q" required />',
        '      <Button variant="contained" type="submit" disabled={busy}>' + copy.submit + '</Button>',
        '    </Stack>',
        '    <Box component="p" role="status">{status}</Box>',
        '    <Stack spacing={1}>{rows.map(({key, fields}) => <Paper component="article" variant="outlined" key={key} sx={{p: 2}}>',
        '      <Typography component="h2" variant="h6">{fields.name}</Typography><Typography>{fields.team}</Typography>',
        '    </Paper>)}</Stack>',
        '  </Container>;',
        '}',
        'createRoot(document.getElementById("root")).render(' + (explicitContrast ? '<><CssBaseline/><App/></>' : '<App/>') + ');',
      ].join("\n"),
    },
  };
}

export function catalogueExamples(explicitContrast, persistentStatus, canonicalService) {
  const description = "Suche nach einem Ausstellungsstück oder einem Saal.";
  const substitutions = [
    [copy.title, "Museumskatalog"],
    [copy.description, description],
    [copy.field, "Stück oder Saal"],
    [copy.loading, "Suche läuft…"],
    [copy.error, "Die Suche ist fehlgeschlagen. Versuchen Sie es erneut."],
    [copy.empty, "Keine Stücke gefunden."],
    [copy.submit, "Suchen"],
    ["/api/directory", "/api/catalogue"],
    ["lang=ar dir=rtl", "lang=de dir=ltr"],
    ['lang="ar" dir="rtl"', 'lang="de" dir="ltr"'],
    ['lang = "ar"', 'lang = "de"'],
    ['dir = "rtl"', 'dir = "ltr"'],
  ];
  return Object.fromEntries(Object.entries(directoryReferences(copy.description, explicitContrast, persistentStatus, canonicalService)).map(([stack, artifact]) =>
    [stack, Object.fromEntries(Object.entries(artifact).map(([field, source]) =>
      [field, substitutions.reduce((text, [from, to]) => text.replaceAll(from, to), source)]))]));
}
