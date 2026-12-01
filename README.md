# 🦁 LEO — the trillionaire lion on your screen

LEO is a 3D lion who lives in the corner of your screen, watches where your
hours actually go, and coaches you toward trillionaire-level discipline.

- **Live 3D pet** (Three.js) — breathes, blinks, sleeps when you're idle,
  side-eyes you when you doomscroll, celebrates your records with a coin burst
- **Automatic time tracking** — frontmost app + window title + browser tab,
  sampled every 5s, categorized work / distraction / neutral. 100% local.
- **Gold & levels** — 1 gold per productive minute. Level up → bigger mane →
  crown at level 3. Your focus literally builds his hoard.
- **Distraction reminders** — 20 min off-track and LEO names the exact thing
  you were last working on and tells you to get back to it
- **Focus timer** — pomodoro sessions from the tray or dashboard; during a
  session you get 60 seconds of drift before he calls you out. +25 gold bonus.
- **Per-video YouTube judging** — tutorials/courses count as work; entertainment
  is distraction; borderline titles get judged once by Claude and cached
- **End-of-day recap & weekly report** — written by Claude via the `claude` CLI
  (falls back to a built-in template without it), delivered at 9pm
- **Empire dashboard** — stat tiles, hourly chart, 7-day trend, top apps with
  one-click re-categorization, settings

## Install

```bash
git clone https://github.com/ItsEarlyButYouFoundBillionaire/screen-pet-tracker.git
cd screen-pet-tracker
npm install
npm start
```

Optional but recommended: [Claude Code](https://claude.com/claude-code)
installed and logged in (`claude` on your PATH) for the AI recaps and YouTube
judging.

### macOS — one-time permissions

For window titles and browser tabs, grant in **System Settings → Privacy & Security**:

1. **Accessibility** → add + enable `leo/node_modules/electron/dist/Electron.app`
2. **Screen Recording** → same app (⚠️ no video is ever recorded — macOS just
   gates window *titles* behind this permission)
3. First time LEO reads a browser tab you'll get an **Automation** popup
   ("Electron wants to control Brave/Chrome/Safari") → Allow

LEO re-checks every 30s, so you can grant them while he's running. Always start
with `npm start` — it launches via LaunchServices so the permissions bind to
the app (Terminal-spawned Electron inherits Terminal's permissions and titles
come back empty).

### Linux

Works out of the box on X11 — no permissions needed:

```bash
sudo apt install libx11-dev # usually already present
npm install && npm start
```

Notes: Wayland restricts reading other windows' titles; on GNOME Wayland run
your browser/apps under XWayland or use an X11 session for full tracking.
Transparency needs a compositor (default on GNOME/KDE).

## Data & privacy

Everything lives in `~/.leo/` as plain text — one JSONL line per 5s sample,
roughly **150 KB per day**. Nothing is uploaded anywhere. The only network use
is the optional `claude` CLI call for recaps (aggregated stats) and YouTube
title judging (the title string only).

## Tray menu

🦁 in your menu bar: dashboard, pet size, focus sessions, pause tracking,
recap on demand, launch at login.

---

Built with Electron + Three.js. The lion is procedural — no model files, just
spheres, cones and ambition.
