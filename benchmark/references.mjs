export function references(description) {
  return {
    solui: {
      source: 'app preferences "Preferences" version=1 { state saved value=""; action store { set saved from=name; } ' +
        'page home "Preferences" { heading heading "Preferences"; text description ' + JSON.stringify(description) + '; ' +
        'form form action=store { input name "Name" required=true; button save "Save" submit=true; } ' +
        'text result bind=saved live=true; } }',
    },
    "html-css-js": {
      html: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>Preferences</title><link rel="stylesheet" href="./app.css"><main><h1>Preferences</h1><p>' + description + '</p>' +
        '<form><label>Name<input name="name" required></label><button>Save</button></form><p role="status"></p></main>' +
        '<script src="./app.js" defer></script></html>',
      css: "body{font-family:system-ui,sans-serif;margin:1rem;color:#202027;background:#fff}main{max-width:36rem;margin:auto}" +
        "form,label{display:grid;gap:.5rem}button,input{font:inherit;padding:.6rem;max-width:100%}p{overflow-wrap:anywhere}",
      js: 'const form=document.querySelector("form");form.addEventListener("submit",event=>{' +
        'event.preventDefault();document.querySelector(\'[role="status"]\').textContent=new FormData(form).get("name")});',
    },
    "react-mui": {
      jsx: 'import React, { useState } from "react";import { createRoot } from "react-dom/client";' +
        'import { Box, Button, Container, TextField, Typography } from "@mui/material";' +
        'function App(){const [saved,setSaved]=useState("");return <Container component="main" maxWidth="sm" sx={{py:3}}>' +
        '<Typography component="h1" variant="h4">Preferences</Typography><p>' + description + '</p>' +
        '<Box component="form" sx={{display:"grid",gap:2}} onSubmit={event=>{event.preventDefault();' +
        'setSaved(new FormData(event.currentTarget).get("name"));}}><TextField label="Name" name="name" required />' +
        '<Button type="submit" variant="contained">Save</Button></Box><p role="status">{saved}</p></Container>}' +
        'createRoot(document.getElementById("root")).render(<App/>);',
    },
  };
}
