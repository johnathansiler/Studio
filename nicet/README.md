# NICET Fire Alarm Level II

Offline study PWA for the NICET Fire Alarm Systems Level II exam. Open this folder’s `index.html` on GitHub Pages and install it from the browser.

Source: commit `947f8d860bf6966fe3162224c70e78f4d5633bc0` on `main` of [johnathansiler/tmp-18d0b6d5a31d96f4](https://origin.cursor.com/git/johnathansiler/tmp-18d0b6d5a31d96f4.git).

The production build uses Vite `base` `/Studio/nicet/`. The web manifest `start_url` and `scope`, and the service worker registered at `/Studio/nicet/sw.js`, are `/Studio/nicet/`. Pages serves this directory at `https://johnathansiler.github.io/Studio/nicet/`.

Study clips live in `media/` and are listed in the service worker precache. The interface uses Calibri, with Carlito bundled for devices that do not have Calibri. An existing install reloads itself when the new service worker activates (`registerType: 'autoUpdate'`).

This directory is the static build plus this note. CueHarbor’s app and workflows are not part of it.
