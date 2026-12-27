import { localizedParagraph } from "./booking-locale.mjs";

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

function prepareDateFallback(input) {
  if (input.type === "date") return;
  input.placeholder = "YYYY-MM-DD";
  input.setAttribute("aria-description", "Enter the date as YYYY-MM-DD");
  const validate = () => {
    const parts = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(input.value);
    let valid = input.value === "";
    if (parts) {
      const [year, month, day] = parts.slice(1).map(Number);
      const date = new Date(0);
      date.setUTCFullYear(year, month - 1, day);
      valid = year > 0 && date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    }
    input.setCustomValidity(valid ? "" : "Enter a valid date as YYYY-MM-DD.");
  };
  input.addEventListener("input", validate);
  input.addEventListener("change", validate);
  validate();
}

export function bookingReferences(description, notice, { focusPaint = false, dateFallback = false } = {}) {
  const dateFallbackSource = dateFallback ? prepareDateFallback.toString() + "\n" : "";
  return {
    solui: {
      source: 'app booking "Appointment desk" version=1 { state booked value=""; ' +
        'action book { set booked from=email; go receipt; } ' +
        'nav menu label="Appointment pages" { link bookingLink "Booking" to=booking; link receiptLink "Receipt" to=receipt; } ' +
        'page booking "Booking" { heading bookHeading "Book an appointment"; text description ' + JSON.stringify(description) + '; ' +
        (notice ? localizedParagraph("solui", notice) : "") +
        'form bookingForm action=book { input date "Appointment date" type=date required=true; ' +
        'input email "Email address" type=email required=true; button confirm "Confirm appointment" submit=true; } } ' +
        'page receipt "Receipt" { heading receiptHeading "Appointment receipt"; text result bind=booked live=true; ' +
        'link back "Back to booking" to=booking; } }',
    },
    "html-css-js": {
      html: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>Appointment desk</title><link rel="stylesheet" href="./app.css">' +
        '<nav aria-label="Appointment pages"><a href="#booking">Booking</a><a href="#receipt">Receipt</a></nav>' +
        '<main id="booking" tabindex="-1"><h1>Book an appointment</h1><p>' + description + '</p>' +
        (notice ? localizedParagraph("html-css-js", notice) : "") +
        '<form><label>Appointment date<input type="date" name="date" required></label>' +
        '<label>Email address<input type="email" name="email" required></label><button>Confirm appointment</button></form></main>' +
        '<main id="receipt" tabindex="-1" hidden><h1>Appointment receipt</h1><p role="status"></p>' +
        '<a href="#booking">Back to booking</a></main><script src="./app.js" defer></script></html>',
      css: "body{font-family:system-ui,sans-serif;margin:1rem;color:#252530;background:#fff}" +
        "main,nav{max-width:36rem;margin:auto}nav{display:flex;flex-wrap:wrap;gap:1rem;padding-block:.5rem}" +
        "form,label{display:grid;gap:.5rem}button,input{font:inherit;padding:.6rem;max-width:100%}" +
        "a{color:#34347e}p{overflow-wrap:anywhere}" + (focusPaint ? "main:focus-visible{outline-offset:3px}" : ""),
      js: dateFallbackSource + 'const pages=[...document.querySelectorAll("main")];function route(focus=false){' +
        'const active=location.hash==="#receipt"?"receipt":"booking";for(const page of pages)page.hidden=page.id!==active;' +
        'for(const link of document.querySelectorAll("nav a")){if(link.hash==="#"+active)link.setAttribute("aria-current","page");' +
        'else link.removeAttribute("aria-current");}if(focus)document.getElementById(active).focus();}' +
        'addEventListener("hashchange",()=>route(true));route();const form=document.querySelector("form");' +
        (dateFallback ? 'prepareDateFallback(form.elements.namedItem("date"));' : "") +
        'form.addEventListener("submit",event=>{event.preventDefault();' +
        'document.querySelector(\'[role="status"]\').textContent=new FormData(form).get("email");location.hash="receipt";});',
    },
    "react-mui": {
      jsx: 'import React,{useEffect,useState} from "react";import {createRoot} from "react-dom/client";' +
        'import {Box,Button,Container,Link,OutlinedInput,Stack,Typography} from "@mui/material";' +
        dateFallbackSource +
        'function App(){const [route,setRoute]=useState(location.hash==="#receipt"?"receipt":"booking");' +
        'const [saved,setSaved]=useState("");useEffect(()=>{const change=()=>setRoute(location.hash==="#receipt"?"receipt":"booking");' +
        'addEventListener("hashchange",change);return()=>removeEventListener("hashchange",change);},[]);' +
        'useEffect(()=>{if(location.hash)document.getElementById(route).focus();},[route]);' +
        (dateFallback ? 'useEffect(()=>{prepareDateFallback(document.getElementById("date"));},[]);' : "") +
        'return <Container maxWidth="sm" sx={{py:3}}><Stack component="nav" direction="row" spacing={2} aria-label="Appointment pages">' +
        '<Link href="#booking" aria-current={route==="booking"?"page":undefined}>Booking</Link>' +
        '<Link href="#receipt" aria-current={route==="receipt"?"page":undefined}>Receipt</Link></Stack>' +
        '<Box component="main" id="booking" tabIndex={-1} hidden={route!=="booking"} sx={{mt:3' +
        (focusPaint ? ', "&:focus-visible":{outlineOffset:"3px"}' : "") + '}}>' +
        '<Typography component="h1" variant="h4">Book an appointment</Typography><p>' + description + '</p>' +
        (notice ? localizedParagraph("react-mui", notice) : "") +
        '<Stack component="form" spacing={2} onSubmit={event=>{event.preventDefault();' +
        'setSaved(new FormData(event.currentTarget).get("email"));location.hash="receipt";}}>' +
        '<Stack spacing={0.5}><Typography component="label" htmlFor="date">Appointment date</Typography>' +
        '<OutlinedInput id="date" name="date" type="date" required /></Stack>' +
        '<Stack spacing={0.5}><Typography component="label" htmlFor="email">Email address</Typography>' +
        '<OutlinedInput id="email" name="email" type="email" required /></Stack>' +
        '<Button type="submit" variant="contained">Confirm appointment</Button>' +
        '</Stack></Box><Box component="main" id="receipt" tabIndex={-1} hidden={route!=="receipt"} sx={{mt:3}}>' +
        '<Typography component="h1" variant="h4">Appointment receipt</Typography><p role="status">{saved}</p>' +
        '<Link href="#booking">Back to booking</Link></Box></Container>;}createRoot(document.getElementById("root")).render(<App/>);',
    },
  };
}
