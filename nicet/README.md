# NICET Fire Alarm Level II

Offline study PWA for the NICET Fire Alarm Systems Level II exam. Open this folder’s `index.html` on GitHub Pages and install it from the browser.

Source: commit `04ffe157364a00b2051d928516f5f47acd4d9cb3` on `main` of [johnathansiler/tmp-18d0b6d5a31d96f4](https://origin.cursor.com/git/johnathansiler/tmp-18d0b6d5a31d96f4.git).

The production build uses Vite `base` `/Studio/nicet/`. The web manifest `start_url` and `scope`, and the service worker registered at `/Studio/nicet/sw.js`, are `/Studio/nicet/`. Pages serves this directory at `https://johnathansiler.github.io/Studio/nicet/`.

On a wide screen, buttons size to their labels. Phone buttons stay full width. An existing install reloads itself when the new service worker activates (`registerType: 'autoUpdate'`).

This directory is the static build plus this note. CueHarbor’s app and workflows are not part of it.
