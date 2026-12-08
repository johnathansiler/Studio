# NICET Fire Alarm Level II

Offline study PWA for the NICET Fire Alarm Systems Level II exam. Open this folder’s `index.html` on GitHub Pages and install it from the browser.

Source: commit `32d73ec93c296d645521feba576663b72edaef05` on `main` of [johnathansiler/tmp-18d0b6d5a31d96f4](https://origin.cursor.com/git/johnathansiler/tmp-18d0b6d5a31d96f4.git).

The production build uses Vite `base` `/Studio/nicet/`. The web manifest `start_url` and `scope`, and the service worker registered at `/Studio/nicet/sw.js`, are `/Studio/nicet/`. Pages serves this directory at `https://johnathansiler.github.io/Studio/nicet/`.

The interface uses Calibri, with Carlito bundled in this folder and listed in the service worker precache. Lesson columns stack independently, and each lesson is one fact per line. An existing install reloads itself when the new service worker activates (`registerType: 'autoUpdate'`).

This directory is the static build plus this note. CueHarbor’s app and workflows are not part of it.
