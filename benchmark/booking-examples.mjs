// The same one-field museum-pass example used in the SOLUI guide.
export const browserExamples = {
  "html-css-js": {
    html: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Museum pass</title><link rel="stylesheet" href="./app.css">' +
      '<nav aria-label="Pass pages"><a href="#request">Request</a> <a href="#details">Details</a></nav>' +
      '<main id="request" tabindex="-1"><h1>Get a museum pass</h1><p>Enter your first name.</p>' +
      '<form><label>First name <input name="guest" required></label><button type="submit">Get pass</button></form></main>' +
      '<main id="details" tabindex="-1" hidden><h1>Your pass</h1><p role="status"></p><a href="#request">Return</a></main>' +
      '<script src="./app.js" defer></script>',
    css: "body{margin:1rem;font:1rem system-ui;color:#202124;background:#fff}main,nav{max-width:36rem;margin:auto}" +
      "form,label{display:grid;gap:.5rem}input,button{max-width:100%;font:inherit;margin-block:.35rem}" +
      "button{background:#174c92;color:#fff}a{color:#174c92}p{overflow-wrap:anywhere}",
    js: "const request = document.querySelector('main#request');const details = document.querySelector('main#details');" +
      "function show(){const active=location.hash==='#details';request.hidden=active;details.hidden=!active;}" +
      "window.addEventListener('hashchange',()=>{show();(details.hidden?request:details).focus();});show();" +
      "document.querySelector('form').addEventListener('submit',event=>{event.preventDefault();" +
      "details.querySelector('[role=status]').textContent=new FormData(event.currentTarget).get('guest');location.hash='details';});",
  },
  "react-mui": {
    jsx: `import React, {useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {Box,Button,Container,Link,Stack,TextField,Typography} from "@mui/material";
function App(){
  const [showPass,setShowPass]=useState(location.hash==="#details");
  const [name,setName]=useState("");
  useEffect(()=>{
    const route=()=>setShowPass(location.hash==="#details");
    window.addEventListener("hashchange",route);
    return ()=>window.removeEventListener("hashchange",route);
  },[]);
  useEffect(()=>{if(location.hash)document.getElementById(showPass?"details":"request").focus();},[showPass]);
  return <Container maxWidth="sm" sx={{py:2}}>
    <Stack component="nav" direction="row" spacing={2} aria-label="Pass pages">
      <Link href="#request">Request</Link><Link href="#details">Details</Link>
    </Stack>
    <Box component="main" id="request" tabIndex={-1} hidden={showPass}>
      <Typography component="h1" variant="h4">Get a museum pass</Typography>
      <p>Enter your first name.</p>
      <Stack component="form" spacing={2} onSubmit={event=>{
        event.preventDefault();
        setName(new FormData(event.currentTarget).get("guest"));
        location.hash="details";
      }}>
        <TextField name="guest" label="First name" required/>
        <Button type="submit" variant="contained">Get pass</Button>
      </Stack>
    </Box>
    <Box component="main" id="details" tabIndex={-1} hidden={!showPass}>
      <Typography component="h1" variant="h4">Your pass</Typography><p role="status">{name}</p>
      <Link href="#request">Return</Link>
    </Box>
  </Container>;
}
createRoot(document.getElementById("root")).render(<App/>);`,
  },
};

export const separateLabelExample = {
  jsx: browserExamples["react-mui"].jsx
    .replace("Container,Link,Stack,TextField,Typography", "Container,Link,OutlinedInput,Stack,Typography")
    .replace('<TextField name="guest" label="First name" required/>',
      '<Stack spacing={0.5}><Typography component="label" htmlFor="guest">First name</Typography>' +
      '<OutlinedInput id="guest" name="guest" required /></Stack>'),
};

export const explicitDocumentExample = {
  ...browserExamples["html-css-js"],
  html: browserExamples["html-css-js"].html
    .replace('<html lang="en"><meta', '<html lang="en"><head><meta')
    .replace('<nav aria-label', '</head><body><nav aria-label')
    .concat('</body></html>'),
};

export const calendarValidationExample = String.raw`function checkCalendarField(field) {
  const value = field.value;
  const time = Date.parse(value + "T00:00:00Z");
  const iso = Number.isFinite(time) && new Date(time).toISOString().slice(0, 10);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(value) && Number(value.slice(0, 4)) > 0 && iso === value;
  field.setCustomValidity(field.type === "date" || !value || valid ? "" : "Enter a valid date (YYYY-MM-DD).");
}`;
